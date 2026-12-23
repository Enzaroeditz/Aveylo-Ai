import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Database,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  loadCreatorProfile,
  saveCreatorProfile,
  type CreatorPrivateProfile,
} from '../config/identity';
import { MOSHI_GLASS_PANEL } from '../theme/moshiTheme';
import type {
  ChatMessage,
  MemoryCategory,
  MemoryEntry,
  MoshiSettings,
} from '../types/moshi';

interface MemoryViewProps {
  messages: ChatMessage[];
  settings: MoshiSettings;
  memories: MemoryEntry[];
  migratedFromLegacy: boolean;
  onClearSession: () => void;
  onOpenSettings: () => void;
  onAddMemory: (input: {
    key: string;
    value: string;
    category: MemoryCategory;
  }) => void;
  onUpdateMemory: (
    id: string,
    patch: { key?: string; value?: string; category?: MemoryCategory }
  ) => void;
  onDeleteMemory: (id: string) => void;
  onClearAllMemories: () => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'PREFERENCE',
  fact: 'FACT',
  contact_note: 'CONTACT',
  routine: 'ROUTINE',
};

export const MemoryView: React.FC<MemoryViewProps> = ({
  messages,
  settings,
  memories,
  migratedFromLegacy,
  onClearSession,
  onOpenSettings,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearAllMemories,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editKey, setEditKey] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return memories;
    const tokens = q.split(/\s+/).filter(Boolean);
    return memories.filter((m) => {
      const hay = `${m.key} ${m.value} ${m.category}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
  }, [memories, searchQuery]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const k = newKey.trim();
    const v = newValue.trim();
    if (!k || !v) return;
    onAddMemory({ key: k, value: v, category: newCategory });
    setNewKey('');
    setNewValue('');
  };

  const beginEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setEditKey(entry.key);
    setEditValue(entry.value);
    setEditCategory(entry.category);
  };

  const saveEdit = (id: string) => {
    const k = editKey.trim();
    const v = editValue.trim();
    if (!k || !v) return;
    onUpdateMemory(id, { key: k, value: v, category: editCategory });
    setEditingId(null);
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-28 md:py-7 space-y-5">
      <header className="moshi-glass-chrome rounded-2xl p-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[10px] tracking-[0.22em] text-[var(--moshi-accent)] uppercase">
            NEURAL MEMORY BANK
          </p>
          <h1
            className="text-xl tracking-[0.06em] text-[var(--moshi-text)] mt-1"
            style={{ fontFamily: 'var(--font-brand)' }}
          >
            Memory
          </h1>
          <p className="text-xs text-[var(--moshi-muted)] mt-0.5">
            Active session RAM buffer vs. persistent local memory store
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearSession}
            className="min-h-[38px] px-3.5 rounded-xl moshi-glass-subtle text-[11px] tracking-[0.14em] uppercase text-[var(--moshi-text-soft)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] hover:text-[var(--moshi-text)] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Purge Buffer</span>
          </button>
        )}
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Session Buffer */}
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
          <div className="flex items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-3">
            <div className="flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
              <h2 className="text-xs tracking-[0.18em] uppercase text-[var(--moshi-text)]">
                Session Context
              </h2>
            </div>
            <span className="text-[11px] tabular-nums text-[var(--moshi-accent)]">
              {messages.length} TURNS
            </span>
          </div>

          <p className="text-xs text-[var(--moshi-muted)] leading-relaxed">
            Temporary conversation turns held in active RAM (up to 12 bounded
            turns sent to Gemini). Reloading clears this buffer.
          </p>

          {messages.length === 0 ? (
            <div className="moshi-glass-subtle rounded-xl p-5 text-center text-xs text-[var(--moshi-muted)]">
              No active session turns yet. Start speaking to Aveylo to populate
              context.
            </div>
          ) : (
            <div className="moshi-scroll max-h-64 overflow-y-auto divide-y divide-[var(--moshi-divider)] moshi-glass-subtle rounded-xl">
              {messages.slice(-12).map((msg) => (
                <div key={msg.id} className="px-4 py-2.5 text-xs">
                  <div className="flex items-center justify-between text-[10px] font-mono tracking-[0.14em] mb-1">
                    <span
                      className={
                        msg.isUser
                          ? 'text-[var(--moshi-accent)] font-semibold uppercase'
                          : 'text-[var(--moshi-text-soft)] uppercase'
                      }
                    >
                      {msg.isUser ? settings.userName : 'Aveylo'}
                    </span>
                    <span className="tabular-nums text-[var(--moshi-subtle)]">
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                    </span>
                  </div>
                  <p className="text-[var(--moshi-text-soft)] leading-relaxed break-words">
                    {msg.text}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Local Profile Summary */}
          <div className="moshi-glass-subtle rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] font-mono tracking-[0.16em] uppercase text-[var(--moshi-text-soft)]">
                <Users className="w-3.5 h-3.5 text-[var(--moshi-accent)]" />
                <span>Saved Profile</span>
              </div>
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-[11px] font-mono uppercase tracking-[0.12em] text-[var(--moshi-accent)] hover:text-[var(--moshi-text)] underline underline-offset-4 cursor-pointer"
              >
                Config
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[10px] font-mono uppercase text-[var(--moshi-subtle)]">
                  Operator
                </p>
                <p className="text-[var(--moshi-text)] font-medium mt-0.5 truncate">
                  {settings.userName}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase text-[var(--moshi-subtle)]">
                  Prime Contacts
                </p>
                <p className="text-[var(--moshi-text)] font-mono tabular-nums mt-0.5">
                  {settings.primeContacts.length} SAVED
                </p>
              </div>
            </div>

            {migratedFromLegacy && (
              <p className="text-[11px] text-[var(--moshi-accent)]">
                Legacy preferences migrated cleanly to Aveylo storage.
              </p>
            )}
          </div>
        </section>

        {/* Persistent Memory Store */}
        <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4`}>
          <div className="flex items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
              <h2 className="text-xs tracking-[0.18em] uppercase text-[var(--moshi-text)]">
                Persistent Memory
              </h2>
            </div>
            <span className="text-[11px] text-[var(--moshi-accent)] tabular-nums">
              {memories.length} SAVED
            </span>
          </div>

          <p className="text-xs text-[var(--moshi-muted)] leading-relaxed">
            Persisted locally across restarts and injected into Aveylo&apos;s
            conversational context.
          </p>

          {/* Search & Clear All */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--moshi-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search memories..."
                className="w-full min-h-[40px] pl-8 pr-3 rounded-xl moshi-glass-input text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
              />
            </div>

            {memories.length > 0 && !confirmClearAll && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="min-h-[40px] px-3 rounded-xl moshi-glass-subtle text-[10px] font-mono tracking-[0.14em] uppercase text-[var(--moshi-muted)] hover:border-[rgba(var(--moshi-accent-rgb),0.55)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0"
              >
                Clear All
              </button>
            )}
          </div>

          {confirmClearAll && (
            <div className="rounded-xl bg-[rgba(var(--moshi-accent-rgb),0.12)] border border-[rgba(var(--moshi-accent-rgb),0.5)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--moshi-text)]">
                Delete all {memories.length} memories?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onClearAllMemories();
                    setConfirmClearAll(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#DC2626]/20 border border-[#DC2626] text-[10px] font-mono uppercase text-[var(--moshi-text)] cursor-pointer"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[10px] font-mono uppercase text-[var(--moshi-muted)] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Add Memory Form */}
          <form
            onSubmit={handleAddSubmit}
            className="moshi-glass-subtle rounded-xl p-3.5 space-y-2.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="Key (e.g. favorite_tea)"
                maxLength={80}
                className="min-h-[38px] px-3 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                aria-label="Memory category"
                className="min-h-[38px] px-3 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)]"
              >
                <option value="preference">Preference</option>
                <option value="fact">Fact</option>
                <option value="contact_note">Contact Note</option>
                <option value="routine">Routine</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Value (e.g. Masala chai without sugar)"
                maxLength={400}
                className="flex-1 min-h-[38px] px-3 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)] placeholder:text-[var(--moshi-subtle)]"
              />
              <button
                type="submit"
                disabled={!newKey.trim() || !newValue.trim()}
                className="moshi-primary-cta min-h-[38px] px-3.5 rounded-lg text-[11px] font-mono uppercase tracking-[0.12em] disabled:opacity-35 inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </form>

          {/* List */}
          {filteredMemories.length === 0 ? (
            <div className="moshi-glass-subtle rounded-xl p-5 text-center text-xs text-[var(--moshi-muted)]">
              {memories.length === 0
                ? 'No persistent memories saved yet. Add one above or ask Aveylo to remember something.'
                : 'No memories match your search query.'}
            </div>
          ) : (
            <div className="moshi-scroll max-h-72 overflow-y-auto divide-y divide-[var(--moshi-divider)] moshi-glass-subtle rounded-xl">
              {filteredMemories.map((entry) => (
                <div key={entry.id} className="px-4 py-2.5 text-xs space-y-2">
                  {editingId === entry.id ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editKey}
                          onChange={(e) => setEditKey(e.target.value)}
                          maxLength={80}
                          className="min-h-[34px] px-2.5 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)]"
                        />
                        <select
                          value={editCategory}
                          onChange={(e) =>
                            setEditCategory(e.target.value as MemoryCategory)
                          }
                          className="min-h-[34px] px-2.5 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)]"
                        >
                          <option value="preference">Preference</option>
                          <option value="fact">Fact</option>
                          <option value="contact_note">Contact Note</option>
                          <option value="routine">Routine</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        maxLength={400}
                        className="w-full min-h-[34px] px-2.5 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEdit(entry.id)}
                          className="moshi-primary-cta px-3 py-1 rounded-lg text-[10px] font-mono uppercase inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1 rounded-lg bg-[var(--moshi-surface-tint)] border border-[var(--moshi-divider)] text-[10px] font-mono uppercase text-[var(--moshi-muted)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[var(--moshi-accent)] truncate">
                            {entry.key}
                          </span>
                          <span className="text-[10px] tracking-[0.14em] text-[var(--moshi-subtle)] shrink-0">
                            {CATEGORY_LABELS[entry.category]}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => beginEdit(entry)}
                            aria-label={`Edit ${entry.key}`}
                            className="p-1.5 rounded-lg text-[var(--moshi-muted)] hover:text-[var(--moshi-accent)] hover:bg-[var(--moshi-surface-tint)] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMemory(entry.id)}
                            aria-label={`Delete ${entry.key}`}
                            className="p-1.5 rounded-lg text-[var(--moshi-muted)] hover:text-[#DC2626] hover:bg-[var(--moshi-surface-tint)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[var(--moshi-text-soft)] leading-relaxed break-words">
                        {entry.value}
                      </p>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Developer & Brand Identity Panel (read-only by default, private edit & contact-visibility toggles) */}
      <CreatorProfileCard />
    </div>
  );
};

const CreatorProfileCard: React.FC = () => {
  const [profile, setProfile] = useState<CreatorPrivateProfile>(() => loadCreatorProfile());
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<CreatorPrivateProfile>(profile);
  const [copied, setCopied] = useState(false);

  const handleSave = () => {
    const cleaned: CreatorPrivateProfile = {
      ...draft,
      realName: draft.realName.trim() || 'Surya Biswas',
      creatorHandle: draft.creatorHandle.trim() || 'Aveylo',
      alternativeName: draft.alternativeName.trim() || 'Zavirox',
      developerBrand: draft.developerBrand.trim() || 'Aveylo Tech Co.',
      developerSignature: draft.developerSignature.trim() || 'Aveylo',
      developerEmail: draft.developerEmail.trim() || 'aveylo.x@gmail.com',
      preferredLanguage: draft.preferredLanguage.trim() || 'Hinglish',
    };
    setProfile(cleaned);
    setDraft(cleaned);
    saveCreatorProfile(cleaned);
    setIsEditing(false);
  };

  const handleToggleEmailVisibility = () => {
    const next = { ...profile, showContactEmail: !profile.showContactEmail };
    setProfile(next);
    setDraft(next);
    saveCreatorProfile(next);
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(profile.developerEmail);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <section className={`${MOSHI_GLASS_PANEL} p-5 space-y-4 overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--moshi-divider)] pb-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[var(--moshi-accent)] shrink-0" />
          <div>
            <h2
              className="text-xs tracking-[0.18em] uppercase text-[var(--moshi-text)]"
              style={{ fontFamily: 'var(--font-hud)' }}
            >
              Creator Personal Data
            </h2>
            <p className="text-[10px] text-[var(--moshi-muted)] mt-0.5">
              {profile.developerBrand} · Local private profile (email not shared in AI chat)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleEmailVisibility}
            className="min-h-[32px] px-2.5 rounded-lg moshi-glass-subtle hover:border-[rgba(var(--moshi-accent-rgb),0.5)] text-[10px] uppercase tracking-[0.12em] text-[var(--moshi-text-soft)] cursor-pointer whitespace-nowrap"
            style={{ fontFamily: 'var(--font-button)' }}
          >
            {profile.showContactEmail ? 'Hide Email' : 'Show Email'}
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(profile);
              setIsEditing((v) => !v);
            }}
            className="min-h-[32px] px-2.5 rounded-lg moshi-glass-accent text-[10px] uppercase tracking-[0.12em] text-[var(--moshi-accent)] cursor-pointer whitespace-nowrap"
            style={{ fontFamily: 'var(--font-button)' }}
          >
            {isEditing ? 'Cancel' : 'Edit'}
          </button>
        </div>
      </div>

      {isEditing ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            { key: 'realName', label: 'Creator Name' },
            { key: 'creatorHandle', label: 'Creator Handle' },
            { key: 'alternativeName', label: 'Alternative Name' },
            { key: 'developerBrand', label: 'Developer Branding' },
            { key: 'developerEmail', label: 'Private Contact Email' },
            { key: 'preferredLanguage', label: 'Preferred Language' },
          ].map((field) => (
            <label key={field.key} className="space-y-1">
              <span
                className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)] block"
                style={{ fontFamily: 'var(--font-hud)' }}
              >
                {field.label}
              </span>
              <input
                type={field.key === 'developerEmail' ? 'email' : 'text'}
                value={String(draft[field.key as keyof CreatorPrivateProfile])}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                }
                className="w-full min-h-[38px] px-3 rounded-lg moshi-glass-input text-xs text-[var(--moshi-text)]"
              />
            </label>
          ))}
          <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleSave}
              className="moshi-primary-cta min-h-[38px] px-5 rounded-xl text-[11px] uppercase tracking-[0.16em] inline-flex items-center gap-1.5 cursor-pointer"
              style={{ fontFamily: 'var(--font-button)' }}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save Profile</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="moshi-glass-subtle rounded-xl px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)]" style={{ fontFamily: 'var(--font-hud)' }}>
              Creator Name
            </p>
            <p className="text-[var(--moshi-text)] mt-0.5">{profile.realName}</p>
          </div>
          <div className="moshi-glass-subtle rounded-xl px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)]" style={{ fontFamily: 'var(--font-hud)' }}>
              Creator Handle / Alias
            </p>
            <p className="text-[var(--moshi-text)] mt-0.5">
              {profile.creatorHandle}{' '}
              <span className="text-[var(--moshi-muted)]">
                · {profile.alternativeName}
              </span>
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-xl px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)]" style={{ fontFamily: 'var(--font-hud)' }}>
              Developer Brand
            </p>
            <p
              className="text-[var(--moshi-text)] mt-0.5 tracking-wide"
              style={{ fontFamily: 'var(--font-brand)' }}
            >
              {profile.developerBrand}
            </p>
          </div>
          <div className="moshi-glass-subtle rounded-xl px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)]" style={{ fontFamily: 'var(--font-hud)' }}>
              Contact Email (Private)
            </p>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              <p className="text-[var(--moshi-text-soft)] truncate" style={{ fontFamily: 'var(--font-hud)' }}>
                {profile.showContactEmail ? profile.developerEmail : 'Hidden (private)'}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyEmail()}
                className="text-[10px] uppercase tracking-[0.12em] text-[var(--moshi-accent)] hover:text-[var(--moshi-text)] cursor-pointer shrink-0"
                style={{ fontFamily: 'var(--font-button)' }}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div className="moshi-glass-subtle rounded-xl px-3.5 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)]" style={{ fontFamily: 'var(--font-hud)' }}>
              Preferred Language
            </p>
            <p className="text-[var(--moshi-text)] mt-0.5">{profile.preferredLanguage}</p>
          </div>
          <div className="moshi-glass-accent rounded-xl px-3.5 py-2.5 flex flex-col justify-center">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[var(--moshi-subtle)]" style={{ fontFamily: 'var(--font-hud)' }}>
              Developer Signature
            </p>
            <p
              className="text-3xl leading-tight text-[var(--moshi-accent)] mt-0.5 select-all aveylo-signature-glow"
              style={{ fontFamily: 'var(--font-signature)' }}
            >
              {profile.developerSignature}
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
