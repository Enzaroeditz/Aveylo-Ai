import React, { useState } from 'react';
import { Download, Search, Sparkles, Trash2 } from 'lucide-react';
import type { IshaConversationSession } from '../../types/isha';

interface IshaHistoryScreenProps {
  sessions: IshaConversationSession[];
  onLoadSession: (session: IshaConversationSession) => void;
  onSummarizeSession: (sessionId: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => void;
  onClearAll: () => void;
}

export const IshaHistoryScreen: React.FC<IshaHistoryScreenProps> = ({
  sessions,
  onLoadSession,
  onSummarizeSession,
  onDeleteSession,
  onClearAll,
}) => {
  const [query, setQuery] = useState('');
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = sessions.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      (s.summary || '').toLowerCase().includes(q) ||
      s.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  });

  const exportMarkdown = (session: IshaConversationSession) => {
    const lines = [
      `# ${session.title}`,
      `Date: ${new Date(session.createdAt).toLocaleString()}`,
      session.summary ? `\n## Summary\n${session.summary}\n` : '',
      '## Messages',
      ...session.messages.map((m) => `**${m.role === 'user' ? 'Surya' : 'Aveylo'}:** ${m.text}`),
    ];
    const blob = new Blob([lines.join('\n\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `isha-chat-${session.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            Conversation History
          </h1>
          <p className="text-sm text-[#938EAE] mt-1">
            {sessions.length} saved session{sessions.length === 1 ? '' : 's'} · Incognito chats are never stored
          </p>
        </div>

        {sessions.length > 0 && (
          confirmClear ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs font-medium text-rose-200 cursor-pointer"
              >
                Confirm clear all
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[40px] px-3 rounded-xl isha-glass-subtle text-xs text-[#CFCBE6] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[40px] px-3.5 rounded-xl isha-glass-subtle text-xs text-[#A9A3C4] hover:text-rose-200 cursor-pointer self-start"
            >
              Clear history
            </button>
          )
        )}
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#7C7699] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations or summaries..."
          className="w-full min-h-[46px] pl-11 pr-4 rounded-2xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white placeholder:text-[#7C7699] focus:outline-none focus:border-[#C4B5FD]/45"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="isha-glass rounded-3xl p-8 text-center text-sm text-[#938EAE]">
          {sessions.length === 0
            ? 'Your saved conversations will appear here after you chat or speak with Aveylo.'
            : 'No conversations matched your search.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((s) => (
            <article key={s.id} className="isha-glass rounded-2xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onLoadSession(s)}
                  className="text-left group cursor-pointer flex-1 min-w-0"
                >
                  <h2 className="text-base font-semibold text-white group-hover:text-[#C4B5FD] transition-colors truncate">
                    {s.title}
                  </h2>
                  <p className="text-xs text-[#8F89AA] mt-0.5 font-mono tabular-nums">
                    {new Date(s.updatedAt).toLocaleString()} · {s.messages.length} messages
                  </p>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={summarizingId === s.id}
                    onClick={async () => {
                      setSummarizingId(s.id);
                      try {
                        await onSummarizeSession(s.id);
                      } finally {
                        setSummarizingId(null);
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl isha-glass-subtle text-xs text-[#C4B5FD] hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{summarizingId === s.id ? 'Summarizing' : 'Summarize'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportMarkdown(s)}
                    aria-label="Export conversation"
                    className="min-h-[38px] min-w-[38px] rounded-xl isha-glass-subtle text-[#A9A3C4] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSession(s.id)}
                    aria-label="Delete conversation"
                    className="min-h-[38px] min-w-[38px] rounded-xl isha-glass-subtle text-[#A9A3C4] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {s.summary && (
                <div className="text-sm text-[#CFCBE6] leading-relaxed pt-2 border-t border-white/[0.06]">
                  <p>{s.summary}</p>
                  {s.keyPoints && s.keyPoints.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-[#9D97B8] list-disc list-inside">
                      {s.keyPoints.map((kp, idx) => (
                        <li key={idx}>{kp}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
