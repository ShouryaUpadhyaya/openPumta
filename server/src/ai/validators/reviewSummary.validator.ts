import { ApiError } from '../../utils/ApiError.js';
import { AIProviderError } from '../providers/aiProvider.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MAX_OVERVIEW_CHARS = 600;
const MAX_TAKEAWAY_CHARS = 400;
const MAX_KEY_POINTS = 5;
const MAX_KEY_POINT_CHARS = 300;

export interface ReviewSummaryRequestInput {
  date: string;
}

export interface ReviewSummaryOutput {
  overview: string;
  keyPoints: string[];
  takeaway: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;

  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function validateReviewSummaryRequest(body: unknown): ReviewSummaryRequestInput {
  if (!isPlainObject(body)) {
    throw new ApiError(400, 'Request body must be a JSON object');
  }

  if (typeof body.date !== 'string') {
    throw new ApiError(400, 'date is required in YYYY-MM-DD format');
  }

  const date = body.date.trim();
  if (!isValidCalendarDate(date)) {
    throw new ApiError(400, 'Invalid date; expected a valid YYYY-MM-DD calendar date');
  }

  return { date };
}

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function validateNonEmptyString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (!normalized) return null;
  return normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength)}...`;
}

export function validateReviewSummaryOutput(
  rawContent: string,
  providerName = 'unknown',
): ReviewSummaryOutput {
  const cleaned = stripMarkdownCodeFences(rawContent);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AIProviderError(
      502,
      'AI returned malformed summary JSON',
      'AI_MALFORMED_RESPONSE',
      providerName,
    );
  }

  if (!isPlainObject(parsed)) {
    throw new AIProviderError(
      502,
      'AI summary response must be a JSON object',
      'AI_MALFORMED_RESPONSE',
      providerName,
    );
  }

  const overview = validateNonEmptyString(parsed.overview, MAX_OVERVIEW_CHARS);
  const takeaway = validateNonEmptyString(parsed.takeaway, MAX_TAKEAWAY_CHARS);

  if (!overview || !takeaway || !Array.isArray(parsed.keyPoints)) {
    throw new AIProviderError(
      502,
      'AI summary response is missing required fields',
      'AI_MALFORMED_RESPONSE',
      providerName,
    );
  }

  const keyPoints: string[] = [];
  for (const item of parsed.keyPoints) {
    if (typeof item !== 'string') {
      throw new AIProviderError(
        502,
        'AI summary keyPoints must contain only strings',
        'AI_MALFORMED_RESPONSE',
        providerName,
      );
    }
    const point = validateNonEmptyString(item, MAX_KEY_POINT_CHARS);
    if (point) {
      keyPoints.push(point);
    }
    if (keyPoints.length >= MAX_KEY_POINTS) break;
  }

  if (keyPoints.length === 0) {
    throw new AIProviderError(
      502,
      'AI summary must include at least one key point',
      'AI_MALFORMED_RESPONSE',
      providerName,
    );
  }

  return {
    overview,
    keyPoints,
    takeaway,
  };
}

