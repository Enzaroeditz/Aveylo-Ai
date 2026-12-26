export type IshaScreen =
  | 'home'
  | 'voice'
  | 'chat'
  | 'history'
  | 'memory'
  | 'voice_studio'
  | 'controls'
  | 'briefing'
  | 'automation'
  | 'settings'
  | 'privacy'
  | 'diagnostics';

export type IshaOrbState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'OFFLINE';

export type IshaLanguage = 'hinglish' | 'en' | 'hi' | 'bn';

export type IshaSpeakingStyle = 'warm' | 'gentle' | 'playful' | 'calm' | 'crisp';

export type IshaVoiceName =
  | 'Aoede'
  | 'Leda'
  | 'Kore'
  | 'Achernar'
  | 'Zephyr'
  | 'Callirrhoe';

export type IshaResponseLength = 'concise' | 'balanced' | 'detailed';

export type IshaAiModel = 'gemini-2.5-flash' | 'gemini-2.5-pro' | 'gemini-2.5-flash-lite' | 'gemini-2.0-flash';

export interface IshaVoiceSettings {
  voiceName: IshaVoiceName;
  speakingStyle: IshaSpeakingStyle;
  language: IshaLanguage;
  speed: number; // 0.7 - 1.4
  pitch: number; // -6 to +6 semitones
  expressiveness: number; // 0 - 1
  volume: number; // 0 - 100
  bargeInEnabled: boolean;
  bargeInSensitivity: number; // 0.15 - 0.65
  vadThreshold: number; // 0.02 - 0.18
  cueTonesEnabled: boolean;
  outputDeviceId: string;
  inputDeviceId: string;
}

export interface IshaProfileSettings {
  userName: string;
  nickname: string;
  city: string;
  interests: string[];
  preferredApps: string[];
  favoriteMusic: string;
  studyPreferences: string;
  dailyRoutineSummary: string;
  aiModel: IshaAiModel;
  thinkingLevel: 'minimal' | 'low' | 'medium';
  responseLength: IshaResponseLength;
  webSearchDefault: boolean;
  incognitoMode: boolean;
  wakeWordEnabled: boolean;
  backgroundKeepAlive: boolean;
  reducedMotion: boolean;
  encryptLocalStorage: boolean;
  voice: IshaVoiceSettings;
}

export type IshaMemoryTier = 'short_term' | 'long_term';

export type IshaMemoryCategory =
  | 'profile'
  | 'preference'
  | 'project'
  | 'routine'
  | 'study'
  | 'date'
  | 'summary'
  | 'fact';

export interface IshaMemoryItem {
  id: string;
  key: string;
  value: string;
  category: IshaMemoryCategory;
  tier: IshaMemoryTier;
  createdAt: number;
  updatedAt: number;
}

export interface IshaAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'pdf' | 'text';
  data?: string; // base64 for image/pdf
  textContent?: string; // extracted text for txt/md/json/code/csv
  previewUrl?: string;
}

export interface IshaChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  sources?: Array<{ title: string; url: string }>;
  attachments?: Array<{ name: string; kind: 'image' | 'pdf' | 'text'; previewUrl?: string }>;
  errorCode?: string;
  errorHint?: string;
  firstTokenMs?: number;
  totalMs?: number;
  model?: string;
  viaVoice?: boolean;
}

export interface IshaConversationSession {
  id: string;
  title: string;
  summary?: string;
  keyPoints?: string[];
  createdAt: number;
  updatedAt: number;
  incognito?: boolean;
  messages: IshaChatMessage[];
}

export interface IshaTaskItem {
  id: string;
  title: string;
  category: 'task' | 'homework' | 'study' | 'date';
  dueLabel: string;
  done: boolean;
  createdAt: number;
}

export interface IshaRoutineStep {
  id: string;
  action: 'speak' | 'open_url' | 'start_timer' | 'set_language' | 'set_style' | 'show_briefing';
  label: string;
  value: string;
}

export interface IshaRoutine {
  id: string;
  name: string;
  voiceTrigger: string;
  description: string;
  steps: IshaRoutineStep[];
  lastRunAt?: number;
}

export interface IshaAlarmItem {
  id: string;
  label: string;
  kind: 'timer' | 'alarm' | 'reminder';
  targetTimestamp: number;
  durationSec?: number;
  active: boolean;
  triggered?: boolean;
}

export interface IshaDiagnosticEvent {
  id: string;
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  source: 'voice' | 'chat' | 'audio' | 'system' | 'device';
  code?: string;
  message: string;
}

export interface IshaLatencyMetrics {
  wsConnectMs: number | null;
  lastFirstAudioMs: number | null;
  avgFirstAudioMs: number | null;
  samples: number[];
  reconnectCount: number;
  inputSampleRate: number;
  outputSampleRate: number;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  micRms: number;
  outputRms: number;
  vadActive: boolean;
  bargeInCount: number;
}

export const ISHA_VOICES: Array<{
  id: IshaVoiceName;
  label: string;
  tone: string;
  description: string;
}> = [
  { id: 'Aoede', label: 'Aoede', tone: 'Soft & Warm', description: 'Gentle, natural Indian companion voice' },
  { id: 'Leda', label: 'Leda', tone: 'Expressive & Caring', description: 'Warm everyday conversation & gentle humor' },
  { id: 'Kore', label: 'Kore', tone: 'Clear & Calm', description: 'Crisp pronunciation for study, coding & news' },
  { id: 'Achernar', label: 'Achernar', tone: 'Quiet & Soothing', description: 'Calm, comforting late-night tone' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Bright & Friendly', description: 'Light, smiling upbeat warmth' },
  { id: 'Callirrhoe', label: 'Callirrhoe', tone: 'Smooth & Relaxed', description: 'Easygoing pacing with natural pauses' },
];

export const ISHA_LANGUAGES: Array<{ id: IshaLanguage; label: string; native: string }> = [
  { id: 'hinglish', label: 'Hinglish', native: 'Hindi + EN' },
  { id: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { id: 'en', label: 'English', native: 'Indian EN' },
  { id: 'bn', label: 'Bengali', native: 'বাংলা' },
];

export const ISHA_STYLES: Array<{ id: IshaSpeakingStyle; label: string; description: string }> = [
  { id: 'warm', label: 'Warm', description: 'Soft, caring everyday companion' },
  { id: 'gentle', label: 'Gentle', description: 'Soothing, calm unhurried delivery' },
  { id: 'playful', label: 'Playful', description: 'Light humor & smiling warmth' },
  { id: 'calm', label: 'Calm', description: 'Grounded and reassuring during stress' },
  { id: 'crisp', label: 'Crisp', description: 'Focused & concise for study and code' },
];
