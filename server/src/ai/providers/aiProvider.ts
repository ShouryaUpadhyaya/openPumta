import { ApiError } from '../../utils/ApiError.js';

export type AIResponseFormat = 'text' | 'json';

export type AIErrorCode =
  | 'AI_CONFIG_ERROR'
  | 'AI_TIMEOUT'
  | 'AI_RATE_LIMIT'
  | 'AI_AUTH_ERROR'
  | 'AI_PROVIDER_ERROR'
  | 'AI_MALFORMED_RESPONSE';

export interface AIGenerateOptions {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  responseFormat?: AIResponseFormat;
}

export interface AIUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AIGenerateResult {
  content: string;
  metadata: {
    provider: string;
    model: string;
    usage?: AIUsage;
  };
}

export interface AIProvider {
  readonly name: string;
  generate(options: AIGenerateOptions): Promise<AIGenerateResult>;
}

export class AIProviderError extends ApiError {
  readonly code: AIErrorCode;
  readonly provider: string;

  constructor(statusCode: number, message: string, code: AIErrorCode, provider: string) {
    super(statusCode, message);
    this.name = 'AIProviderError';
    this.code = code;
    this.provider = provider;
  }
}

