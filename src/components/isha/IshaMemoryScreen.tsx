import React, { useState } from 'react';
import { Lock, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { IshaMemoryCategory, IshaMemoryItem, IshaMemoryTier } from '../../types/isha';

interface IshaMemoryScreenProps {
  memories: IshaMemoryItem[];
  encryptionLabel: string;
  incognito: boolean;
  onAddMemory: (item: { key: string; value: string; category: IshaMemoryCategory; tier: IshaMemoryTier }) => void;
  onUpdateMemory: (id: string, patch: { key: string; value: string; category: IshaMemoryCategory; tier: IshaMemoryTier }) => void;
  onDeleteMemory: (id: string) => void;
  onClearAll: () => void;
}

const CATEGORIES: IshaMemoryCategory[] = [
  'profile',
  'preference',
  'project',
  'routine',
  'study',
  'date',
  'summary',
  'fact',
];

export const IshaMemoryScreen: React.FC<IshaMemoryScreenProps> = ({
  memories,
  encryptionLabel,
  incognito,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearAll,
}) => {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | IshaMemoryTier>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [catInput, setCatInput] = useState<IshaMemoryCategory>('fact');
  const [tierInput, setTierInput] = useState<IshaMemoryTier>('long_term');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = memories.filter((m) => {
    if (tierFilter !== 'all' && m.tier !== tierFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      m.key.toLowerCase().includes(q) ||
      m.value.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q)
    );
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim() || !valueInput.trim()) return;
    if (editingId) {
      onUpdateMemory(editingId, {
        key: keyInput.trim(),
        value: valueInput.trim(),
        category: catInput,
        tier: tierInput,
      });
      setEditingId(null);
    } else {
      onAddMemory({
        key: keyInput.trim(),
        value: valueInput.trim(),
        category: catInput,
        tier: tierInput,
      });
    }
    setKeyInput('');
    setValueInput('');
  };

  const startEdit = (m: IshaMemoryItem) => {
    setEditingId(m.id);
    setKeyInput(m.key);
    setValueInput(m.value);
    setCatInput(m.category);
    setTierInput(m.tier);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            Personal Memory
          </h1>
          <p className="text-sm text-[#938EAE] mt-1 flex items-center gap-1.5 flex-wrap">
            <Lock className="w-3.5 h-3.5 text-[#C4B5FD]" />
            <span>{encryptionLabel}</span>
            <span>·</span>
            <span>{memories.length} items</span>
          </p>
        </div>

        {memories.length > 0 && (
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
                Delete all memories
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
              Clear all
            </button>
          )
        )}
      </div>

      {incognito && (
        <div className="rounded-2xl bg-[#F472B6]/10 border border-[#F472B6]/30 px-4 py-3 text-sm text-[#FBCFE8]">
          Incognito mode is currently active — Aveylo is not reading or saving memories during this conversation.
        </div>
      )}

      {/* Add / Edit Memory Form */}
      <form onSubmit={handleSubmit} className="isha-glass rounded-3xl p-5 space-y-4">
        <div className="text-sm font-semibold text-white">
          {editingId ? 'Edit memory' : 'Add approved memory'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Label (e.g., exam_date, favorite_music)"
            className="min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white placeholder:text-[#7C7699]"
          />
          <input
            type="text"
            value={valueInput}
            onChange={(e) => setValueInput(e.target.value)}
            placeholder="Value to remember..."
            className="min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white placeholder:text-[#7C7699]"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={catInput}
              onChange={(e) => setCatInput(e.target.value as IshaMemoryCategory)}
              className="min-h-[42px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-xs text-white"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              value={tierInput}
              onChange={(e) => setTierInput(e.target.value as IshaMemoryTier)}
              className="min-h-[42px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-xs text-white"
            >
              <option value="long_term">Long-term</option>
              <option value="short_term">Short-term</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setKeyInput('');
                  setValueInput('');
                }}
                className="min-h-[42px] px-3.5 rounded-xl isha-glass-subtle text-xs text-[#CFCBE6] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{editingId ? 'Save Changes' : 'Save Memory'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#7C7699] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved memories..."
            className="w-full min-h-[44px] pl-11 pr-4 rounded-2xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white placeholder:text-[#7C7699]"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07] self-start">
          {(['all', 'long_term', 'short_term'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tierFilter === tier ? 'bg-[#7C3AED]/30 text-white' : 'text-[#938EAE] hover:text-white'
              }`}
            >
              {tier === 'all' ? 'All' : tier === 'long_term' ? 'Long-term' : 'Short-term'}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="space-y-2.5">
        {filtered.length === 0 ? (
          <div className="isha-glass rounded-2xl p-6 text-center text-sm text-[#938EAE]">
            No memories found.
          </div>
        ) : (
          filtered.map((m) => (
            <div
              key={m.id}
              className="isha-glass rounded-2xl px-4 py-3.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs text-[#9D97B8]">
                  <span className="font-mono text-[#C4B5FD]">{m.key}</span>
                  <span className="mx-1.5">·</span>
                  <span>{m.category}</span>
                  <span className="mx-1.5">·</span>
                  <span>{m.tier === 'short_term' ? 'Short-term' : 'Long-term'}</span>
                </div>
                <p className="text-sm text-white mt-1 break-words">{m.value}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => startEdit(m)}
                  aria-label="Edit memory"
                  className="min-h-[38px] min-w-[38px] rounded-xl isha-glass-subtle text-[#A9A3C4] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMemory(m.id)}
                  aria-label="Delete memory"
                  className="min-h-[38px] min-w-[38px] rounded-xl isha-glass-subtle text-[#A9A3C4] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
