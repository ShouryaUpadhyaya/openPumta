import { AIProvider, AIGenerateOptions, AIGenerateResult, AIProviderError } from './aiProvider.js';

const DEFAULT_GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const DEFAULT_TIMEOUT_MS = 15_000;

export interface GroqProviderConfig {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  defaultTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface GroqChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: unknown;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export class GroqProvider implements AIProvider {
  readonly name = 'groq';

  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: GroqProviderConfig = {}) {
    this.apiKey = (config.apiKey ?? process.env.GROQ_API_KEY ?? '').trim();
    this.model = config.model ?? process.env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL;
    this.baseUrl = config.baseUrl ?? DEFAULT_GROQ_URL;
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async generate(options: AIGenerateOptions): Promise<AIGenerateResult> {
    if (!this.apiKey) {
      throw new AIProviderError(503, 'AI service is not configured', 'AI_CONFIG_ERROR', this.name);
    }

    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const requestBody: Record<string, unknown> = {
      model: this.model,
      messages: [
        { role: 'system', content: options.systemPrompt },
        { role: 'user', content: options.userPrompt },
      ],
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 800,
    };

    if (options.responseFormat === 'json') {
      requestBody.response_format = { type: 'json_object' };
    }

    try {
      const response = await this.fetchImpl(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        this.handleHttpError(response.status);
      }

      const data = (await this.parseResponseJson(response)) as GroqChatCompletionResponse;
      const content = data?.choices?.[0]?.message?.content;

      if (typeof content !== 'string' || content.trim().length === 0) {
        throw new AIProviderError(
          502,
          'AI service returned an empty or malformed response',
          'AI_MALFORMED_RESPONSE',
          this.name,
        );
      }

      return {
        content,
        metadata: {
          provider: this.name,
          model: this.model,
          usage: data.usage
            ? {
                promptTokens: data.usage.prompt_tokens,
                completionTokens: data.usage.completion_tokens,
                totalTokens: data.usage.total_tokens,
              }
            : undefined,
        },
      };
    } catch (error) {
      if (error instanceof AIProviderError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AIProviderError(
          504,
          'AI request timed out. Please try again.',
          'AI_TIMEOUT',
          this.name,
        );
      }
      console.error(`[AI:${this.name}] Unexpected network/request error`);
      throw new AIProviderError(502, 'Unable to reach AI service', 'AI_PROVIDER_ERROR', this.name);
    } finally {
      clearTimeout(timer);
    }
  }

  private handleHttpError(status: number): never {
    console.error(`[AI:${this.name}] Provider HTTP error: ${status}`);

    if (status === 429) {
      throw new AIProviderError(
        429,
        'AI rate limit reached. Please try again shortly.',
        'AI_RATE_LIMIT',
        this.name,
      );
    }

    if (status === 401 || status === 403) {
      throw new AIProviderError(
        502,
        'AI provider authentication failed',
        'AI_AUTH_ERROR',
        this.name,
      );
    }

    throw new AIProviderError(502, 'AI service returned an error', 'AI_PROVIDER_ERROR', this.name);
  }

  private async parseResponseJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new AIProviderError(
        502,
        'AI service returned invalid JSON',
        'AI_MALFORMED_RESPONSE',
        this.name,
      );
    }
  }
}

