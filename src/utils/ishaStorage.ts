import type {
  IshaAlarmItem,
  IshaConversationSession,
  IshaMemoryItem,
  IshaProfileSettings,
  IshaRoutine,
  IshaTaskItem,
} from '../types/isha';

export const ISHA_KEYS = {
  settings: 'isha_settings_v1',
  memories: 'isha_memories_v1',
  history: 'isha_history_v1',
  tasks: 'isha_tasks_v1',
  routines: 'isha_routines_v1',
  alarms: 'isha_alarms_v1',
} as const;

export const DEFAULT_ISHA_SETTINGS: IshaProfileSettings = {
  userName: 'Surya',
  nickname: 'Zavirox',
  city: 'Kolkata, India',
  interests: [
    'Technology',
    'AI',
    'Gaming',
    'Programming',
    'Video Editing',
    'Software Development',
  ],
  preferredApps: ['YouTube', 'GitHub', 'Spotify', 'VS Code', 'WhatsApp'],
  favoriteMusic: 'Lo-fi chill, gaming OSTs, soft indie',
  studyPreferences: 'Short focused sprints with calm reminders',
  dailyRoutineSummary: 'Morning check-in, coding & study blocks, evening unwind',
  aiModel: 'gemini-2.5-flash',
  thinkingLevel: 'low',
  responseLength: 'concise',
  webSearchDefault: false,
  incognitoMode: false,
  wakeWordEnabled: false,
  backgroundKeepAlive: false,
  reducedMotion: false,
  encryptLocalStorage: true,
  voice: {
    voiceName: 'Aoede',
    speakingStyle: 'warm',
    language: 'hinglish',
    speed: 1.0,
    pitch: 0,
    expressiveness: 0.72,
    volume: 90,
    bargeInEnabled: true,
    bargeInSensitivity: 0.34,
    vadThreshold: 0.06,
    cueTonesEnabled: false,
    outputDeviceId: '',
    inputDeviceId: '',
  },
};

export const DEFAULT_ISHA_MEMORIES: IshaMemoryItem[] = [
  {
    id: 'mem-profile-name',
    key: 'user_name',
    value: 'Surya (nickname: Zavirox)',
    category: 'profile',
    tier: 'long_term',
    createdAt: Date.now() - 86400000 * 3,
    updatedAt: Date.now() - 86400000 * 3,
  },
  {
    id: 'mem-profile-lang',
    key: 'preferred_language',
    value: 'Natural Indian Hinglish (also fluent in Hindi, English, and Bengali)',
    category: 'preference',
    tier: 'long_term',
    createdAt: Date.now() - 86400000 * 3,
    updatedAt: Date.now() - 86400000 * 3,
  },
  {
    id: 'mem-profile-interests',
    key: 'interests',
    value: 'Technology, AI, Gaming, Programming, Video Editing, and Software Development',
    category: 'profile',
    tier: 'long_term',
    createdAt: Date.now() - 86400000 * 3,
    updatedAt: Date.now() - 86400000 * 3,
  },
  {
    id: 'mem-profile-project',
    key: 'personal_project',
    value: 'Building Aveylo personal AI assistant (Aveylo Tech Co.)',
    category: 'project',
    tier: 'long_term',
    createdAt: Date.now() - 86400000 * 2,
    updatedAt: Date.now() - 86400000 * 2,
  },
];

export const DEFAULT_ISHA_ROUTINES: IshaRoutine[] = [
  {
    id: 'routine-study-mode',
    name: 'Study Mode',
    voiceTrigger: 'study mode start karo',
    description: 'Switches Aveylo to crisp focused tone and starts a 25-minute Pomodoro timer.',
    steps: [
      { id: 's1', action: 'set_style', label: 'Set focused tone', value: 'crisp' },
      { id: 's2', action: 'start_timer', label: '25 min focus timer', value: '1500' },
      { id: 's3', action: 'speak', label: 'Voice confirmation', value: 'Study mode shuru kar diya Surya. 25 minute focus karte hain, main yahin hoon.' },
    ],
  },
  {
    id: 'routine-morning-reset',
    name: 'Morning Reset',
    voiceTrigger: 'morning briefing sunao',
    description: 'Opens your personalized morning briefing with weather, news, and focus tasks.',
    steps: [
      { id: 'm1', action: 'set_style', label: 'Set warm tone', value: 'warm' },
      { id: 'm2', action: 'show_briefing', label: 'Open Daily Briefing', value: 'briefing' },
      { id: 'm3', action: 'speak', label: 'Greeting', value: 'Good morning Surya! Aaj ka briefing ready kar rahi hoon.' },
    ],
  },
  {
    id: 'routine-unwind',
    name: 'Evening Unwind',
    voiceTrigger: 'chill mode',
    description: 'Sets gentle soothing tone and opens Spotify for calm background music.',
    steps: [
      { id: 'u1', action: 'set_style', label: 'Set gentle tone', value: 'gentle' },
      { id: 'u2', action: 'open_url', label: 'Open Spotify', value: 'https://open.spotify.com' },
      { id: 'u3', action: 'speak', label: 'Relax prompt', value: 'Ab thoda relax karo Surya, main soft music khol rahi hoon.' },
    ],
  },
];

export const DEFAULT_ISHA_TASKS: IshaTaskItem[] = [
  {
    id: 'task-1',
    title: 'Test live voice barge-in interruption on headphones',
    category: 'task',
    dueLabel: 'Today',
    done: false,
    createdAt: Date.now() - 3600000 * 4,
  },
  {
    id: 'task-2',
    title: 'Review Aveylo Android project build checklist',
    category: 'study',
    dueLabel: 'Today',
    done: false,
    createdAt: Date.now() - 3600000 * 2,
  },
];

export function loadLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveLocalJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function loadInitialSettings(): IshaProfileSettings {
  const saved = loadLocalJson<Partial<IshaProfileSettings>>(ISHA_KEYS.settings, {});
  return {
    ...DEFAULT_ISHA_SETTINGS,
    ...saved,
    voice: {
      ...DEFAULT_ISHA_SETTINGS.voice,
      ...(saved.voice ?? {}),
    },
    interests:
      Array.isArray(saved.interests) && saved.interests.length > 0
        ? saved.interests
        : DEFAULT_ISHA_SETTINGS.interests,
    preferredApps:
      Array.isArray(saved.preferredApps) && saved.preferredApps.length > 0
        ? saved.preferredApps
        : DEFAULT_ISHA_SETTINGS.preferredApps,
  };
}

export type { IshaAlarmItem, IshaConversationSession, IshaMemoryItem, IshaRoutine, IshaTaskItem };
