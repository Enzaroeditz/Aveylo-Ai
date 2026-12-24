import { connectionManager } from '../services/connectionManager';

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

export async function streamMultiBrainResponse(
  options: MultiBrainStreamOptions
): Promise<MultiBrainStreamResult> {
  const url = connectionManager.resolveApiUrl('/api/ai/respond/stream');
  if (!url) {
    throw new Error('Backend server is not configured on this standalone Android build. Configure a provider key for direct Android chat.');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options.signal,
    body: JSON.stringify({
      message: options.message,
      requestId: options.requestId || `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
