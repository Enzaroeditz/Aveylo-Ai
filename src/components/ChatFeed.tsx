import React, { useEffect, useRef } from 'react';
import { Check, ExternalLink, ShieldAlert, X } from 'lucide-react';
import type { ChatMessage, ToolExecutionMode } from '../types/moshi';

interface ChatFeedProps {
  messages: ChatMessage[];
  fillHeight?: boolean;
  onConfirmTool?: (confirmationId: string, approved: boolean) => void;
  resolvingConfirmationId?: string | null;
}

const MODE_LABEL: Record<ToolExecutionMode, string> = {
  direct: 'DIRECT',
  web_link: 'LINK',
  simulated: 'SIM',
  unavailable: 'UNAVAILABLE',
};

export const ChatFeed: React.FC<ChatFeedProps> = ({
  messages,
  fillHeight = false,
  onConfirmTool,
  resolvingConfirmationId = null,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div
        className={`${
          fillHeight ? 'flex-1 min-h-[200px]' : 'h-[190px]'
        } w-full flex flex-col items-center justify-center gap-2 text-center px-6`}
      >
        <span className="text-[10px] tracking-[0.24em] text-[var(--moshi-accent)] uppercase">
          CHANNEL STANDBY
        </span>
        <p className="text-xs text-[var(--moshi-muted)] max-w-xs leading-relaxed">
          Tap the voice trigger to speak to Aveylo, or enter a command below.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`moshi-scroll ${
        fillHeight ? 'flex-1 min-h-0' : 'h-[190px]'
      } w-full overflow-y-auto px-1 py-2 space-y-3`}
      role="log"
      aria-live="polite"
    >
      {messages.map((msg) =>
        msg.isUser ? (
          <div key={msg.id} className="flex justify-end px-1">
            <div className="max-w-[85%] sm:max-w-[440px] moshi-glass-accent rounded-2xl rounded-tr-sm text-[var(--moshi-text)] text-[13px] leading-relaxed px-4 py-2.5">
              <p className="text-[10px] tracking-[0.2em] text-[var(--moshi-accent)] mb-1 uppercase">
                YOU
              </p>
              <p className="m-0 whitespace-pre-wrap break-words">{msg.text}</p>
            </div>
          </div>
        ) : (
          <div key={msg.id} className="flex items-start justify-start px-1">
            <div className="max-w-[90%] sm:max-w-[480px] moshi-glass-subtle rounded-2xl rounded-tl-sm text-[var(--moshi-text)] text-[13px] leading-relaxed px-4 py-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3 text-[10px] tracking-[0.14em] text-[var(--moshi-muted)] border-b border-[var(--moshi-divider)] pb-1.5">
                <span className="truncate text-[var(--moshi-accent)] uppercase">
                  {msg.toolSummary ? msg.toolSummary.toolName : 'Aveylo'}
                </span>
                <span className="shrink-0 tabular-nums">
                  {msg.toolSummary
                    ? MODE_LABEL[msg.toolSummary.executionMode]
                    : new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                </span>
              </div>

              <p className="m-0 whitespace-pre-wrap break-words text-[var(--moshi-text-soft)]">
                {msg.text}
              </p>

              {msg.pendingConfirmation && (
                <div className="rounded-xl bg-[rgba(var(--moshi-accent-rgb),0.1)] border border-[rgba(var(--moshi-accent-rgb),0.45)] p-3 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-[var(--moshi-accent)] shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--moshi-accent)]">
                        {msg.pendingConfirmation.title}
                      </p>
                      <p className="text-xs text-[var(--moshi-text-soft)] mt-1 leading-snug">
                        {msg.pendingConfirmation.summary}
                      </p>
                    </div>
                  </div>

                  {(!msg.pendingConfirmation.status ||
                    msg.pendingConfirmation.status === 'pending') &&
                  onConfirmTool ? (
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={
                          resolvingConfirmationId ===
                          msg.pendingConfirmation.confirmationId
                        }
                        onClick={() =>
                          onConfirmTool(
                            msg.pendingConfirmation!.confirmationId,
                            true
                          )
                        }
                        className="moshi-primary-cta min-h-[38px] px-3.5 rounded-xl text-[11px] uppercase tracking-[0.12em] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Confirm</span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          resolvingConfirmationId ===
                          msg.pendingConfirmation.confirmationId
                        }
                        onClick={() =>
                          onConfirmTool(
                            msg.pendingConfirmation!.confirmationId,
                            false
                          )
                        }
                        className="min-h-[38px] px-3.5 rounded-xl bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[11px] uppercase tracking-[0.12em] text-[var(--moshi-muted)] hover:text-[var(--moshi-text)] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-[10px] tracking-[0.16em] uppercase text-[var(--moshi-muted)]">
                      {msg.pendingConfirmation.status === 'confirmed'
                        ? 'ACTION CONFIRMED'
                        : 'ACTION CANCELLED'}
                    </p>
                  )}
                </div>
              )}

              {msg.actionUrl && (
                <a
                  href={msg.actionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] tracking-[0.12em] uppercase text-[var(--moshi-accent)] hover:text-[var(--moshi-text)] underline underline-offset-4 transition-colors"
                >
                  <span>{msg.actionLabel || 'Open link'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )
      )}
      <div ref={bottomRef} />
    </div>
  );
};
