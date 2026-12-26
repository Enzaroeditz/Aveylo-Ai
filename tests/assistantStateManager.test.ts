import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAssistantStatePresentation,
  resolveAssistantState,
  GEMINI_KEY_MISSING_MESSAGE,
  type AssistantState,
} from '../src/state/assistantStateManager';

test('resolveAssistantState covers all 15 canonical states without contradiction', () => {
  const cases: Array<[Parameters<typeof resolveAssistantState>[0], AssistantState]> = [
    [{ isOnline: true, hasGeminiKey: true, isInitializing: true }, 'INITIALIZING'],
    [{ isOnline: true, hasGeminiKey: true, startupActive: true }, 'STARTUP_ANIMATION'],
    [{ isOnline: true, hasGeminiKey: true, startupActive: true, isGreeting: true }, 'GREETING'],
    [{ isOnline: true, hasGeminiKey: true, isGreeting: true }, 'GREETING'],
    [{ isOnline: true, hasGeminiKey: false }, 'CONFIGURATION_REQUIRED'],
    [{ isOnline: true, hasGeminiKey: true, errorCode: 'MISSING_API_KEY' }, 'CONFIGURATION_REQUIRED'],
    [{ isOnline: true, hasGeminiKey: true, errorCode: 'CONFIGURATION_REQUIRED' }, 'CONFIGURATION_REQUIRED'],
    [{ isOnline: true, hasGeminiKey: true, micPermissionDenied: true }, 'PERMISSION_REQUIRED'],
    [{ isOnline: false, hasGeminiKey: true }, 'OFFLINE'],
    [{ isOnline: true, hasGeminiKey: true, errorMessage: 'Socket closed' }, 'ERROR'],
    [{ isOnline: true, hasGeminiKey: true, isReconnecting: true, errorMessage: 'Retry' }, 'RECONNECTING'],
    [{ isOnline: true, hasGeminiKey: true, isConnecting: true }, 'CONNECTING'],
    [{ isOnline: true, hasGeminiKey: true, isInterrupted: true }, 'INTERRUPTED'],
    [{ isOnline: true, hasGeminiKey: true, isSpeaking: true }, 'SPEAKING'],
    [{ isOnline: true, hasGeminiKey: true, isProcessing: true }, 'PROCESSING'],
    [{ isOnline: true, hasGeminiKey: true, isLiveSessionActive: true, setupComplete: true, micCaptureActive: true }, 'LISTENING'],
    [{ isOnline: true, hasGeminiKey: true, isLiveSessionActive: true, setupComplete: true, micCaptureActive: false }, 'READY'],
    [{ isOnline: true, hasGeminiKey: true }, 'IDLE'],
  ];

  for (const [input, expected] of cases) {
    assert.equal(resolveAssistantState(input), expected);
  }
});

test('never reports LISTENING or LIVE when setupComplete or micCaptureActive is false', () => {
  const connectingState = resolveAssistantState({
    isOnline: true,
    hasGeminiKey: true,
    isLiveSessionActive: true,
    setupComplete: false,
    micCaptureActive: true,
    isConnecting: true,
  });
  assert.equal(connectingState, 'CONNECTING');
  assert.equal(getAssistantStatePresentation(connectingState).isLiveVerified, false);
  assert.equal(getAssistantStatePresentation(connectingState).isMicActive, false);

  const readyOnly = resolveAssistantState({
    isOnline: true,
    hasGeminiKey: true,
    isLiveSessionActive: true,
    setupComplete: true,
    micCaptureActive: false,
  });
  assert.equal(readyOnly, 'READY');
  assert.equal(getAssistantStatePresentation(readyOnly).isMicActive, false);
});

test('missing Gemini key yields CONFIGURATION_REQUIRED with clear message and open_settings action', () => {
  const state = resolveAssistantState({
    isOnline: true,
    hasGeminiKey: false,
  });
  const pres = getAssistantStatePresentation(state);
  assert.equal(state, 'CONFIGURATION_REQUIRED');
  assert.equal(pres.actionRequired, 'open_settings');
  assert.equal(pres.shortHint, GEMINI_KEY_MISSING_MESSAGE);
  assert.equal(pres.isLiveVerified, false);
});

test('getAssistantStatePresentation returns valid metadata for every canonical state', () => {
  const all: AssistantState[] = [
    'INITIALIZING',
    'STARTUP_ANIMATION',
    'GREETING',
    'IDLE',
    'CONNECTING',
    'READY',
    'LISTENING',
    'PROCESSING',
    'SPEAKING',
    'INTERRUPTED',
    'RECONNECTING',
    'OFFLINE',
    'PERMISSION_REQUIRED',
    'CONFIGURATION_REQUIRED',
    'ERROR',
  ];
  for (const s of all) {
    const p = getAssistantStatePresentation(s);
    assert.equal(p.state, s);
    assert.ok(p.label.length > 0);
    assert.ok(p.badgeText.length > 0);
  }
});
