import { connectionManager } from '../services/connectionManager';
import {
  isAndroidNativeHost,
  sendNativeMultiBrainChat,
  subscribeNativeEvent,
} from '../bridge/moshiNativeBridge';
import { loadGeminiModelConfig } from '../config/geminiConfig';
import { GEMINI_KEY_MISSING_MESSAGE } from '../state/assistantStateManager';

export interface MultiBrainStreamOptions {
  message: string;
  requestId?: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  userName?: string;
  preferredLanguage?: 'hinglish' | 'hi' | 'en' | 'bn';
  speakingStyle?: 'warm' | 'gentle' | 'playful' | 'calm' | 'crisp';
  responseLength?: 'concise' | 'balanced' | 'detailed';
  incognito?: boolean;
  signal?: AbortSignal;
  onDelta?: (delta: string, fullText: string) => void;
}

export interface MultiBrainStreamResult {
  text: string;
  providerId: string;
  providerName: string;
  model: string;
  usedSlot: 'primary_brain' | 'secondary_brain';
  latencyMs: number;
  firstTokenMs?: number;
  failoverOccurred: boolean;
  failoverNotice?: string;
  recoveryNotice?: string;
  refusal?: boolean;
}

export class AiConfigurationRequiredError extends Error {
  public readonly code = 'CONFIGURATION_REQUIRED';
  constructor(message = GEMINI_KEY_MISSING_MESSAGE) {
    super(message);
    this.name = 'AiConfigurationRequiredError';
  }
}

async function runNativeGeminiChat(
  options: MultiBrainStreamOptions,
  requestId: string
): Promise<MultiBrainStreamResult> {
  const modelCfg = loadGeminiModelConfig();
  const safeName = options.userName?.trim() || 'Sir';
  const langLine =
    options.preferredLanguage === 'hi'
      ? 'Respond in natural Hindi.'
      : options.preferredLanguage === 'bn'
      ? 'Respond in natural Bengali.'
      : options.preferredLanguage === 'en'
      ? 'Respond in clear English.'
      : 'Respond naturally in Hinglish or English matching the user.';
  const systemPrompt = `You are Aveylo, an intelligent personal AI assistant by Aveylo Tech Co. Address the user as ${safeName}. ${langLine} Keep answers helpful and concise.`;

  return new Promise<MultiBrainStreamResult>((resolve, reject) => {
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      unsub();
      reject(new Error('Gemini request timed out. Please check your connection and try again.'));
    }, 32000);

    const unsub = subscribeNativeEvent('onNativeChatResult', (payload: any) => {
      if (settled || payload?.requestId !== requestId) return;
      settled = true;
      window.clearTimeout(timeoutId);
      unsub();
      if (payload?.ok && typeof payload.text === 'string' && payload.text.trim()) {
        options.onDelta?.(payload.text, payload.text);
        resolve({
          text: payload.text,
          providerId: 'gemini',
          providerName: 'Google Gemini',
          model: String(payload.model || modelCfg.brainModel),
          usedSlot: 'primary_brain',
          latencyMs: Number(payload.latencyMs || 0),
          failoverOccurred: false,
        });
      } else {
        const code = String(payload?.code || '');
        if (code === 'KEY_MISSING' || code === 'NO_PROVIDER_CONFIGURED' || code === 'KEY_CORRUPTED') {
          reject(new AiConfigurationRequiredError(GEMINI_KEY_MISSING_MESSAGE));
        } else {
          reject(new Error(String(payload?.message || 'Could not reach Google Gemini.')));
        }
      }
    });

    const ack = sendNativeMultiBrainChat(requestId, {
      message: options.message,
      systemPrompt,
      priority: ['gemini'],
      models: { gemini: modelCfg.brainModel },
      history: options.history.map((h) => ({
        role: h.role,
        isUser: h.role === 'user',
        text: h.text,
      })),
    });

    if (!ack?.ok) {
      settled = true;
      window.clearTimeout(timeoutId);
      unsub();
      if (ack?.code === 'KEY_MISSING' || ack?.code === 'NO_PROVIDER_CONFIGURED') {
        reject(new AiConfigurationRequiredError(GEMINI_KEY_MISSING_MESSAGE));
      } else {
        reject(new Error(ack?.message || GEMINI_KEY_MISSING_MESSAGE));
      }
    }
  });
}

export async function streamMultiBrainResponse(
  options: MultiBrainStreamOptions
): Promise<MultiBrainStreamResult> {
  const reqId = options.requestId || `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const url = connectionManager.resolveApiUrl('/api/ai/respond/stream');
  if (!url) {
    if (isAndroidNativeHost()) {
      return runNativeGeminiChat(options, reqId);
    }
    throw new AiConfigurationRequiredError(GEMINI_KEY_MISSING_MESSAGE);
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options.signal,
    body: JSON.stringify({
      message: options.message,
      requestId: reqId,
      history: options.history,
      userName: options.userName,
      preferredLanguage: options.preferredLanguage,
      speakingStyle: options.speakingStyle,
      responseLength: options.responseLength,
      incognito: options.incognito,
    }),
  });

  if (!res.ok || !res.body) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || `AI request failed (${res.status}).`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let finalMeta: Partial<MultiBrainStreamResult> = {};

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
        const evt = JSON.parse(dataStr) as {
          type?: string;
          text?: string;
          error?: string;
          providerId?: string;
          providerName?: string;
          model?: string;
          usedSlot?: 'primary_brain' | 'secondary_brain';
          latencyMs?: number;
          firstTokenMs?: number;
          failoverOccurred?: boolean;
          failoverNotice?: string;
          recoveryNotice?: string;
          refusal?: boolean;
        };
        if (evt.type === 'delta' && evt.text) {
          fullText += evt.text;
          options.onDelta?.(evt.text, fullText);
        } else if (evt.type === 'error') {
          throw new Error(evt.error || 'AI provider error.');
        } else if (evt.type === 'done') {
          finalMeta = {
            providerId: evt.providerId || 'unknown',
            providerName: evt.providerName || 'AI Provider',
            model: evt.model || '',
            usedSlot: evt.usedSlot || 'primary_brain',
            latencyMs: evt.latencyMs || 0,
            firstTokenMs: evt.firstTokenMs,
            failoverOccurred: Boolean(evt.failoverOccurred),
            failoverNotice: evt.failoverNotice,
            recoveryNotice: evt.recoveryNotice,
            refusal: Boolean(evt.refusal),
          };
        }
      } catch (e) {
        if (e instanceof Error && e.message && !e.message.startsWith('Unexpected token')) {
          throw e;
        }
      }
    }
  }

  return {
    text: fullText,
    providerId: finalMeta.providerId || 'unknown',
    providerName: finalMeta.providerName || 'AI Provider',
    model: finalMeta.model || '',
    usedSlot: finalMeta.usedSlot || 'primary_brain',
    latencyMs: finalMeta.latencyMs || 0,
    firstTokenMs: finalMeta.firstTokenMs,
    failoverOccurred: Boolean(finalMeta.failoverOccurred),
    failoverNotice: finalMeta.failoverNotice,
    recoveryNotice: finalMeta.recoveryNotice,
    refusal: finalMeta.refusal,
  };
}
