import { AI_MODEL_CONFIG, getSharedAi } from './aiConfig';

export interface PlannedAgentStep {
  step: number;
  caption: string;
  action: 'open_app' | 'tap_text' | 'type_text' | 'scroll' | 'back' | 'home' | 'wait' | 'done';
  target?: string;
  text?: string;
  direction?: 'DOWN' | 'UP' | 'LEFT' | 'RIGHT';
  app?: string;
  reason: string;
  requiresConfirmation: boolean;
}

export interface AgentPlanResponse {
  goal: string;
  summary: string;
  steps: PlannedAgentStep[];
}

const SENSITIVE_TERMS = [
  'send',
  'pay',
  'buy',
  'purchase',
  'checkout',
  'order',
  'delete',
  'uninstall',
  'remove',
  'transfer',
  'post',
  'follow',
  'bhej',
];

function isSensitiveStep(step: Partial<PlannedAgentStep>): boolean {
  const hay = `${step.target ?? ''} ${step.caption ?? ''} ${step.reason ?? ''}`.toLowerCase();
  if (step.action === 'tap_text' && SENSITIVE_TERMS.some((t) => hay.includes(t))) {
    return true;
  }
  return false;
}

export async function planAutonomousTaskSteps(goalRaw: string): Promise<AgentPlanResponse> {
  const goal = goalRaw.trim().slice(0, 500);
  if (!goal) {
    throw Object.assign(new Error('Goal text is required.'), { statusCode: 400 });
  }

  const ai = getSharedAi();
  const systemInstruction = [
    'You are MOSHI, an autonomous Android screen assistant.',
    'Break the user goal into a clear, safe, concise sequence of 3 to 8 concrete screen steps.',
    'Allowed action values: "open_app", "tap_text", "type_text", "scroll", "back", "home", "wait", "done".',
    'Never include password entry, lock-screen bypass, or unsolicited harassment steps.',
    'Keep each caption SHORT UPPERCASE TICKER style (2-4 words, e.g. "CHECKING SCREEN", "OPENING APP", "TAPPING SEARCH", "TYPING QUERY", "SCROLLING DOWN", "CONFIRM SEND", "DONE").',
    'Mark requiresConfirmation=true for any step that sends a message, posts, pays, deletes, transfers, or modifies accounts.',
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_MODEL_CONFIG.chatTimeoutMs);

  try {
    const interaction = await ai.interactions.create({
      model: AI_MODEL_CONFIG.textModel,
      system_instruction: systemInstruction,
      input: `User goal: ${goal}`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            steps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  caption: { type: 'string' },
                  action: {
                    type: 'string',
                    enum: ['open_app', 'tap_text', 'type_text', 'scroll', 'back', 'home', 'wait', 'done'],
                  },
                  target: { type: 'string' },
                  text: { type: 'string' },
                  direction: { type: 'string', enum: ['DOWN', 'UP', 'LEFT', 'RIGHT'] },
                  app: { type: 'string' },
                  reason: { type: 'string' },
                  requiresConfirmation: { type: 'boolean' },
                },
                required: ['caption', 'action', 'reason'],
              },
            },
          },
          required: ['summary', 'steps'],
        },
      },
    });

    const raw = (interaction.output_text ?? '').trim();
    if (!raw) {
      throw new Error('Empty planner response from Gemini.');
    }
    const parsed = JSON.parse(raw) as {
      summary?: string;
      steps?: Array<Partial<PlannedAgentStep>>;
    };

    const steps: PlannedAgentStep[] = Array.isArray(parsed.steps)
      ? parsed.steps.slice(0, 10).map((s, idx) => {
          const action =
            s.action === 'open_app' ||
            s.action === 'tap_text' ||
            s.action === 'type_text' ||
            s.action === 'scroll' ||
            s.action === 'back' ||
            s.action === 'home' ||
            s.action === 'wait' ||
            s.action === 'done'
              ? s.action
              : 'wait';
          const normalized: PlannedAgentStep = {
            step: idx + 1,
            caption: String(s.caption || action).toUpperCase().slice(0, 40),
            action,
            target: s.target ? String(s.target).slice(0, 80) : undefined,
            text: s.text ? String(s.text).slice(0, 240) : undefined,
            direction:
              s.direction === 'UP' || s.direction === 'DOWN' || s.direction === 'LEFT' || s.direction === 'RIGHT'
                ? s.direction
                : undefined,
            app: s.app ? String(s.app).slice(0, 60) : undefined,
            reason: String(s.reason || 'Planned step').slice(0, 180),
            requiresConfirmation: Boolean(s.requiresConfirmation) || isSensitiveStep(s),
          };
          return normalized;
        })
      : [];

    return {
      goal,
      summary: String(parsed.summary || 'Planned autonomous steps.').slice(0, 240),
      steps,
    };
  } finally {
    clearTimeout(timeout);
  }
}
