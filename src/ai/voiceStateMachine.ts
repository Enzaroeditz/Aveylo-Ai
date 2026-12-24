/**
 * Strict voice pipeline state machine, permanent vs recoverable error classifier,
 * and bounded exponential backoff with jitter for Gemini Live & backup voice.
 */

export type VoiceEngineState =
  | 'IDLE'
  | 'VALIDATING'
  | 'CONNECTING'
  | 'INITIALIZING'
  | 'LISTENING'
  | 'UNDERSTANDING'
  | 'THINKING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'RECOVERING'
  | 'ERROR'
  | 'STOPPED';

export type VoiceRecoveryAction =
  | 'OPEN_SETTINGS'
  | 'TEST_CONNECTION'
  | 'RETRY'
  | 'SWITCH_PROVIDER'
  | 'USE_BACKUP_VOICE';

export interface ClassifiedVoiceError {
  code: string;
  permanent: boolean;
  shouldFallbackToBackup: boolean;
  title: string;
  message: string;
  actions: VoiceRecoveryAction[];
}

export const PERMANENT_VOICE_ERROR_CODES = new Set([
  'MISSING_API_KEY',
  'INVALID_API_KEY',
  'AUTH_ERROR',
  'AUTHENTICATION_FAILED',
  'PERMISSION_DENIED',
  'MIC_PERMISSION_DENIED',
  'BILLING_REQUIRED',
  'QUOTA_EXCEEDED',
  'QUOTA_EXHAUSTED',
  'UNSUPPORTED_MODEL',
  'MODEL_NOT_FOUND',
  'UNSUPPORTED_HOST',
  'STANDALONE_NO_BACKEND',
]);

export function classifyVoiceError(
  rawCode: string | undefined,
  rawMessage?: string
): ClassifiedVoiceError {
  const code = (rawCode || 'LIVE_ERROR').toUpperCase();
  const msg = rawMessage || '';
  const lower = msg.toLowerCase();

  if (code === 'MISSING_API_KEY' || lower.includes('key missing') || lower.includes('no api key')) {
    return {
      code: 'MISSING_API_KEY',
      permanent: true,
      shouldFallbackToBackup: true,
      title: 'Gemini Key Not Configured',
      message: 'Add your Google Gemini API key in Configure → AI Engine Management, or continue with Backup Voice.',
      actions: ['OPEN_SETTINGS', 'USE_BACKUP_VOICE'],
    };
  }

  if (
    code === 'INVALID_API_KEY' ||
    code === 'AUTH_ERROR' ||
    code === 'AUTHENTICATION_FAILED' ||
    lower.includes('401') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthorized')
  ) {
    return {
      code: 'INVALID_API_KEY',
      permanent: true,
      shouldFallbackToBackup: true,
      title: 'Authentication Failed',
      message: 'Your Gemini API key was rejected. Verify or replace it in AI Engine Management.',
      actions: ['OPEN_SETTINGS', 'TEST_CONNECTION', 'USE_BACKUP_VOICE'],
    };
  }

  if (code === 'PERMISSION_DENIED' || code === 'MIC_PERMISSION_DENIED' || lower.includes('microphone') && lower.includes('denied')) {
    return {
      code: 'MIC_PERMISSION_DENIED',
      permanent: true,
      shouldFallbackToBackup: false,
      title: 'Microphone Permission Denied',
      message: 'Allow microphone access in device or browser settings to talk to Aveylo.',
      actions: ['OPEN_SETTINGS', 'RETRY'],
    };
  }

  if (
    code === 'QUOTA_EXCEEDED' ||
    code === 'QUOTA_EXHAUSTED' ||
    code === 'BILLING_REQUIRED' ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('billing')
  ) {
    return {
      code: 'QUOTA_EXCEEDED',
      permanent: true,
      shouldFallbackToBackup: true,
      title: 'Gemini Quota Exceeded',
      message: 'Your Gemini API quota is exhausted for Live audio. Switch to Backup Voice to keep talking.',
      actions: ['USE_BACKUP_VOICE', 'SWITCH_PROVIDER', 'OPEN_SETTINGS'],
    };
  }

  if (
    code === 'UNSUPPORTED_MODEL' ||
    code === 'MODEL_NOT_FOUND' ||
    lower.includes('model not found') ||
    lower.includes('not supported') ||
    lower.includes('404')
  ) {
    return {
      code: 'UNSUPPORTED_MODEL',
      permanent: true,
      shouldFallbackToBackup: true,
      title: 'Unsupported Voice Model',
      message: 'The configured Live voice model is unavailable on this key. Use Backup Voice or test connection.',
      actions: ['TEST_CONNECTION', 'USE_BACKUP_VOICE', 'OPEN_SETTINGS'],
    };
  }

  if (code === 'STANDALONE_NO_BACKEND' || code === 'UNSUPPORTED_HOST') {
    return {
      code: 'STANDALONE_NO_BACKEND',
      permanent: true,
      shouldFallbackToBackup: true,
      title: 'Direct Native Voice Required',
      message: 'No WebSocket proxy server is configured on this host. Switch to native voice or Backup Voice.',
      actions: ['USE_BACKUP_VOICE', 'OPEN_SETTINGS'],
    };
  }

  if (code === 'RATE_LIMITED' || lower.includes('429') || lower.includes('rate limit')) {
    return {
      code: 'RATE_LIMITED',
      permanent: false,
      shouldFallbackToBackup: true,
      title: 'Rate Limited',
      message: 'Too many voice requests right now. Retrying shortly or switch to Backup Voice.',
      actions: ['RETRY', 'USE_BACKUP_VOICE'],
    };
  }

  return {
    code,
    permanent: PERMANENT_VOICE_ERROR_CODES.has(code),
    shouldFallbackToBackup: true,
    title: 'Voice Connection Interrupted',
    message: msg || 'Lost connection to Gemini Live. You can retry or switch instantly to Backup Voice.',
    actions: ['RETRY', 'TEST_CONNECTION', 'USE_BACKUP_VOICE', 'SWITCH_PROVIDER'],
  };
}

/**
 * Bounded exponential backoff with jitter to avoid reconnection storms.
 */
export function computeBackoffWithJitterMs(
  attempt: number,
  options: { baseMs?: number; maxMs?: number; random?: () => number } = {}
): number {
  const baseMs = options.baseMs ?? 650;
  const maxMs = options.maxMs ?? 8000;
  const rand = options.random ?? Math.random;
  const safeAttempt = Math.max(1, attempt);
  const exp = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt - 1));
  const jitterFactor = 0.75 + rand() * 0.5; // [0.75, 1.25]
  return Math.min(maxMs, Math.round(exp * jitterFactor));
}

export function voiceStateLabel(state: VoiceEngineState, engineLabel: string): string {
  switch (state) {
    case 'VALIDATING':
      return 'Validating voice config…';
    case 'CONNECTING':
      return `Connecting ${engineLabel}…`;
    case 'INITIALIZING':
      return `Initializing ${engineLabel}…`;
    case 'LISTENING':
      return `Listening (${engineLabel})…`;
    case 'UNDERSTANDING':
      return 'Understanding…';
    case 'THINKING':
      return 'Thinking…';
    case 'SPEAKING':
      return `Speaking (${engineLabel})…`;
    case 'INTERRUPTED':
      return 'Interrupted';
    case 'RECOVERING':
      return `Recovering ${engineLabel}…`;
    case 'ERROR':
      return `${engineLabel} unavailable`;
    case 'STOPPED':
      return 'Voice stopped';
    default:
      return 'Tap to speak';
  }
}

export class VoiceStateMachine {
  private current: VoiceEngineState = 'IDLE';
  private listeners = new Set<(state: VoiceEngineState) => void>();

  public getState(): VoiceEngineState {
    return this.current;
  }

  public transition(next: VoiceEngineState): VoiceEngineState {
    if (this.current !== next) {
      this.current = next;
      for (const listener of this.listeners) listener(next);
    }
    return this.current;
  }

  public subscribe(listener: (state: VoiceEngineState) => void): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
