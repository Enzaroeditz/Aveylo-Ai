import React, { useEffect, useState } from 'react';
import { Bell, Camera, Lock, Mic, ShieldCheck, Trash2 } from 'lucide-react';
import { checkPermissionState } from '../../ai/ishaDeviceActions';

interface IshaPrivacyScreenProps {
  encryptionLabel: string;
  incognito: boolean;
  onToggleIncognito: () => void;
  onWipeAllData: () => void;
}

export const IshaPrivacyScreen: React.FC<IshaPrivacyScreenProps> = ({
  encryptionLabel,
  incognito,
  onToggleIncognito,
  onWipeAllData,
}) => {
  const [micPerm, setMicPerm] = useState('unknown');
  const [camPerm, setCamPerm] = useState('unknown');
  const [notifPerm, setNotifPerm] = useState('unknown');
  const [confirmWipe, setConfirmWipe] = useState(false);

  const refresh = async () => {
    setMicPerm(await checkPermissionState('microphone'));
    setCamPerm(await checkPermissionState('camera'));
    setNotifPerm(await checkPermissionState('notifications'));
  };

  useEffect(() => {
    refresh();
  }, []);

  const requestNotif = async () => {
    if (typeof Notification === 'undefined') return;
    await Notification.requestPermission();
    refresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
          Privacy & Permissions
        </h1>
        <p className="text-sm text-[#938EAE] mt-1">
          Transparent permissions, encrypted storage & zero hidden recording
        </p>
      </div>

      <section className="isha-glass rounded-3xl p-5 divide-y divide-white/[0.06]">
        {[
          { icon: Mic, label: 'Microphone access', value: micPerm, hint: 'Only active when you tap Talk or enable Wake Word' },
          { icon: Camera, label: 'Camera access', value: camPerm, hint: 'Only active when you explicitly tap Camera / Vision' },
          { icon: Bell, label: 'Notifications', value: notifPerm, hint: 'Used for countdown timers & reminders', action: notifPerm !== 'granted' ? requestNotif : undefined },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="py-4 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Icon className="w-5 h-5 text-[#C4B5FD] mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-white">{item.label}</div>
                  <div className="text-xs text-[#938EAE]">{item.hint}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-mono text-[#CFCBE6] capitalize">{item.value}</span>
                {item.action && (
                  <button
                    type="button"
                    onClick={item.action}
                    className="min-h-[34px] px-3 rounded-lg bg-[#7C3AED]/25 text-xs text-white cursor-pointer"
                  >
                    Allow
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className="isha-glass rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Lock className="w-4 h-4 text-[#38BDF8]" />
          <span>Storage Encryption & Incognito</span>
        </div>
        <p className="text-sm text-[#CFCBE6]">{encryptionLabel}</p>
        <div className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.06]">
          <div>
            <div className="text-sm text-white">Incognito conversation mode</div>
            <div className="text-xs text-[#938EAE]">Pause reading and saving personal memories and chat history</div>
          </div>
          <button
            type="button"
            onClick={onToggleIncognito}
            className={`min-h-[36px] px-4 rounded-lg text-xs font-medium cursor-pointer ${
              incognito ? 'bg-[#F472B6]/25 text-[#FBCFE8] border border-[#F472B6]/40' : 'bg-white/[0.08] text-[#9D97B8]'
            }`}
          >
            {incognito ? 'Active' : 'Off'}
          </button>
        </div>
      </section>

      <section className="isha-glass rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldCheck className="w-4 h-4 text-[#C4B5FD]" />
          <span>Sensitive Actions & Safety</span>
        </div>
        <p className="text-xs text-[#9D97B8] leading-relaxed">
          Aveylo requires explicit confirmation before preparing calls, sending SMS/messages, or wiping memories. Audio is never recorded silently in the background. On Android, background wake listening displays a persistent foreground notification with a manual mute action.
        </p>
      </section>

      <div className="isha-glass rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-rose-400/20">
        <div>
          <div className="text-sm font-semibold text-white">Erase all local Aveylo data</div>
          <div className="text-xs text-[#938EAE]">Deletes saved history, memories, tasks, routines, and timers from this browser.</div>
        </div>
        {confirmWipe ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onWipeAllData();
                setConfirmWipe(false);
              }}
              className="min-h-[40px] px-4 rounded-xl bg-rose-500/25 border border-rose-400/40 text-xs font-semibold text-rose-100 cursor-pointer"
            >
              Confirm wipe
            </button>
            <button
              type="button"
              onClick={() => setConfirmWipe(false)}
              className="min-h-[40px] px-3 rounded-xl isha-glass-subtle text-xs text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmWipe(true)}
            className="min-h-[40px] px-4 rounded-xl bg-rose-500/12 border border-rose-400/30 text-xs text-rose-200 flex items-center gap-1.5 cursor-pointer self-start"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Wipe data</span>
          </button>
        )}
      </div>
    </div>
  );
};
