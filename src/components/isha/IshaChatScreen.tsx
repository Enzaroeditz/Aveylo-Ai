import React, { useRef, useState } from 'react';
import {
  Copy,
  Check,
  ExternalLink,
  EyeOff,
  FileText,
  Globe,
  Image as ImageIcon,
  Paperclip,
  Send,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { IshaAttachment, IshaChatMessage } from '../../types/isha';

interface IshaChatScreenProps {
  messages: IshaChatMessage[];
  isStreaming: boolean;
  incognito: boolean;
  webSearchEnabled: boolean;
  userName: string;
  onToggleIncognito: () => void;
  onToggleWebSearch: () => void;
  onSendMessage: (text: string, attachments: IshaAttachment[]) => void;
  onClearChat: () => void;
  onSpeakText: (text: string) => void;
}

function renderMessageContent(text: string, onCopy: (code: string, id: string) => void, copiedId: string | null) {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const inner = part.slice(3, -3);
      const nlIdx = inner.indexOf('\n');
      const lang = nlIdx > -1 ? inner.slice(0, nlIdx).trim() : '';
      const code = nlIdx > -1 ? inner.slice(nlIdx + 1) : inner;
      const cid = `code-${idx}`;
      return (
        <div key={cid} className="my-2.5 rounded-xl bg-black/55 border border-white/[0.08] overflow-hidden">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.06] text-[11px] font-mono text-[#9D97B8]">
            <span>{lang || 'code'}</span>
            <button
              type="button"
              onClick={() => onCopy(code, cid)}
              className="flex items-center gap-1 hover:text-white cursor-pointer"
            >
              {copiedId === cid ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === cid ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-3 overflow-x-auto text-xs font-mono text-[#E4E1F7] leading-relaxed">
            <code>{code}</code>
          </pre>
        </div>
      );
    }
    return (
      <span key={idx} className="whitespace-pre-wrap break-words">
        {part}
      </span>
    );
  });
}

export const IshaChatScreen: React.FC<IshaChatScreenProps> = ({
  messages,
  isStreaming,
  incognito,
  webSearchEnabled,
  userName,
  onToggleIncognito,
  onToggleWebSearch,
  onSendMessage,
  onClearChat,
  onSpeakText,
}) => {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<IshaAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const handleCopy = (code: string, id: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachError(null);
    const next: IshaAttachment[] = [];

    for (const file of Array.from(files).slice(0, 3)) {
      if (file.size > 4 * 1024 * 1024) {
        setAttachError(`${file.name} exceeds 4 MB limit.`);
        continue;
      }
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (file.type.startsWith('image/')) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.onerror = () => reject(new Error('read error'));
          r.readAsDataURL(file);
        });
        next.push({
          id,
          name: file.name,
          mimeType: file.type,
          size: file.size,
          kind: 'image',
          data: dataUrl.split(',')[1] || '',
          previewUrl: dataUrl,
        });
      } else if (file.type === 'application/pdf') {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.onerror = () => reject(new Error('read error'));
          r.readAsDataURL(file);
        });
        next.push({
          id,
          name: file.name,
          mimeType: 'application/pdf',
          size: file.size,
          kind: 'pdf',
          data: dataUrl.split(',')[1] || '',
        });
      } else {
        const textContent = await file.text();
        next.push({
          id,
          name: file.name,
          mimeType: file.type || 'text/plain',
          size: file.size,
          kind: 'text',
          textContent: textContent.slice(0, 24000),
        });
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 3));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && attachments.length === 0) || isStreaming) return;
    onSendMessage(input.trim(), attachments);
    setInput('');
    setAttachments([]);
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-4rem)] gap-4">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-white">Text Chat</h1>
          <p className="text-xs text-[#938EAE] mt-0.5">
            Streaming AI Brain · Images, PDFs, docs, coding, math & live web search
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={onToggleWebSearch}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition-colors ${
              webSearchEnabled
                ? 'bg-[#38BDF8]/15 border-[#38BDF8]/40 text-[#38BDF8]'
                : 'isha-glass-subtle text-[#A9A3C4] border-white/[0.08]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Search</span>
          </button>

          <button
            type="button"
            onClick={onToggleIncognito}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition-colors ${
              incognito
                ? 'bg-[#F472B6]/15 border-[#F472B6]/40 text-[#F472B6]'
                : 'isha-glass-subtle text-[#A9A3C4] border-white/[0.08]'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Incognito</span>
          </button>

          <button
            type="button"
            onClick={onClearChat}
            className="min-h-[40px] px-3 rounded-xl isha-glass-subtle text-xs text-[#A9A3C4] hover:text-rose-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto isha-scrollbar isha-glass rounded-3xl p-4 sm:p-5 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-3">
            <h2 className="font-display text-xl text-white">Kya baat karein, {userName}?</h2>
            <p className="text-sm text-[#938EAE] max-w-md">
              Ask in Hinglish, Hindi, English, or Bengali. Attach an image, PDF, or code file for analysis, or turn on Web Search for live facts.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {[
                'Explain React Server Components simply',
                'Solve: integral of x^2 * e^x dx',
                'Ajker weather ar tech news dao',
              ].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSendMessage(s, [])}
                  className="min-h-[40px] px-3.5 rounded-xl isha-glass-subtle text-xs text-[#CFCBE6] hover:text-white cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#7C3AED]/28 border border-[#C4B5FD]/25 text-white'
                    : m.errorCode
                      ? 'bg-rose-500/12 border border-rose-400/30 text-rose-100'
                      : 'bg-white/[0.045] border border-white/[0.08] text-[#EFEDF9]'
                }`}
              >
                {m.attachments && m.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-2">
                    {m.attachments.map((a, i) => (
                      <div key={i} className="flex items-center gap-1.5 text-xs text-[#C4B5FD]">
                        {a.kind === 'image' ? <ImageIcon className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                        <span className="truncate max-w-[160px]">{a.name}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div>{renderMessageContent(m.text, handleCopy, copiedId)}</div>

                {m.errorHint && (
                  <p className="text-xs text-amber-200/90 mt-2">{m.errorHint}</p>
                )}

                {m.sources && m.sources.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-white/[0.08] flex flex-wrap gap-2">
                    {m.sources.map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#38BDF8] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span className="truncate max-w-[180px]">{src.title}</span>
                      </a>
                    ))}
                  </div>
                )}

                <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-[#8F89AA]">
                  <span className="font-mono tabular-nums">
                    {m.viaVoice ? 'Voice · ' : ''}
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {m.firstTokenMs ? ` · ${m.firstTokenMs}ms` : ''}
                  </span>
                  {m.role === 'assistant' && !m.errorCode && m.text && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(m.text)}
                      aria-label="Read reply aloud"
                      className="text-[#A9A3C4] hover:text-white cursor-pointer inline-flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Listen</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Attachment chips */}
      {(attachments.length > 0 || attachError) && (
        <div className="flex flex-wrap items-center gap-2 px-1">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#7C3AED]/18 border border-[#C4B5FD]/25 text-xs text-white"
            >
              {att.kind === 'image' ? <ImageIcon className="w-3.5 h-3.5 text-[#F472B6]" /> : <FileText className="w-3.5 h-3.5 text-[#38BDF8]" />}
              <span className="truncate max-w-[160px]">{att.name}</span>
              <button
                type="button"
                onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                className="text-[#C4B5FD] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {attachError && <span className="text-xs text-rose-300">{attachError}</span>}
        </div>
      )}

      {/* Composer */}
      <form onSubmit={handleSubmit} className="flex items-end gap-2">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,application/pdf,.txt,.md,.json,.csv,.js,.ts,.tsx,.py,.kt,.java,.xml"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="Attach image or document"
          className="min-h-[48px] min-w-[48px] rounded-2xl isha-glass text-[#CFCBE6] hover:text-white flex items-center justify-center cursor-pointer"
        >
          <Paperclip className="w-5 h-5" />
        </button>

        <textarea
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          placeholder="Message Aveylo in Hinglish, Hindi, English, or Bengali..."
          className="flex-1 min-h-[48px] max-h-32 px-4 py-3 rounded-2xl bg-[#0D0C17] border border-white/[0.12] text-sm text-white placeholder:text-[#7C7699] focus:outline-none focus:border-[#C4B5FD]/45 resize-none"
        />

        <button
          type="submit"
          disabled={isStreaming || (!input.trim() && attachments.length === 0)}
          className="min-h-[48px] px-5 rounded-2xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-sm font-semibold disabled:opacity-40 flex items-center gap-2 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">{isStreaming ? '...' : 'Send'}</span>
        </button>
      </form>
    </div>
  );
};
