import React from 'react';
import {
  ISHA_LANGUAGES,
  type IshaAiModel,
  type IshaProfileSettings,
  type IshaResponseLength,
} from '../../types/isha';

interface IshaSettingsScreenProps {
  settings: IshaProfileSettings;
  onUpdateSettings: (patch: Partial<IshaProfileSettings>) => void;
  onUpdateVoice: (patch: Partial<IshaProfileSettings['voice']>) => void;
  onResetDefaults: () => void;
}

export const IshaSettingsScreen: React.FC<IshaSettingsScreenProps> = ({
  settings,
  onUpdateSettings,
  onUpdateVoice,
  onResetDefaults,
}) => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
          Settings
        </h1>
        <p className="text-sm text-[#938EAE] mt-1">
          Aveylo v2.0.0 · Package com.aveylo.assistant · Aveylo Tech Co.
        </p>
      </div>

      {/* Personal Profile */}
      <section className="isha-glass rounded-3xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Personal Profile</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-xs text-[#9D97B8]">Name</label>
            <input
              type="text"
              value={settings.userName}
              onChange={(e) => onUpdateSettings({ userName: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[#9D97B8]">Nickname</label>
            <input
              type="text"
              value={settings.nickname}
              onChange={(e) => onUpdateSettings({ nickname: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[#9D97B8]">City (Weather & Briefing)</label>
            <input
              type="text"
              value={settings.city}
              onChange={(e) => onUpdateSettings({ city: e.target.value })}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-[#9D97B8]">Interests (comma-separated)</label>
          <input
            type="text"
            value={settings.interests.join(', ')}
            onChange={(e) =>
              onUpdateSettings({
                interests: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
          />
        </div>
      </section>

      {/* AI Brain & Language */}
      <section className="isha-glass rounded-3xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">AI Brain & Language</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-xs text-[#9D97B8]">Default model</label>
            <select
              value={settings.aiModel}
              onChange={(e) => onUpdateSettings({ aiModel: e.target.value as IshaAiModel })}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            >
              <option value="gemini-2.5-flash">Gemini 2.5 Flash (Recommended)</option>
              <option value="gemini-2.5-pro">Gemini 2.5 Pro (Reasoning)</option>
              <option value="gemini-2.5-flash-lite">Gemini 2.5 Flash-Lite (Fast)</option>
              <option value="gemini-2.0-flash">Gemini 2.0 Flash (Fallback)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[#9D97B8]">Language</label>
            <select
              value={settings.voice.language}
              onChange={(e) => onUpdateVoice({ language: e.target.value as IshaProfileSettings['voice']['language'] })}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            >
              {ISHA_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>{l.label} ({l.native})</option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-[#9D97B8]">Response length</label>
            <select
              value={settings.responseLength}
              onChange={(e) => onUpdateSettings({ responseLength: e.target.value as IshaResponseLength })}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            >
              <option value="concise">Concise (best for voice)</option>
              <option value="balanced">Balanced</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>
        </div>
        <p className="text-xs text-[#938EAE]">
          API credentials are configured server-side in environment secrets (Settings &gt; Secrets) and never embedded in client code or APK builds.
        </p>
      </section>

      {/* Preferences Toggles */}
      <section className="isha-glass rounded-3xl p-5 divide-y divide-white/[0.06]">
        {[
          {
            title: 'Web search grounding by default',
            desc: 'Allow live Google Search citations in text chat',
            checked: settings.webSearchDefault,
            toggle: () => onUpdateSettings({ webSearchDefault: !settings.webSearchDefault }),
          },
          {
            title: 'Incognito mode',
            desc: 'Do not read or save conversation history or memories',
            checked: settings.incognitoMode,
            toggle: () => onUpdateSettings({ incognitoMode: !settings.incognitoMode }),
          },
          {
            title: 'Encrypt local storage (AES-256-GCM)',
            desc: 'Use a non-extractable device-bound Web Crypto key in IndexedDB',
            checked: settings.encryptLocalStorage,
            toggle: () => onUpdateSettings({ encryptLocalStorage: !settings.encryptLocalStorage }),
          },
          {
            title: 'Reduced motion',
            desc: 'Calm down orb waves and particle animations',
            checked: settings.reducedMotion,
            toggle: () => onUpdateSettings({ reducedMotion: !settings.reducedMotion }),
          },
          {
            title: 'Subtle audio cue tones',
            desc: 'Off by default to avoid repetitive mic activation sounds',
            checked: settings.voice.cueTonesEnabled,
            toggle: () => onUpdateVoice({ cueTonesEnabled: !settings.voice.cueTonesEnabled }),
          },
        ].map((row) => (
          <div key={row.title} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm text-white">{row.title}</div>
              <div className="text-xs text-[#938EAE]">{row.desc}</div>
            </div>
            <button
              type="button"
              onClick={row.toggle}
              className={`min-h-[36px] px-4 rounded-lg text-xs font-medium cursor-pointer shrink-0 ${
                row.checked
                  ? 'bg-[#7C3AED] text-white'
                  : 'bg-white/[0.08] text-[#9D97B8]'
              }`}
            >
              {row.checked ? 'On' : 'Off'}
            </button>
          </div>
        ))}
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onResetDefaults}
          className="min-h-[42px] px-4 rounded-xl isha-glass-subtle text-xs text-rose-200 hover:bg-rose-500/15 cursor-pointer"
        >
          Reset settings to defaults
        </button>
      </div>
    </div>
  );
};
