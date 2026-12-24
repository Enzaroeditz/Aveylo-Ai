import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CINEMATIC_TOTAL_MS,
  getGreetingEnvelopeAmplitude,
  getParticleBudget,
  getStartupOrbPalette,
  getStartupSceneState,
  logoSpringScale,
  MINIMAL_TOTAL_MS,
  OFFICIAL_AVEYLO_PALETTE,
  shouldPlayStartup,
  STARTUP_GREETING_TEXT,
} from '../src/startup/startupManager';
import { DEFAULT_STARTUP_SETTINGS } from '../src/utils/hologramSettings';

test('exact startup greeting matches user brief', () => {
  assert.equal(STARTUP_GREETING_TEXT, 'Welcome, Sir. How can I help you?');
});

test('default startup settings match Phase 7 requirements', () => {
  assert.equal(DEFAULT_STARTUP_SETTINGS.enabled, true);
  assert.equal(DEFAULT_STARTUP_SETTINGS.voiceGreetingEnabled, true);
  assert.equal(DEFAULT_STARTUP_SETTINGS.sfxEnabled, true);
  assert.equal(DEFAULT_STARTUP_SETTINGS.animationStyle, 'cinematic');
  assert.equal(DEFAULT_STARTUP_SETTINGS.colorMode, 'follow_theme');
  assert.equal(DEFAULT_STARTUP_SETTINGS.greetingVoice, 'follow_selected');
  assert.equal(DEFAULT_STARTUP_SETTINGS.particleQuality, 'adaptive');
  assert.equal(DEFAULT_STARTUP_SETTINGS.tapToSkip, true);
  assert.equal(DEFAULT_STARTUP_SETTINGS.playFrequency, 'cold_only');
});

test('shouldPlayStartup enforces cold launch, session guard, daily mode, instant, and preview', () => {
  const base = {
    settings: { ...DEFAULT_STARTUP_SETTINGS },
    isColdLaunch: true,
    lastLaunchDate: null,
    todayDate: '2026-12-23',
    isReducedMotion: false,
    hasPlayedThisSession: false,
  };

  assert.deepEqual(shouldPlayStartup(base), {
    shouldPlay: true,
    style: 'cinematic',
    reason: 'allowed',
  });

  // Never replays during warm resume or same session
  assert.equal(shouldPlayStartup({ ...base, isColdLaunch: false }).shouldPlay, false);
  assert.equal(shouldPlayStartup({ ...base, hasPlayedThisSession: true }).shouldPlay, false);

  // First launch of the day gating
  const daily = { ...base.settings, playFrequency: 'first_of_day' as const };
  assert.equal(shouldPlayStartup({ ...base, settings: daily, lastLaunchDate: '2026-12-22' }).shouldPlay, true);
  assert.equal(shouldPlayStartup({ ...base, settings: daily, lastLaunchDate: '2026-12-23' }).shouldPlay, false);

  // Disabled / Instant bypass
  assert.equal(shouldPlayStartup({ ...base, settings: { ...base.settings, enabled: false } }).shouldPlay, false);
  assert.equal(shouldPlayStartup({ ...base, settings: { ...base.settings, animationStyle: 'instant' } }).shouldPlay, false);

  // Reduced motion degrades gracefully to minimal
  assert.equal(shouldPlayStartup({ ...base, isReducedMotion: true }).style, 'minimal');

  // Manual preview bypasses session/disabled guards
  assert.equal(
    shouldPlayStartup({ ...base, hasPlayedThisSession: true, settings: { ...base.settings, enabled: false }, isPreview: true }).shouldPlay,
    true
  );
});

test('logo spring curve hits 0.65 start, overshoots ~1.04, and settles at 1.00', () => {
  assert.ok(Math.abs(logoSpringScale(0) - 0.65) < 0.001);
  assert.ok(Math.abs(logoSpringScale(0.68) - 1.04) < 0.001);
  assert.ok(Math.abs(logoSpringScale(1) - 1.0) < 0.001);
});

test('7-scene cinematic timeline transitions monotonically across 0..7000ms', () => {
  assert.equal(getStartupSceneState(100, 'cinematic').scene, 1);
  assert.equal(getStartupSceneState(500, 'cinematic').scene, 2);
  assert.equal(getStartupSceneState(1500, 'cinematic').scene, 3);
  assert.equal(getStartupSceneState(2400, 'cinematic').scene, 4);
  assert.equal(getStartupSceneState(3300, 'cinematic').scene, 5);
  assert.equal(getStartupSceneState(4500, 'cinematic').scene, 6);
  assert.equal(getStartupSceneState(6600, 'cinematic').scene, 7);

  // Wordmark appears after A-symbol
  const at400 = getStartupSceneState(400, 'cinematic');
  assert.ok(at400.logoOpacity > 0.1);
  assert.equal(at400.wordmarkOpacity, 0);
  const at750 = getStartupSceneState(750, 'cinematic');
  assert.ok(at750.wordmarkOpacity > 0.5);

  // Greeting flag only active in Scene 6
  assert.equal(getStartupSceneState(3000, 'cinematic').greetingActive, false);
  assert.equal(getStartupSceneState(4500, 'cinematic').greetingActive, true);
  assert.equal(getStartupSceneState(6500, 'cinematic').greetingActive, false);

  // End state completes cleanly with zero overlay opacity
  const end = getStartupSceneState(CINEMATIC_TOTAL_MS, 'cinematic');
  assert.equal(end.done, true);
  assert.equal(end.overlayOpacity, 0);

  // Minimal style finishes at MINIMAL_TOTAL_MS
  assert.equal(getStartupSceneState(MINIMAL_TOTAL_MS, 'minimal').done, true);
});

test('orb palette respects official vs follow_theme modes', () => {
  const official = getStartupOrbPalette('crimson', 'classic', 'official');
  assert.equal(official.themePrimary, OFFICIAL_AVEYLO_PALETTE.cyan);

  const themed = getStartupOrbPalette('solar', 'classic', 'follow_theme');
  assert.equal(themed.cyan, OFFICIAL_AVEYLO_PALETTE.cyan);
  assert.equal(themed.themePrimary, '#FF6A35');

  const beast = getStartupOrbPalette('botanical', 'beast', 'follow_theme');
  assert.equal(beast.themePrimary, '#FF2038');
});

test('greeting voice envelope models phrase energy, natural pause, and tail settle', () => {
  assert.equal(getGreetingEnvelopeAmplitude(-10), 0);
  assert.ok(getGreetingEnvelopeAmplitude(240) > 0.35); // "Welcome"
  assert.ok(getGreetingEnvelopeAmplitude(710) > 0.45); // "Sir"
  assert.ok(getGreetingEnvelopeAmplitude(1020) < 0.15); // ~320ms natural pause
  assert.ok(getGreetingEnvelopeAmplitude(1750) > 0.35); // "How can I help you?"
  assert.equal(getGreetingEnvelopeAmplitude(3000), 0);
});

test('particle budget scales safely for mobile and low-memory devices', () => {
  const low = getParticleBudget('low', 390, true);
  const high = getParticleBudget('high', 1280, false);
  const adaptiveLow = getParticleBudget('adaptive', 390, true);
  const adaptiveStd = getParticleBudget('adaptive', 1280, false);
  assert.ok(low < high);
  assert.ok(adaptiveLow < adaptiveStd);
});
