import type { Content, Part } from '@google/genai';

export interface RawHistoryItem {
  text?: unknown;
  isUser?: unknown;
}

export interface ContextBuildOptions {
  maxTurns?: number;
  maxCharsPerTurn?: number;
  maxTotalChars?: number;
}

export interface ManagedConversationContext {
  historyContents: Content[];
  currentUserTurn: Content;
  allContents: Content[];
  truncatedTurns: number;
  totalChars: number;
}

/**
 * Normalizes and bounds client conversation history so model context never grows
 * unboundedly, keeping system instructions, history turns, tool calls, and
 * tool responses cleanly separated.
 */
export function buildManagedConversationContext(
  rawHistory: unknown,
  currentMessage: string,
  options: ContextBuildOptions = {}
): ManagedConversationContext {
  const maxTurns = options.maxTurns ?? 12;
  const maxCharsPerTurn = options.maxCharsPerTurn ?? 1200;
  const maxTotalChars = options.maxTotalChars ?? 8000;

  const trimmedMessage = currentMessage.trim().slice(0, 2000);
  const currentUserTurn: Content = {
    role: 'user',
    parts: [{ text: trimmedMessage }],
  };

  if (!Array.isArray(rawHistory) || rawHistory.length === 0) {
    return {
      historyContents: [],
      currentUserTurn,
      allContents: [currentUserTurn],
      truncatedTurns: 0,
      totalChars: trimmedMessage.length,
    };
  }

  const sanitized: { role: 'user' | 'model'; text: string }[] = [];
  for (const item of rawHistory) {
    if (!item || typeof item !== 'object') continue;
    const record = item as RawHistoryItem;
    if (typeof record.text !== 'string') continue;
    const text = record.text.trim().slice(0, maxCharsPerTurn);
    if (!text) continue;
    sanitized.push({
      role: record.isUser ? 'user' : 'model',
      text,
    });
  }

  // Keep only the most recent maxTurns and enforce maxTotalChars budget
  const sliced = sanitized.slice(-maxTurns);
  const truncatedTurns = Math.max(0, sanitized.length - sliced.length);

  const selected: Content[] = [];
  let charBudget = Math.max(0, maxTotalChars - trimmedMessage.length);

  for (let i = sliced.length - 1; i >= 0; i--) {
    const turn = sliced[i];
    if (turn.text.length > charBudget) {
      break;
    }
    charBudget -= turn.text.length;
    selected.unshift({
      role: turn.role,
      parts: [{ text: turn.text }],
    });
  }

  const totalChars =
    selected.reduce(
      (sum, c) => sum + ((c.parts?.[0] as { text?: string } | undefined)?.text?.length ?? 0),
      0
    ) + trimmedMessage.length;

  return {
    historyContents: selected,
    currentUserTurn,
    allContents: [...selected, currentUserTurn],
    truncatedTurns: truncatedTurns + (sliced.length - selected.length),
    totalChars,
  };
}

export function appendToolExecutionRound(
  contents: Content[],
  modelCandidateContent: Content,
  functionResponseParts: Part[]
): Content[] {
  return [
    ...contents,
    modelCandidateContent,
    {
      role: 'user',
      parts: functionResponseParts,
    },
  ];
}
