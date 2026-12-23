import React from 'react';
import { Phone, PhoneOff } from 'lucide-react';

interface IncomingCallBannerProps {
  callerName: string;
  onAccept: () => void;
  onReject: () => void;
}

export const IncomingCallBanner: React.FC<IncomingCallBannerProps> = ({
  callerName,
  onAccept,
  onReject,
}) => {
  return (
    <div
      className="moshi-glass fixed top-14 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,420px)] rounded-2xl border-[rgba(var(--moshi-accent-rgb),0.5)] p-4 shadow-[0_18px_52px_rgba(0,0,0,0.78),0_0_28px_rgba(var(--moshi-accent-rgb),0.2)]"
      role="alertdialog"
      aria-label="Incoming call announcement"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-mono tracking-[0.22em] text-[var(--moshi-accent)] uppercase">
            INCOMING CALL
          </p>
          <p className="text-base font-semibold text-[var(--moshi-text)] truncate mt-0.5">
            {callerName}
          </p>
          <p className="text-[11px] text-[var(--moshi-muted)] mt-1">
            Say &ldquo;uthao&rdquo; / &ldquo;accept&rdquo; or &ldquo;reject&rdquo; / &ldquo;nahi&rdquo;
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onReject}
            className="w-11 h-11 rounded-full bg-[#DC2626]/90 border border-white/40 text-white shadow-[0_8px_20px_rgba(220,38,38,0.35)] hover:brightness-110 flex items-center justify-center transition-all cursor-pointer"
            aria-label="Reject call"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="moshi-primary-cta w-11 h-11 rounded-full hover:brightness-110 flex items-center justify-center transition-all cursor-pointer"
            aria-label="Accept call"
          >
            <Phone className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
