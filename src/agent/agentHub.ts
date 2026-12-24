/**
 * Modular 6-domain Agent Command Center state & task persistence.
 * Never claims an unexecuted action succeeded; tracks real execution status,
 * pending confirmations, pause/resume/cancel/retry lifecycle, and history.
 */

export type AgentDomainId =
  | 'device_control'
  | 'communication'
  | 'productivity'
  | 'research'
  | 'memory'
  | 'customization';

export type AgentRunStatus =
  | 'IDLE'
  | 'PLANNING'
  | 'RUNNING'
  | 'PAUSED'
  | 'AWAITING_CONFIRMATION'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'FAILED';

export interface AgentDomainMeta {
  id: AgentDomainId;
  title: string;
  subtitle: string;
  sampleGoal: string;
  requiresPermission?: string;
}

export interface AgentTimelineItem {
  id: string;
  step: number;
  caption: string;
  detail: string;
  status: 'ok' | 'pending' | 'paused' | 'failed' | 'skipped';
  timestamp: number;
}

export interface AgentTaskHistoryEntry {
  id: string;
  domain: AgentDomainId;
  goal: string;
  status: AgentRunStatus;
  summary: string;
  stepsCount: number;
  timestamp: number;
}

export interface ProductivityItem {
  id: string;
  kind: 'reminder' | 'task' | 'note' | 'alarm';
  text: string;
  due?: string;
  done: boolean;
  createdAt: number;
}

export const AGENT_DOMAINS: AgentDomainMeta[] = [
  {
    id: 'device_control',
    title: 'Device Control',
    subtitle: 'Apps, screen reading, volume, scroll & tap actions',
    sampleGoal: 'Open YouTube and search lo-fi music',
    requiresPermission: 'Accessibility Service (Android)',
  },
  {
    id: 'communication',
    title: 'Communication',
    subtitle: 'Phone calls, SMS drafts & WhatsApp preparation',
    sampleGoal: 'Prepare an SMS draft for close friend',
    requiresPermission: 'Contacts & Confirmation Gate',
  },
  {
    id: 'productivity',
    title: 'Personal Productivity',
    subtitle: 'Reminders, tasks, alarms & quick notes saved locally',
    sampleGoal: 'Remind me to drink water in 30 minutes',
  },
  {
    id: 'research',
    title: 'Internet Research',
    subtitle: 'Structured lookup plans & live search preparation',
    sampleGoal: 'Research top React performance tips for mobile WebView',
  },
  {
    id: 'memory',
    title: 'Memory Agent',
    subtitle: 'Store, retrieve & organize personal preferences',
    sampleGoal: 'Remember that I prefer Hinglish responses',
  },
  {
    id: 'customization',
    title: 'App Customization',
    subtitle: 'Theme, font, voice, language, Sentinel/Beast & effects',
    sampleGoal: 'Switch theme to Titanium Mono',
  },
];

export function classifyGoalDomain(goal: string): AgentDomainId {
  const lower = goal.toLowerCase();
  if (/(remember|memory|yaad\s+(?!dila)|forget|mera naam|my name)/.test(lower)) {
    return 'memory';
  }
  if (/(remind|alarm|todo|task|note|schedule|timer|yaad dila)/.test(lower)) {
    return 'productivity';
  }
  if (/(switch|change|set|apply|enable|turn on|laga)\b.*(theme|font|voice|language|beast|sentinel|ultron|hologram|reactor|crimson|solar|scarlet|titanium|sakura|animation|effect)|^(theme|font|voice|beast mode|sentinel mode)/.test(lower)) {
    return 'customization';
  }
  if (/(call|sms|message|text|whatsapp|email|mail)/.test(lower)) {
    return 'communication';
  }
  if (/(search|research|find out|compare|latest|news|weather)/.test(lower)) {
    return 'research';
  }
  return 'device_control';
}

const HISTORY_KEY = 'aveylo_agent_history_v1';
const PRODUCTIVITY_KEY = 'aveylo_productivity_items_v1';

export function loadAgentHistory(): AgentTaskHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as AgentTaskHistoryEntry[]).slice(0, 30) : [];
  } catch {
    return [];
  }
}

export function saveAgentHistory(entries: AgentTaskHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, 30)));
  } catch {
    // ignore storage errors
  }
}

export function loadProductivityItems(): ProductivityItem[] {
  try {
    const raw = localStorage.getItem(PRODUCTIVITY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ProductivityItem[]).slice(0, 60) : [];
  } catch {
    return [];
  }
}

export function saveProductivityItems(items: ProductivityItem[]): void {
  try {
    localStorage.setItem(PRODUCTIVITY_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore storage errors
  }
}

export function parseProductivityGoal(goal: string): Omit<ProductivityItem, 'id' | 'done' | 'createdAt'> {
  const lower = goal.toLowerCase();
  if (lower.includes('alarm') || lower.includes('wake')) {
    return { kind: 'alarm', text: goal.trim() };
  }
  if (lower.includes('note') || lower.includes('likh')) {
    return { kind: 'note', text: goal.trim() };
  }
  if (lower.includes('remind') || lower.includes('yaad dila')) {
    return { kind: 'reminder', text: goal.trim() };
  }
  return { kind: 'task', text: goal.trim() };
}
