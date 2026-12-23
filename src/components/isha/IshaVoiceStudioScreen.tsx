import React from 'react';
import { Play, Volume2 } from 'lucide-react';
import type { AudioDeviceOption } from '../../ai/ishaAudioEngine';
import {
  ISHA_LANGUAGES,
  ISHA_STYLES,
  ISHA_VOICES,
  type IshaProfileSettings,
} from '../../types/isha';

interface IshaVoiceStudioScreenProps {
  settings: IshaProfileSettings;
  audioDevices: AudioDeviceOption[];
  onUpdateVoice: (patch: Partial<IshaProfileSettings['voice']>) => void;
  onPreviewVoice: (sampleText: string) => void;
}

const SAMPLE_LINES = {
  hinglish: 'Haan Surya, main sun rahi hoon. Bolo na, aaj kya plan hai?',
  hi: 'हाँ सूर्य, मैं सुन रही हूँ। बताओ, आज क्या मदद करूँ?',
  en: 'Hey Surya, I am right here. Let me know what you want to work on next.',
  bn: 'হ্যাঁ সূর্য, বলো না। আমি মন দিয়ে শুনছি।',
};

export const IshaVoiceStudioScreen: React.FC<IshaVoiceStudioScreenProps> = ({
  settings,
  audioDevices,
  onUpdateVoice,
  onPreviewVoice,
}) => {
  const { voice } = settings;
  const outputs = audioDevices.filter((d) => d.kind === 'audiooutput');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            Voice Studio
          </h1>
          <p className="text-sm text-[#938EAE] mt-1">
            Original soft female Gemini Live voice profiles · No cloning or imitation
          </p>
        </div>

        <button
          type="button"
          onClick={() => onPreviewVoice(SAMPLE_LINES[voice.language])}
          className="min-h-[44px] px-5 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer self-start"
        >
          <Play className="w-4 h-4" />
          <span>Preview Voice</span>
        </button>
      </div>

      {/* Language selector */}
      <section className="isha-glass rounded-3xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Default Language (Auto-switches live)</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {ISHA_LANGUAGES.map((lang) => (
            <button
              key={lang.id}
              type="button"
              onClick={() => onUpdateVoice({ language: lang.id })}
              className={`min-h-[54px] px-3.5 rounded-2xl border text-left transition-colors cursor-pointer ${
                voice.language === lang.id
                  ? 'bg-[#7C3AED]/25 border-[#C4B5FD]/45 text-white'
                  : 'bg-white/[0.03] border-white/[0.08] text-[#BDB8D6] hover:border-white/20'
              }`}
            >
              <div className="text-sm font-medium">{lang.label}</div>
              <div className="text-xs text-[#938EAE]">{lang.native}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Voice Profiles */}
      <section className="isha-glass rounded-3xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Female Voice Timbre</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {ISHA_VOICES.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => onUpdateVoice({ voiceName: v.id })}
              className={`p-3.5 rounded-2xl border text-left transition-colors cursor-pointer ${
                voice.voiceName === v.id
                  ? 'bg-[#7C3AED]/22 border-[#C4B5FD]/45 text-white'
                  : 'bg-white/[0.03] border-white/[0.08] text-[#CFCBE6] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{v.label}</span>
                <span className="text-[11px] text-[#C4B5FD]">{v.tone}</span>
              </div>
              <p className="text-xs text-[#938EAE] mt-1">{v.description}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Speaking Style */}
      <section className="isha-glass rounded-3xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Speaking Style</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {ISHA_STYLES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onUpdateVoice({ speakingStyle: st.id })}
              className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                voice.speakingStyle === st.id
                  ? 'bg-[#F472B6]/15 border-[#F472B6]/45 text-white'
                  : 'bg-white/[0.03] border-white/[0.08] text-[#BDB8D6] hover:border-white/20'
              }`}
            >
              <div className="text-sm font-medium">{st.label}</div>
              <div className="text-[11px] text-[#938EAE] mt-0.5 line-clamp-2">{st.description}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Tuning Sliders */}
      <section className="isha-glass rounded-3xl p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-[#CFCBE6]">Voice speed</span>
            <span className="font-mono tabular-nums text-[#C4B5FD]">{voice.speed.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min={0.7}
            max={1.4}
            step={0.05}
            value={voice.speed}
            onChange={(e) => onUpdateVoice({ speed: Number(e.target.value) })}
            className="w-full accent-[#7C3AED]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-[#CFCBE6]">Voice pitch</span>
            <span className="font-mono tabular-nums text-[#C4B5FD]">
              {voice.pitch > 0 ? `+${voice.pitch}` : voice.pitch} st
            </span>
          </div>
          <input
            type="range"
            min={-4}
            max={4}
            step={0.5}
            value={voice.pitch}
            onChange={(e) => onUpdateVoice({ pitch: Number(e.target.value) })}
            className="w-full accent-[#F472B6]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-[#CFCBE6]">Expressiveness</span>
            <span className="font-mono tabular-nums text-[#C4B5FD]">
              {Math.round(voice.expressiveness * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={voice.expressiveness}
            onChange={(e) => onUpdateVoice({ expressiveness: Number(e.target.value) })}
            className="w-full accent-[#38BDF8]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-[#CFCBE6] flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5" />
              Volume
            </span>
            <span className="font-mono tabular-nums text-[#C4B5FD]">{voice.volume}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={voice.volume}
            onChange={(e) => onUpdateVoice({ volume: Number(e.target.value) })}
            className="w-full accent-[#7C3AED]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-[#CFCBE6]">VAD speech threshold</span>
            <span className="font-mono tabular-nums text-[#C4B5FD]">{voice.vadThreshold.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0.02}
            max={0.18}
            step={0.01}
            value={voice.vadThreshold}
            onChange={(e) => onUpdateVoice({ vadThreshold: Number(e.target.value) })}
            className="w-full accent-[#38BDF8]"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-xs text-[#CFCBE6]">Output device (Bluetooth / Wired / Speaker)</label>
          <select
            value={voice.outputDeviceId}
            onChange={(e) => onUpdateVoice({ outputDeviceId: e.target.value })}
            className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
          >
            <option value="">System default</option>
            {outputs.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
            ))}
          </select>
        </div>
      </section>
    </div>
  );
};
