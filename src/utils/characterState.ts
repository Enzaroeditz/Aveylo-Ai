import type { CharacterState } from '../types/moshi';

export type ActivityState = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING';

export interface CharacterStateInput {
  isOnline: boolean;
  activityState: ActivityState;
  isActive: boolean;
  isMuted: boolean;
  isSleeping: boolean;
}

/**
 * Deterministic state priority resolver so character animations never flicker
 * or enter conflicting states across voice, tool execution, sleep, and offline transitions.
 */
export function resolveCharacterState(input: CharacterStateInput): CharacterState {
  if (!input.isOnline) return 'OFFLINE';
  if (input.activityState === 'SPEAKING') return 'SPEAKING';
  if (input.activityState === 'THINKING') return 'THINKING';
  if (input.activityState === 'LISTENING' || (input.isActive && !input.isMuted)) {
    return 'LISTENING';
  }
  if (input.isSleeping) return 'SLEEPING';
  return 'IDLE';
}

export function resolvePostOperationActivity(isMicActive: boolean): ActivityState {
  return isMicActive ? 'LISTENING' : 'IDLE';
}
