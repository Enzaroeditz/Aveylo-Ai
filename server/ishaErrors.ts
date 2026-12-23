export type IshaErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'BILLING_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'MODEL_UNAVAILABLE'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'INVALID_REQUEST'
  | 'UPSTREAM_ERROR';

export interface StructuredIshaError {
  status: number;
  code: IshaErrorCode;
  message: string;
  hint: string;
  retryable: boolean;
}

export function classifyGeminiError(err: unknown): StructuredIshaError {
  const errObj =
    typeof err === 'object' && err !== null
      ? (err as {
          status?: unknown;
          statusCode?: unknown;
          code?: unknown;
          message?: unknown;
        })
      : null;

  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(err ?? 'Unknown error');

  const lower = rawMsg.toLowerCase();
  const numericStatus =
    typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : typeof errObj?.status === 'number'
        ? errObj.status
        : null;

  if (lower.includes('api key is not configured') || lower.includes('missing_api_key')) {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      message: 'Gemini API key is not configured in server secrets.',
      hint: 'Add GEMINI_API_KEY in Settings > Secrets on the server environment.',
      retryable: false,
    };
  }

  if (
    numericStatus === 402 ||
    lower.includes('402') ||
    lower.includes('payment required') ||
    lower.includes('billing')
  ) {
    return {
      status: 402,
      code: 'BILLING_REQUIRED',
      message: 'Billing or paid plan is required for this AI model or quota tier.',
      hint: 'Check your Gemini API billing status in Settings > Secrets.',
      retryable: false,
    };
  }

  if (
    numericStatus === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota')
  ) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'AI rate limit or daily quota reached. Please wait a moment and try again.',
      hint: 'Switch to a lighter model or retry after a short pause.',
      retryable: true,
    };
  }

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('invalid api key') ||
    (numericStatus === 400 && lower.includes('api key'))
  ) {
    return {
      status: 401,
      code: 'INVALID_API_KEY',
      message: 'The configured Gemini API key was rejected as invalid.',
      hint: 'Verify GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }

  if (
    numericStatus === 403 ||
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('forbidden')
  ) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message: 'Access denied for this Gemini API request or model (HTTP 403).',
      hint: 'Verify API key permissions and enabled APIs in Settings > Secrets.',
      retryable: false,
    };
  }

  if (
    numericStatus === 404 ||
    lower.includes('not_found') ||
    lower.includes('model not found') ||
    lower.includes('is not supported')
  ) {
    return {
      status: 404,
      code: 'MODEL_UNAVAILABLE',
      message: 'Requested AI model is currently unavailable on this endpoint.',
      hint: 'Switch to the default Gemini model in Settings.',
      retryable: false,
    };
  }

  if (
    numericStatus === 504 ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message: 'Aveylo took too long to respond. Please try again.',
      hint: 'Check your network speed or try a shorter prompt.',
      retryable: true,
    };
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    lower.includes('socket')
  ) {
    return {
      status: 503,
      code: 'NETWORK_ERROR',
      message: 'Network interruption while reaching the AI service.',
      hint: 'Verify internet connectivity and retry.',
      retryable: true,
    };
  }

  if (numericStatus === 400) {
    return {
      status: 400,
      code: 'INVALID_REQUEST',
      message: rawMsg.slice(0, 220) || 'Invalid request sent to the AI service.',
      hint: 'Check your prompt or attachment format and try again.',
      retryable: false,
    };
  }

  return {
    status: numericStatus && numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    code: 'UPSTREAM_ERROR',
    message: rawMsg.slice(0, 240) || 'Unable to process AI request right now.',
    hint: 'Retry in a few seconds or check Diagnostics for details.',
    retryable: true,
  };
}

export async function withExponentialBackoff<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 450;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      if (!classified.retryable || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 180);
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}
