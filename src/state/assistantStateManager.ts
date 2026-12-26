/**
 * Single authoritative Assistant State Manager for Aveylo AI.
 * Guarantees mutually exclusive states so the UI can never simultaneously display
 * conflicting states like LISTENING + ALERT + LIVE + blocking error.
 */

export type AssistantState =
  | 'INITIALIZING'
  | 'STARTUP_ANIMATION'
  | 'GREETING'
  | 'IDLE'
  | 'CONNECTING'
  | 'READY'
  | 'LISTENING'
  | 'PROCESSING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'RECONNECTING'
  | 'OFFLINE'
  | 'PERMISSION_REQUIRED'
  | 'CONFIGURATION_REQUIRED'
  | 'ERROR';

export interface AssistantStateInputs {
  isInitializing?: boolean;
  startupActive?: boolean;
  isGreeting?: boolean;
  isOnline: boolean;
  hasGeminiKey: boolean;
  micPermissionDenied?: boolean;
  isConnecting?: boolean;
  isReconnecting?: boolean;
  setupComplete?: boolean;
  micCaptureActive?: boolean;
  isProcessing?: boolean;
  isSpeaking?: boolean;
  isInterrupted?: boolean;
  isLiveSessionActive?: boolean;
  errorMessage?: string | null;
  errorCode?: string | null;
}

export interface AssistantStatePresentation {
  state: AssistantState;
  label: string;
  badgeText: string;
  orbState: 'idle' | 'listening' | 'speaking' | 'thinking' | 'alert';
  dotTone: 'emerald' | 'cyan' | 'amber' | 'rose' | 'slate';
  isLiveVerified: boolean;
  isMicActive: boolean;
  isBlockingError: boolean;
  actionRequired?: 'open_settings' | 'grant_permission' | 'retry';
  shortHint: string;
}

/**
 * Pure deterministic state resolver enforcing Aveylo's strict state priority:
 * 1. Startup / initialization / greeting
 * 2. Offline
 * 3. Configuration required (missing Gemini API key)
 * 4. Permission required (microphone denied)
 * 5. Active error
 * 6. Reconnecting / connecting
 * 7. Interrupted / speaking / processing / listening (verified ONLY when capture active + setupComplete)
 * 8. Ready (connected & setupComplete)
 * 9. Idle
 */
export function resolveAssistantState(input: AssistantStateInputs): AssistantState {
  if (input.startupActive) {
    return input.isGreeting ? 'GREETING' : 'STARTUP_ANIMATION';
  }
  if (input.isInitializing) {
    return 'INITIALIZING';
  }
  if (input.isGreeting) {
    return 'GREETING';
  }
  if (
    input.errorCode === 'CONFIGURATION_REQUIRED' ||
    input.errorCode === 'KEY_MISSING' ||
    input.errorCode === 'MISSING_API_KEY' ||
    input.errorCode === 'NO_PROVIDER_CONFIGURED'
  ) {
    return 'CONFIGURATION_REQUIRED';
  }
  if (input.errorCode === 'PERMISSION_REQUIRED' || input.micPermissionDenied) {
    return 'PERMISSION_REQUIRED';
  }
  if (!input.isOnline && !input.isSpeaking && !input.isGreeting) {
    return 'OFFLINE';
  }
  if (input.errorMessage && input.errorMessage.trim().length > 0 && !input.isReconnecting) {
    return 'ERROR';
  }
  if (input.isReconnecting) {
    return 'RECONNECTING';
  }
  if (input.isConnecting && !input.setupComplete) {
    return 'CONNECTING';
  }
  if (input.isInterrupted) {
    return 'INTERRUPTED';
  }
  if (input.isSpeaking) {
    return 'SPEAKING';
  }
  if (input.isProcessing) {
    return 'PROCESSING';
  }
  // Strict rule: never report LISTENING unless permission granted, capture active, and Live pipeline ready.
  if (input.isLiveSessionActive && input.setupComplete && input.micCaptureActive) {
    return 'LISTENING';
  }
  if (input.isLiveSessionActive && input.setupComplete) {
    return 'READY';
  }
  if (!input.hasGeminiKey) {
    return 'CONFIGURATION_REQUIRED';
  }
  return 'IDLE';
}

export function getAssistantStatePresentation(
  state: AssistantState
): AssistantStatePresentation {
  switch (state) {
    case 'INITIALIZING':
      return {
        state,
        label: 'INITIALIZING',
        badgeText: 'INIT',
        orbState: 'thinking',
        dotTone: 'cyan',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Preparing Aveylo systems…',
      };
    case 'STARTUP_ANIMATION':
      return {
        state,
        label: 'STARTING',
        badgeText: 'BOOT',
        orbState: 'idle',
        dotTone: 'cyan',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Initializing core interface…',
      };
    case 'GREETING':
      return {
        state,
        label: 'GREETING',
        badgeText: 'WELCOME',
        orbState: 'speaking',
        dotTone: 'cyan',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Welcome sir, how can I help you?',
      };
    case 'CONNECTING':
      return {
        state,
        label: 'CONNECTING',
        badgeText: 'CONNECTING',
        orbState: 'thinking',
        dotTone: 'amber',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Connecting to Gemini Live voice…',
      };
    case 'RECONNECTING':
      return {
        state,
        label: 'RECONNECTING',
        badgeText: 'RETRYING',
        orbState: 'thinking',
        dotTone: 'amber',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Reconnecting Gemini Live session…',
      };
    case 'READY':
      return {
        state,
        label: 'READY',
        badgeText: 'LIVE',
        orbState: 'idle',
        dotTone: 'emerald',
        isLiveVerified: true,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Gemini Live session ready.',
      };
    case 'LISTENING':
      return {
        state,
        label: 'LISTENING',
        badgeText: 'LIVE',
        orbState: 'listening',
        dotTone: 'emerald',
        isLiveVerified: true,
        isMicActive: true,
        isBlockingError: false,
        shortHint: 'Listening via microphone · Tap to stop',
      };
    case 'PROCESSING':
      return {
        state,
        label: 'PROCESSING',
        badgeText: 'THINKING',
        orbState: 'thinking',
        dotTone: 'cyan',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Thinking…',
      };
    case 'SPEAKING':
      return {
        state,
        label: 'SPEAKING',
        badgeText: 'SPEAKING',
        orbState: 'speaking',
        dotTone: 'cyan',
        isLiveVerified: true,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Responding · Hold to interrupt',
      };
    case 'INTERRUPTED':
      return {
        state,
        label: 'INTERRUPTED',
        badgeText: 'LIVE',
        orbState: 'listening',
        dotTone: 'amber',
        isLiveVerified: true,
        isMicActive: true,
        isBlockingError: false,
        shortHint: 'Interrupted — ready for your next prompt.',
      };
    case 'OFFLINE':
      return {
        state,
        label: 'OFFLINE',
        badgeText: 'OFFLINE',
        orbState: 'alert',
        dotTone: 'slate',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: true,
        actionRequired: 'retry',
        shortHint: 'No internet connection detected.',
      };
    case 'PERMISSION_REQUIRED':
      return {
        state,
        label: 'MIC REQUIRED',
        badgeText: 'PERM',
        orbState: 'alert',
        dotTone: 'amber',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: true,
        actionRequired: 'grant_permission',
        shortHint: 'Allow microphone permission to use voice.',
      };
    case 'CONFIGURATION_REQUIRED':
      return {
        state,
        label: 'SETUP REQUIRED',
        badgeText: 'KEY NEEDED',
        orbState: 'idle',
        dotTone: 'amber',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: true,
        actionRequired: 'open_settings',
        shortHint: 'Please configure your Gemini API key in Settings.',
      };
    case 'ERROR':
      return {
        state,
        label: 'ERROR',
        badgeText: 'ERROR',
        orbState: 'alert',
        dotTone: 'rose',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: true,
        actionRequired: 'retry',
        shortHint: 'An error occurred. Tap retry or open Settings.',
      };
    case 'IDLE':
    default:
      return {
        state: 'IDLE',
        label: 'STANDBY',
        badgeText: 'READY',
        orbState: 'idle',
        dotTone: 'emerald',
        isLiveVerified: false,
        isMicActive: false,
        isBlockingError: false,
        shortHint: 'Tap mic to start Gemini Live voice.',
      };
  }
}

export const GEMINI_KEY_MISSING_MESSAGE =
  'Please configure your Gemini API key in Settings.';
