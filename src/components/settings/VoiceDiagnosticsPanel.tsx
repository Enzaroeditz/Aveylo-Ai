import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  KeyRound,
  Mic,
  Radio,
  RefreshCw,
  RotateCcw,
  Volume2,
  AlertTriangle,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { redactSecrets } from '../../config/geminiConfig';
import {
  getVoiceDiagnosticsNative,
  isAndroidNativeHost,
  reconnectGeminiLiveNative,
  restartVoiceEngineNative,
  testMicrophoneNative,
  testSpeakerNative,
  testWelcomeVoiceNative,
} from '../../bridge/moshiNativeBridge';

export interface VoiceDiagnosticsTelemetry {
  platform: 'android-native' | 'web-preview';
  micPermission: string;
  micCaptureActive: boolean;
  audioRms: number;
  framesCaptured: number;
  framesSent: number;
  framesReceived: number;
  sampleRateUsed?: number;
  lastReadCode?: number;
  wsState: string;
  setupComplete: boolean;
  brainModelStatus: string;
  voiceModelStatus: string;
  speakerStatus: string;
  ttsStatus: string;
  lastError: string;
  lastFailureReason: string;
  updatedAt: string;
}

interface VoiceDiagnosticsPanelProps {
  brainModel: string;
  liveModel: string;
  hasGeminiKey: boolean;
  onTestGeminiKey: () => Promise<{ ok: boolean; message: string }>;
  onTestBrainModel: () => Promise<{ ok: boolean; message: string }>;
  onTestVoiceModel: () => Promise<{ ok: boolean; message: string }>;
  onReconnectLiveWeb?: () => Promise<{ ok: boolean; message: string }>;
  onRestartVoiceWeb?: () => Promise<{ ok: boolean; message: string }>;
  onTestWelcomeWeb?: () => Promise<{ ok: boolean; message: string }>;
  wsConnected?: boolean;
  setupComplete?: boolean;
  lastAppError?: string | null;
}

interface ActionResult {
  action: string;
  ok: boolean;
  message: string;
  at: string;
}

export const VoiceDiagnosticsPanel: React.FC<VoiceDiagnosticsPanelProps> = ({
  brainModel,
  liveModel,
  hasGeminiKey,
  onTestGeminiKey,
  onTestBrainModel,
  onTestVoiceModel,
  onReconnectLiveWeb,
  onRestartVoiceWeb,
  onTestWelcomeWeb,
  wsConnected = false,
  setupComplete = false,
  lastAppError = null,
}) => {
  const [telemetry, setTelemetry] = useState<VoiceDiagnosticsTelemetry>({
    platform: isAndroidNativeHost() ? 'android-native' : 'web-preview',
    micPermission: 'unknown',
    micCaptureActive: false,
    audioRms: 0,
    framesCaptured: 0,
    framesSent: 0,
    framesReceived: 0,
    wsState: wsConnected ? 'open' : 'closed',
    setupComplete,
    brainModelStatus: hasGeminiKey ? 'configured' : 'missing_key',
    voiceModelStatus: hasGeminiKey ? 'configured' : 'missing_key',
    speakerStatus: 'idle',
    ttsStatus: 'unknown',
    lastError: lastAppError ? redactSecrets(lastAppError) : 'None',
    lastFailureReason: 'None',
    updatedAt: new Date().toISOString(),
  });
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ActionResult | null>(null);
  const [copied, setCopied] = useState(false);

  const refreshTelemetry = useCallback(async () => {
    const isNative = isAndroidNativeHost();
    if (isNative) {
      const nativeDiag = getVoiceDiagnosticsNative();
      if (nativeDiag) {
        setTelemetry({
          platform: 'android-native',
          micPermission: String(nativeDiag.micPermission ?? 'unknown'),
          micCaptureActive: Boolean(nativeDiag.micCaptureActive),
          audioRms: Number(nativeDiag.audioRms ?? 0),
          framesCaptured: Number(nativeDiag.framesCaptured ?? 0),
          framesSent: Number(nativeDiag.framesSent ?? 0),
          framesReceived: Number(nativeDiag.framesReceived ?? 0),
          sampleRateUsed:
            typeof nativeDiag.sampleRateUsed === 'number' ? nativeDiag.sampleRateUsed : undefined,
          lastReadCode:
            typeof nativeDiag.lastReadCode === 'number' ? nativeDiag.lastReadCode : undefined,
          wsState: String(nativeDiag.wsState ?? (wsConnected ? 'open' : 'closed')),
          setupComplete: Boolean(nativeDiag.setupComplete),
          brainModelStatus: hasGeminiKey ? 'configured' : 'missing_key',
          voiceModelStatus: nativeDiag.setupComplete
            ? 'ready'
            : hasGeminiKey
            ? 'configured'
            : 'missing_key',
          speakerStatus: String(nativeDiag.speakerStatus ?? 'idle'),
          ttsStatus: String(nativeDiag.ttsStatus ?? 'unknown'),
          lastError: redactSecrets(String(nativeDiag.lastError || lastAppError || 'None')),
          lastFailureReason: redactSecrets(String(nativeDiag.lastFailureReason || 'None')),
          updatedAt: new Date().toISOString(),
        });
        return;
      }
    }

    let micPermission = 'prompt';
    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        micPermission = res.state;
      }
    } catch {
      micPermission = 'unknown';
    }

    setTelemetry((prev) => ({
      ...prev,
      platform: isNative ? 'android-native' : 'web-preview',
      micPermission,
      wsState: wsConnected ? 'open' : 'closed',
      setupComplete,
      brainModelStatus: hasGeminiKey ? 'configured' : 'missing_key',
      voiceModelStatus: setupComplete ? 'ready' : hasGeminiKey ? 'configured' : 'missing_key',
      ttsStatus: 'speechSynthesis' in window ? 'available' : 'unavailable',
      lastError: redactSecrets(lastAppError || 'None'),
      updatedAt: new Date().toISOString(),
    }));
  }, [hasGeminiKey, lastAppError, setupComplete, wsConnected]);

  useEffect(() => {
    void refreshTelemetry();
    const timer = window.setInterval(() => {
      void refreshTelemetry();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [refreshTelemetry]);

  const runAction = async (action: string, fn: () => Promise<{ ok: boolean; message: string }>) => {
    setRunningAction(action);
    try {
      const result = await fn();
      setLastResult({
        action,
        ok: result.ok,
        message: redactSecrets(result.message),
        at: new Date().toLocaleTimeString(),
      });
    } catch (err: any) {
      setLastResult({
        action,
        ok: false,
        message: redactSecrets(err?.message || 'Action failed.'),
        at: new Date().toLocaleTimeString(),
      });
    } finally {
      setRunningAction(null);
      void refreshTelemetry();
    }
  };

  const handleTestMicrophone = () =>
    runAction('Test Microphone', async () => {
      if (isAndroidNativeHost()) {
        const res = testMicrophoneNative(1200);
        if (!res) return { ok: false, message: 'Native microphone test unavailable.' };
        return {
          ok: Boolean(res.ok),
          message: String(res.message || (res.ok ? 'Microphone capture verified.' : 'Mic test failed.')),
        };
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        return { ok: false, message: 'Browser microphone API is unavailable.' };
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let peak = 0;
      await new Promise((r) => setTimeout(r, 600));
      analyser.getByteTimeDomainData(data);
      for (const v of data) {
        peak = Math.max(peak, Math.abs((v - 128) / 128));
      }
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
      setTelemetry((prev) => ({
        ...prev,
        micPermission: 'granted',
        audioRms: Number(peak.toFixed(3)),
        framesCaptured: prev.framesCaptured + 1,
      }));
      return {
        ok: true,
        message: `Microphone active (peak level ${peak.toFixed(3)}).`,
      };
    });

  const handleTestSpeaker = () =>
    runAction('Test Speaker', async () => {
      if (isAndroidNativeHost()) {
        const res = testSpeakerNative();
        if (!res) return { ok: false, message: 'Native speaker test unavailable.' };
        return {
          ok: Boolean(res.ok),
          message: String(res.message || (res.ok ? 'Test chime played.' : 'Speaker test failed.')),
        };
      }
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.38);
      setTimeout(() => void ctx.close(), 500);
      setTelemetry((prev) => ({ ...prev, speakerStatus: 'verified' }));
      return { ok: true, message: 'Short audio chime sent to speaker output.' };
    });

  const handleTestWelcomeVoice = () =>
    runAction('Test Welcome Voice', async () => {
      if (isAndroidNativeHost()) {
        const res = testWelcomeVoiceNative('Welcome sir, how can I help you?');
        if (!res) return { ok: false, message: 'Native TTS welcome voice unavailable.' };
        return {
          ok: Boolean(res.ok),
          message: String(res.message || 'Queued offline welcome voice.'),
        };
      }
      if (onTestWelcomeWeb) return onTestWelcomeWeb();
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance('Welcome sir, how can I help you?');
        utt.rate = 0.96;
        utt.pitch = 0.9;
        window.speechSynthesis.speak(utt);
        return { ok: true, message: 'Welcome greeting spoken via browser speech synthesis.' };
      }
      return { ok: false, message: 'Offline TTS engine unavailable on this browser.' };
    });

  const handleRestartVoiceEngine = () =>
    runAction('Restart Voice Engine', async () => {
      if (isAndroidNativeHost()) {
        const res = restartVoiceEngineNative();
        if (!res) return { ok: false, message: 'Native voice engine restart unavailable.' };
        return {
          ok: Boolean(res.ok),
          message: String(res.message || 'Voice engine restarted.'),
        };
      }
      if (onRestartVoiceWeb) return onRestartVoiceWeb();
      return { ok: true, message: 'Web voice engine state refreshed.' };
    });

  const handleReconnectLive = () =>
    runAction('Reconnect Gemini Live', async () => {
      if (isAndroidNativeHost()) {
        const res = reconnectGeminiLiveNative();
        if (!res) return { ok: false, message: 'Native Gemini Live reconnect unavailable.' };
        return {
          ok: Boolean(res.ok),
          message: String(res.message || 'Reconnect requested.'),
        };
      }
      if (onReconnectLiveWeb) return onReconnectLiveWeb();
      return { ok: false, message: 'Start a Live voice session to reconnect.' };
    });

  const handleCopyDiagnostics = async () => {
    const safeReport = {
      app: 'AVEYLO AI',
      company: 'Aveylo Tech Co.',
      platform: telemetry.platform,
      hasGeminiKey,
      brainModel,
      liveModel,
      telemetry: {
        ...telemetry,
        lastError: redactSecrets(telemetry.lastError),
        lastFailureReason: redactSecrets(telemetry.lastFailureReason),
      },
      lastAction: lastResult
        ? { ...lastResult, message: redactSecrets(lastResult.message) }
        : null,
      note: 'Redacted report — contains no API keys, tokens, raw audio, or private chat history.',
    };
    const text = redactSecrets(JSON.stringify(safeReport, null, 2));
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setLastResult({
        action: 'Copy Diagnostics',
        ok: false,
        message: 'Clipboard permission denied.',
        at: new Date().toLocaleTimeString(),
      });
    }
  };

  const metrics = [
    { label: 'Mic Permission', value: telemetry.micPermission },
    { label: 'Mic Capture', value: telemetry.micCaptureActive ? 'Active' : 'Idle' },
    { label: 'RMS Level', value: telemetry.audioRms.toFixed(3) },
    { label: 'Frames Captured', value: String(telemetry.framesCaptured) },
    { label: 'Frames Sent', value: String(telemetry.framesSent) },
    { label: 'Frames Received', value: String(telemetry.framesReceived) },
    { label: 'WebSocket State', value: telemetry.wsState },
    { label: 'Setup Complete', value: telemetry.setupComplete ? 'Yes' : 'No' },
    { label: 'Brain Model', value: telemetry.brainModelStatus },
    { label: 'Voice Model', value: telemetry.voiceModelStatus },
    { label: 'Speaker Status', value: telemetry.speakerStatus },
    { label: 'Offline TTS', value: telemetry.ttsStatus },
  ];

  const actions = [
    {
      label: 'Test Gemini API Key',
      icon: KeyRound,
      onClick: () => runAction('Test Gemini API Key', onTestGeminiKey),
    },
    {
      label: 'Test Brain Model',
      icon: Sparkles,
      onClick: () => runAction('Test Brain Model', onTestBrainModel),
    },
    {
      label: 'Test Live Voice Model',
      icon: Radio,
      onClick: () => runAction('Test Live Voice Model', onTestVoiceModel),
    },
    { label: 'Test Microphone', icon: Mic, onClick: handleTestMicrophone },
    { label: 'Test Speaker', icon: Volume2, onClick: handleTestSpeaker },
    { label: 'Test Welcome Voice', icon: Activity, onClick: handleTestWelcomeVoice },
    { label: 'Restart Voice Engine', icon: RotateCcw, onClick: handleRestartVoiceEngine },
    { label: 'Reconnect Gemini Live', icon: Wifi, onClick: handleReconnectLive },
  ];

  return (
    <section
      aria-label="Voice Diagnostics"
      className="rounded-2xl border border-white/12 bg-black/35 backdrop-blur-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white tracking-wide">Voice Diagnostics</h3>
            <p className="text-xs text-white/55">
              Live hardware, WebSocket, and model checks ({telemetry.platform === 'android-native' ? 'Android Native' : 'Web Preview'})
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshTelemetry()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-white/85 transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleCopyDiagnostics()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs text-cyan-200 transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? 'Copied' : 'Copy Diagnostics'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {actions.map(({ label, icon: Icon, onClick }) => {
          const busy = runningAction === label;
          return (
            <button
              key={label}
              type="button"
              disabled={runningAction !== null}
              onClick={() => void onClick()}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-50 text-left text-xs font-medium text-white/90 transition cursor-pointer"
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 text-cyan-300 ${busy ? 'animate-spin' : ''}`} />
              <span className="leading-tight">{busy ? 'Running…' : label}</span>
            </button>
          );
        })}
      </div>

      {lastResult && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
            lastResult.ok
              ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100'
              : 'border-rose-400/30 bg-rose-500/10 text-rose-100'
          }`}
        >
          {lastResult.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
          )}
          <div className="min-w-0">
            <div className="font-semibold">
              {lastResult.action} · {lastResult.at}
            </div>
            <div className="text-white/85 break-words">{lastResult.message}</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {metrics.map((m) => (
          <div
            key={m.label}
            className="rounded-xl border border-white/10 bg-black/30 px-3 py-2"
          >
            <div className="text-[10px] uppercase tracking-wider text-white/45">{m.label}</div>
            <div className="text-xs font-medium text-white/90 mt-0.5 truncate">{m.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-white/45">Last Error</div>
          <div className="text-white/80 break-words mt-0.5">{telemetry.lastError || 'None'}</div>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/30 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-white/45">Last Failure Reason</div>
          <div className="text-white/80 break-words mt-0.5">{telemetry.lastFailureReason || 'None'}</div>
        </div>
      </div>
    </section>
  );
};
