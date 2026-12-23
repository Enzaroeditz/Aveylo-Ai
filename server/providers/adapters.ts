import { GoogleGenAI } from '@google/genai';
import { redactSecrets } from './credentialVault';
import { sanitizeCustomHeaders, validateCustomEndpointUrl } from './urlSecurity';
import {
  PROVIDER_MAP,
  type BrainRequest,
  type BrainResponse,
  type BrainUsage,
  type ClassifiedProviderError,
  type CustomEndpointConfig,
  type NormalizedMessage,
  type ProviderId,
} from './types';

export interface AdapterCallContext {
  providerId: ProviderId;
  apiKey: string;
  model: string;
  customEndpoint?: CustomEndpointConfig;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
}

export interface ProviderAdapterError extends Error {
  classified: ClassifiedProviderError;
}

function makeAdapterError(classified: ClassifiedProviderError): ProviderAdapterError {
  const err = new Error(classified.message) as ProviderAdapterError;
  err.name = 'ProviderAdapterError';
  err.classified = classified;
  return err;
}

export function isProviderAdapterError(err: unknown): err is ProviderAdapterError {
  return (
    err instanceof Error &&
    'classified' in err &&
    typeof (err as ProviderAdapterError).classified === 'object'
  );
}

function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 120_000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 120_000));
  }
  return undefined;
}

export function classifyHttpFailure(
  providerId: ProviderId,
  status: number,
  rawBody: string,
  retryAfterHeader: string | null,
  apiKey?: string
): ClassifiedProviderError {
  const providerName = PROVIDER_MAP[providerId]?.displayName || providerId;
  const lower = rawBody.toLowerCase();
  const cleanSnippet = redactSecrets(rawBody.slice(0, 220), apiKey ? [apiKey] : []).replace(/\s+/g, ' ').trim();
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);

  if (status === 401) {
    return {
      category: 'auth_error',
      status: 401,
      code: 'AUTH_ERROR',
      message: `${providerName} rejected the API key (401 Unauthorized). Please verify your credentials.`,
      retryable: false,
      failoverEligible: false,
      healthState: 'AUTH_ERROR',
    };
  }
  if (status === 402 || (status === 429 && (lower.includes('insufficient_quota') || lower.includes('billing') || lower.includes('credit balance')))) {
    return {
      category: 'billing_error',
      status: 402,
      code: 'BILLING_ERROR',
      message: `${providerName} reports billing or quota exhaustion. Check your provider account balance.`,
      retryable: false,
      failoverEligible: true,
      healthState: 'BILLING_ERROR',
    };
  }
  if (status === 403) {
    return {
      category: 'permission_error',
      status: 403,
      code: 'PERMISSION_DENIED',
      message: `${providerName} denied access (403 Forbidden). Check API key permissions or model access.`,
      retryable: false,
      failoverEligible: false,
      healthState: 'AUTH_ERROR',
    };
  }
  if (status === 404) {
    return {
      category: 'not_found',
      status: 404,
      code: 'MODEL_OR_ENDPOINT_NOT_FOUND',
      message: `${providerName} endpoint or model was not found (404). Verify the model name and base URL.`,
      retryable: false,
      failoverEligible: false,
      healthState: 'DEGRADED',
    };
  }
  if (status === 400) {
    return {
      category: 'bad_request',
      status: 400,
      code: 'BAD_REQUEST',
      message: `${providerName} rejected the request (400). ${cleanSnippet || 'Check model and parameters.'}`,
      retryable: false,
      failoverEligible: false,
      healthState: 'DEGRADED',
    };
  }
  if (status === 429) {
    return {
      category: 'rate_limited',
      status: 429,
      code: 'RATE_LIMITED',
      message: `${providerName} rate limit reached (429).${retryAfterMs ? ` Retry after ${Math.ceil(retryAfterMs / 1000)}s.` : ''}`,
      retryable: true,
      failoverEligible: true,
      retryAfterMs,
      healthState: 'RATE_LIMITED',
    };
  }
  if (status === 500 || status === 502 || status === 503 || status === 504 || status === 529) {
    return {
      category: 'server_error',
      status,
      code: 'PROVIDER_TEMPORARY_ERROR',
      message: `${providerName} is temporarily unavailable (HTTP ${status}).`,
      retryable: true,
      failoverEligible: true,
      retryAfterMs,
      healthState: 'UNAVAILABLE',
    };
  }
  return {
    category: 'unknown',
    status: status || 500,
    code: 'PROVIDER_ERROR',
    message: `${providerName} returned HTTP ${status}. ${cleanSnippet || ''}`.trim(),
    retryable: status >= 500,
    failoverEligible: status >= 500,
    healthState: status >= 500 ? 'UNAVAILABLE' : 'DEGRADED',
  };
}

export function classifyThrownError(
  providerId: ProviderId,
  err: unknown,
  apiKey?: string
): ClassifiedProviderError {
  if (isProviderAdapterError(err)) return err.classified;

  const providerName = PROVIDER_MAP[providerId]?.displayName || providerId;
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const cleanMessage = redactSecrets(rawMessage, apiKey ? [apiKey] : []);
  const lower = cleanMessage.toLowerCase();

  if (err instanceof Error && err.name === 'AbortError') {
    if (lower.includes('timeout') || lower.includes('timed out')) {
      return {
        category: 'timeout',
        status: 504,
        code: 'PROVIDER_TIMEOUT',
        message: `${providerName} timed out before responding.`,
        retryable: true,
        failoverEligible: true,
        healthState: 'DEGRADED',
      };
    }
    return {
      category: 'cancelled',
      status: 499,
      code: 'CANCELLED',
      message: 'Request cancelled.',
      retryable: false,
      failoverEligible: false,
      healthState: 'READY',
    };
  }

  if (lower.includes('timed out') || lower.includes('timeout') || lower.includes('etimedout')) {
    return {
      category: 'timeout',
      status: 504,
      code: 'PROVIDER_TIMEOUT',
      message: `${providerName} timed out before responding.`,
      retryable: true,
      failoverEligible: true,
      healthState: 'DEGRADED',
    };
  }

  if (lower.includes('api key') && (lower.includes('invalid') || lower.includes('unauth') || lower.includes('401'))) {
    return {
      category: 'auth_error',
      status: 401,
      code: 'AUTH_ERROR',
      message: `${providerName} rejected the API key.`,
      retryable: false,
      failoverEligible: false,
      healthState: 'AUTH_ERROR',
    };
  }

  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    if (lower.includes('quota') || lower.includes('billing')) {
      return {
        category: 'billing_error',
        status: 402,
        code: 'BILLING_ERROR',
        message: `${providerName} quota or billing limit reached.`,
        retryable: false,
        failoverEligible: true,
        healthState: 'BILLING_ERROR',
      };
    }
    return {
      category: 'rate_limited',
      status: 429,
      code: 'RATE_LIMITED',
      message: `${providerName} rate limit reached.`,
      retryable: true,
      failoverEligible: true,
      healthState: 'RATE_LIMITED',
    };
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      category: 'network_error',
      status: 503,
      code: 'NETWORK_ERROR',
      message: `Unable to reach ${providerName}. Check internet connectivity.`,
      retryable: true,
      failoverEligible: true,
      healthState: 'UNAVAILABLE',
    };
  }

  if (lower.includes('503') || lower.includes('502') || lower.includes('504') || lower.includes('500') || lower.includes('overloaded')) {
    return {
      category: 'server_error',
      status: 503,
      code: 'PROVIDER_TEMPORARY_ERROR',
      message: `${providerName} is temporarily unavailable.`,
      retryable: true,
      failoverEligible: true,
      healthState: 'UNAVAILABLE',
    };
  }

  return {
    category: 'unknown',
    status: 500,
    code: 'PROVIDER_ERROR',
    message: cleanMessage ? `${providerName}: ${cleanMessage.slice(0, 180)}` : `${providerName} request failed.`,
    retryable: false,
    failoverEligible: false,
    healthState: 'DEGRADED',
  };
}

function createTimeoutController(timeoutMs: number, externalSignal?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
  didTimeout: () => boolean;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    const err = new Error(`Request timed out after ${timeoutMs}ms`);
    err.name = 'AbortError';
    controller.abort(err);
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

async function resolveBaseUrl(providerId: ProviderId, customEndpoint?: CustomEndpointConfig): Promise<string> {
  if (providerId === 'custom_openai_compat') {
    const raw = customEndpoint?.baseUrl ?? '';
    const check = await validateCustomEndpointUrl(raw);
    if (!check.valid || !check.normalizedUrl) {
      throw makeAdapterError({
        category: 'invalid_url',
        status: 400,
        code: 'INVALID_CUSTOM_ENDPOINT',
        message: check.reason || 'Custom provider URL is invalid or unsafe.',
        retryable: false,
        failoverEligible: false,
        healthState: 'DEGRADED',
      });
    }
    return check.normalizedUrl;
  }
  return PROVIDER_MAP[providerId].defaultBaseUrl.replace(/\/+$/, '');
}

function normalizeOpenAiEndpoint(baseUrl: string): string {
  if (baseUrl.endsWith('/chat/completions')) return baseUrl;
  return `${baseUrl}/chat/completions`;
}

function normalizeModelsEndpoint(baseUrl: string): string {
  if (baseUrl.endsWith('/chat/completions')) {
    return baseUrl.replace(/\/chat\/completions$/, '/models');
  }
  return `${baseUrl}/models`;
}

function isContentRefusalReason(finishReason?: string | null): boolean {
  if (!finishReason) return false;
  const r = finishReason.toLowerCase();
  return r === 'content_filter' || r === 'safety' || r === 'refusal' || r === 'recitation';
}

const geminiClientCache = new Map<string, GoogleGenAI>();

function getGeminiClientForKey(apiKey: string): GoogleGenAI {
  const cached = geminiClientCache.get(apiKey);
  if (cached) return cached;
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  if (geminiClientCache.size > 6) {
    const firstKey = geminiClientCache.keys().next().value;
    if (firstKey) geminiClientCache.delete(firstKey);
  }
  geminiClientCache.set(apiKey, client);
  return client;
}

async function callOpenAiCompatible(
  req: BrainRequest,
  ctx: AdapterCallContext
): Promise<BrainResponse> {
  const startedAt = Date.now();
  const baseUrl = await resolveBaseUrl(ctx.providerId, ctx.customEndpoint);
  const url = normalizeOpenAiEndpoint(baseUrl);
  const safeHeaders = sanitizeCustomHeaders(ctx.customEndpoint?.customHeaders);

  const timeoutMs = ctx.timeoutMs ?? req.timeoutMs ?? 20_000;
  const { controller, cleanup, didTimeout } = createTimeoutController(timeoutMs, ctx.signal ?? req.signal);

  const wantsStream = Boolean(ctx.onDelta);
  const payloadMessages = [
    ...(req.systemPrompt ? [{ role: 'system', content: req.systemPrompt }] : []),
    ...req.messages.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.text,
    })),
  ];

  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'manual', // Refuse unexpected redirects (prevents redirect-based SSRF or header leaks)
      headers: {
        ...safeHeaders,
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      body: JSON.stringify({
        model: ctx.model,
        messages: payloadMessages,
        temperature: typeof ctx.temperature === 'number' ? ctx.temperature : req.temperature ?? 0.7,
        ...(typeof (ctx.maxTokens ?? req.maxTokens) === 'number'
          ? { max_tokens: ctx.maxTokens ?? req.maxTokens }
          : {}),
        stream: wantsStream,
      }),
      signal: controller.signal,
    });

    if (res.status >= 300 && res.status < 400) {
      throw makeAdapterError({
        category: 'invalid_url',
        status: 400,
        code: 'UNSAFE_REDIRECT',
        message: 'Provider endpoint attempted a redirect. Supply the final direct HTTPS URL instead.',
        retryable: false,
        failoverEligible: false,
        healthState: 'DEGRADED',
      });
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw makeAdapterError(
        classifyHttpFailure(ctx.providerId, res.status, text, res.headers.get('retry-after'), ctx.apiKey)
      );
    }

    if (wantsStream && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let firstTokenMs: number | undefined;
      let finishReason: string | undefined;
      let usage: BrainUsage | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr) as {
              choices?: Array<{
                delta?: { content?: string };
                finish_reason?: string | null;
              }>;
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
                total_tokens?: number;
              };
            };
            const deltaText = parsed.choices?.[0]?.delta?.content;
            if (typeof deltaText === 'string' && deltaText.length > 0) {
              if (firstTokenMs === undefined) firstTokenMs = Date.now() - startedAt;
              fullText += deltaText;
              ctx.onDelta?.(deltaText);
            }
            if (parsed.choices?.[0]?.finish_reason) {
              finishReason = parsed.choices[0].finish_reason;
            }
            if (parsed.usage) {
              usage = {
                promptTokens: parsed.usage.prompt_tokens,
                completionTokens: parsed.usage.completion_tokens,
                totalTokens: parsed.usage.total_tokens,
              };
            }
          } catch {
            // Skip malformed SSE line safely
          }
        }
      }

      if (!fullText.trim()) {
        if (isContentRefusalReason(finishReason)) {
          return {
            text: '',
            providerId: ctx.providerId,
            model: ctx.model,
            latencyMs: Date.now() - startedAt,
            firstTokenMs,
            finishReason,
            refusal: true,
          };
        }
        throw makeAdapterError({
          category: 'empty_response',
          status: 502,
          code: 'EMPTY_RESPONSE',
          message: `${PROVIDER_MAP[ctx.providerId].displayName} returned an empty response.`,
          retryable: true,
          failoverEligible: true,
          healthState: 'DEGRADED',
        });
      }

      return {
        text: fullText,
        providerId: ctx.providerId,
        model: ctx.model,
        latencyMs: Date.now() - startedAt,
        firstTokenMs,
        usage,
        finishReason,
        refusal: isContentRefusalReason(finishReason),
      };
    }

    const json = (await res.json()) as {
      choices?: Array<{
        message?: { content?: string; refusal?: string | null };
        finish_reason?: string | null;
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };

    const choice = json.choices?.[0];
    const finishReason = choice?.finish_reason ?? undefined;
    const text =
      typeof choice?.message?.content === 'string'
        ? choice.message.content
        : typeof choice?.message?.refusal === 'string'
          ? choice.message.refusal
          : '';
    const refusal = Boolean(choice?.message?.refusal) || isContentRefusalReason(finishReason);

    if (!text.trim() && !refusal) {
      throw makeAdapterError({
        category: 'empty_response',
        status: 502,
        code: 'EMPTY_RESPONSE',
        message: `${PROVIDER_MAP[ctx.providerId].displayName} returned an empty response.`,
        retryable: true,
        failoverEligible: true,
        healthState: 'DEGRADED',
      });
    }

    return {
      text,
      providerId: ctx.providerId,
      model: ctx.model,
      latencyMs: Date.now() - startedAt,
      usage: json.usage
        ? {
            promptTokens: json.usage.prompt_tokens,
            completionTokens: json.usage.completion_tokens,
            totalTokens: json.usage.total_tokens,
          }
        : undefined,
      finishReason,
      refusal,
    };
  } catch (err: unknown) {
    if (didTimeout()) {
      throw makeAdapterError({
        category: 'timeout',
        status: 504,
        code: 'PROVIDER_TIMEOUT',
        message: `${PROVIDER_MAP[ctx.providerId].displayName} timed out after ${timeoutMs}ms.`,
        retryable: true,
        failoverEligible: true,
        healthState: 'DEGRADED',
      });
    }
    throw makeAdapterError(classifyThrownError(ctx.providerId, err, ctx.apiKey));
  } finally {
    cleanup();
  }
}

async function callAnthropic(req: BrainRequest, ctx: AdapterCallContext): Promise<BrainResponse> {
  const startedAt = Date.now();
  const baseUrl = PROVIDER_MAP.anthropic.defaultBaseUrl.replace(/\/+$/, '');
  const timeoutMs = ctx.timeoutMs ?? req.timeoutMs ?? 20_000;
  const { controller, cleanup, didTimeout } = createTimeoutController(timeoutMs, ctx.signal ?? req.signal);
  const wantsStream = Boolean(ctx.onDelta);

  const anthropicMessages = req.messages.map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: m.text,
  }));

  try {
    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ctx.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: ctx.model,
        system: req.systemPrompt || undefined,
        messages: anthropicMessages,
        max_tokens: ctx.maxTokens ?? req.maxTokens ?? 1024,
        temperature: typeof ctx.temperature === 'number' ? ctx.temperature : req.temperature ?? 0.7,
        stream: wantsStream,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw makeAdapterError(
        classifyHttpFailure('anthropic', res.status, text, res.headers.get('retry-after'), ctx.apiKey)
      );
    }

    if (wantsStream && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let firstTokenMs: number | undefined;
      let finishReason: string | undefined;
      let promptTokens: number | undefined;
      let completionTokens: number | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr) continue;
          try {
            const event = JSON.parse(dataStr) as {
              type?: string;
              delta?: { type?: string; text?: string; stop_reason?: string };
              message?: { usage?: { input_tokens?: number } };
              usage?: { output_tokens?: number };
            };
            if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
              if (firstTokenMs === undefined) firstTokenMs = Date.now() - startedAt;
              fullText += event.delta.text;
              ctx.onDelta?.(event.delta.text);
            }
            if (event.type === 'message_start' && event.message?.usage?.input_tokens) {
              promptTokens = event.message.usage.input_tokens;
            }
            if (event.type === 'message_delta') {
              if (event.delta?.stop_reason) finishReason = event.delta.stop_reason;
              if (event.usage?.output_tokens) completionTokens = event.usage.output_tokens;
            }
          } catch {
            // Skip malformed SSE line
          }
        }
      }

      if (!fullText.trim()) {
        if (isContentRefusalReason(finishReason)) {
          return {
            text: '',
            providerId: 'anthropic',
            model: ctx.model,
            latencyMs: Date.now() - startedAt,
            finishReason,
            refusal: true,
          };
        }
        throw makeAdapterError({
          category: 'empty_response',
          status: 502,
          code: 'EMPTY_RESPONSE',
          message: 'Anthropic Claude returned an empty response.',
          retryable: true,
          failoverEligible: true,
          healthState: 'DEGRADED',
        });
      }

      return {
        text: fullText,
        providerId: 'anthropic',
        model: ctx.model,
        latencyMs: Date.now() - startedAt,
        firstTokenMs,
        finishReason,
        usage:
          promptTokens !== undefined || completionTokens !== undefined
            ? {
                promptTokens,
                completionTokens,
                totalTokens: (promptTokens ?? 0) + (completionTokens ?? 0),
              }
            : undefined,
      };
    }

    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      stop_reason?: string;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (json.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('');
    const refusal = isContentRefusalReason(json.stop_reason);

    if (!text.trim() && !refusal) {
      throw makeAdapterError({
        category: 'empty_response',
        status: 502,
        code: 'EMPTY_RESPONSE',
        message: 'Anthropic Claude returned an empty response.',
        retryable: true,
        failoverEligible: true,
        healthState: 'DEGRADED',
      });
    }

    return {
      text,
      providerId: 'anthropic',
      model: ctx.model,
      latencyMs: Date.now() - startedAt,
      finishReason: json.stop_reason,
      refusal,
      usage: json.usage
        ? {
            promptTokens: json.usage.input_tokens,
            completionTokens: json.usage.output_tokens,
            totalTokens: (json.usage.input_tokens ?? 0) + (json.usage.output_tokens ?? 0),
          }
        : undefined,
    };
  } catch (err: unknown) {
    if (didTimeout()) {
      throw makeAdapterError({
        category: 'timeout',
        status: 504,
        code: 'PROVIDER_TIMEOUT',
        message: `Anthropic Claude timed out after ${timeoutMs}ms.`,
        retryable: true,
        failoverEligible: true,
        healthState: 'DEGRADED',
      });
    }
    throw makeAdapterError(classifyThrownError('anthropic', err, ctx.apiKey));
  } finally {
    cleanup();
  }
}

function formatConversationAsGeminiInput(messages: NormalizedMessage[]): string {
  if (messages.length === 1) return messages[0].text;
  return messages
    .map((m) => `${m.role === 'assistant' ? 'Aveylo' : 'User'}: ${m.text}`)
    .join('\n');
}

async function callGeminiBrain(req: BrainRequest, ctx: AdapterCallContext): Promise<BrainResponse> {
  const startedAt = Date.now();
  const client = getGeminiClientForKey(ctx.apiKey);
  const timeoutMs = ctx.timeoutMs ?? req.timeoutMs ?? 20_000;
  const input = formatConversationAsGeminiInput(req.messages);
  const wantsStream = Boolean(ctx.onDelta);

  const timeoutPromise = new Promise<never>((_, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Google Gemini timed out after ${timeoutMs}ms`);
      err.name = 'AbortError';
      reject(err);
    }, timeoutMs);
    if (ctx.signal ?? req.signal) {
      (ctx.signal ?? req.signal)?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          const err = new Error('Request cancelled');
          err.name = 'AbortError';
          reject(err);
        },
        { once: true }
      );
    }
  });

  try {
    if (wantsStream) {
      const streamOp = (async () => {
        const stream = await client.interactions.create({
          model: ctx.model || 'gemini-helium',
          system_instruction: req.systemPrompt || undefined,
          input,
          generation_config: {
            ...(typeof ctx.temperature === 'number' ? { temperature: ctx.temperature } : {}),
            ...(typeof (ctx.maxTokens ?? req.maxTokens) === 'number'
              ? { max_output_tokens: ctx.maxTokens ?? req.maxTokens }
              : {}),
          },
          stream: true,
          store: false,
        });

        let fullText = '';
        let firstTokenMs: number | undefined;
        for await (const event of stream) {
          if ((ctx.signal ?? req.signal)?.aborted) {
            break;
          }
          if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
            if (firstTokenMs === undefined) firstTokenMs = Date.now() - startedAt;
            fullText += event.delta.text;
            ctx.onDelta?.(event.delta.text);
          }
        }
        return { fullText, firstTokenMs };
      })();

      const { fullText, firstTokenMs } = await Promise.race([streamOp, timeoutPromise]);
      if (!fullText.trim()) {
        throw makeAdapterError({
          category: 'empty_response',
          status: 502,
          code: 'EMPTY_RESPONSE',
          message: 'Google Gemini returned an empty response.',
          retryable: true,
          failoverEligible: true,
          healthState: 'DEGRADED',
        });
      }
      return {
        text: fullText,
        providerId: 'gemini',
        model: ctx.model || 'gemini-helium',
        latencyMs: Date.now() - startedAt,
        firstTokenMs,
      };
    }

    const interaction = await Promise.race([
      client.interactions.create({
        model: ctx.model || 'gemini-helium',
        system_instruction: req.systemPrompt || undefined,
        input,
        generation_config: {
          ...(typeof ctx.temperature === 'number' ? { temperature: ctx.temperature } : {}),
          ...(typeof (ctx.maxTokens ?? req.maxTokens) === 'number'
            ? { max_output_tokens: ctx.maxTokens ?? req.maxTokens }
            : {}),
        },
        store: false,
      }),
      timeoutPromise,
    ]);

    const text = (interaction.output_text ?? '').trim();
    if (!text) {
      throw makeAdapterError({
        category: 'empty_response',
        status: 502,
        code: 'EMPTY_RESPONSE',
        message: 'Google Gemini returned an empty response.',
        retryable: true,
        failoverEligible: true,
        healthState: 'DEGRADED',
      });
    }

    return {
      text,
      providerId: 'gemini',
      model: ctx.model || 'gemini-helium',
      latencyMs: Date.now() - startedAt,
    };
  } catch (err: unknown) {
    throw makeAdapterError(classifyThrownError('gemini', err, ctx.apiKey));
  }
}

export async function invokeProviderAdapter(
  req: BrainRequest,
  ctx: AdapterCallContext
): Promise<BrainResponse> {
  if (!ctx.apiKey || !ctx.apiKey.trim()) {
    throw makeAdapterError({
      category: 'missing_key',
      status: 503,
      code: 'MISSING_API_KEY',
      message: `${PROVIDER_MAP[ctx.providerId].displayName} API key is not configured.`,
      retryable: false,
      failoverEligible: true,
      healthState: 'UNCONFIGURED',
    });
  }

  const meta = PROVIDER_MAP[ctx.providerId];
  if (!meta) {
    throw makeAdapterError({
      category: 'bad_request',
      status: 400,
      code: 'UNKNOWN_PROVIDER',
      message: `Unsupported provider: ${ctx.providerId}`,
      retryable: false,
      failoverEligible: false,
      healthState: 'DEGRADED',
    });
  }

  if (meta.protocol === 'gemini_interactions') {
    return callGeminiBrain(req, ctx);
  }
  if (meta.protocol === 'anthropic_messages') {
    return callAnthropic(req, ctx);
  }
  return callOpenAiCompatible(req, ctx);
}

export async function probeProviderConnection(ctx: {
  providerId: ProviderId;
  apiKey: string;
  model: string;
  customEndpoint?: CustomEndpointConfig;
}): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const result = await invokeProviderAdapter(
    {
      requestId: `probe-${Date.now()}`,
      systemPrompt: 'Reply with a single short word: READY',
      messages: [{ role: 'user', text: 'Ping' }],
      maxTokens: 16,
      temperature: 0,
      timeoutMs: 12_000,
    },
    {
      providerId: ctx.providerId,
      apiKey: ctx.apiKey,
      model: ctx.model,
      customEndpoint: ctx.customEndpoint,
      maxTokens: 16,
      temperature: 0,
      timeoutMs: 12_000,
    }
  );
  return {
    ok: true,
    latencyMs: result.latencyMs,
    model: result.model,
    message: `${PROVIDER_MAP[ctx.providerId].displayName} connected (${result.latencyMs}ms).`,
  };
}

export async function listProviderModels(ctx: {
  providerId: ProviderId;
  apiKey: string;
  customEndpoint?: CustomEndpointConfig;
}): Promise<{ models: string[]; source: 'live' | 'catalog' }> {
  const meta = PROVIDER_MAP[ctx.providerId];
  if (!meta.supportsModelListing || !ctx.apiKey) {
    return { models: meta.suggestedModels, source: 'catalog' };
  }

  const baseUrl = await resolveBaseUrl(ctx.providerId, ctx.customEndpoint);
  const url = normalizeModelsEndpoint(baseUrl);
  const { controller, cleanup } = createTimeoutController(10_000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        ...sanitizeCustomHeaders(ctx.customEndpoint?.customHeaders),
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { models: meta.suggestedModels, source: 'catalog' };
    }
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = Array.isArray(json.data)
      ? json.data
          .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
          .filter(Boolean)
          .slice(0, 60)
      : [];
    if (ids.length === 0) {
      return { models: meta.suggestedModels, source: 'catalog' };
    }
    return { models: ids, source: 'live' };
  } catch {
    return { models: meta.suggestedModels, source: 'catalog' };
  } finally {
    cleanup();
  }
}
