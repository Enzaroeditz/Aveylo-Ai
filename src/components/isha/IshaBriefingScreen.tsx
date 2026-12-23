import React, { useState } from 'react';
import { CheckCircle2, Circle, Plus, RefreshCw, Sunrise, Trash2, Volume2 } from 'lucide-react';
import type { IshaProfileSettings, IshaTaskItem } from '../../types/isha';

interface IshaBriefingScreenProps {
  settings: IshaProfileSettings;
  tasks: IshaTaskItem[];
  onAddTask: (task: { title: string; category: IshaTaskItem['category']; dueLabel: string }) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onSpeakText: (text: string) => void;
}

export const IshaBriefingScreen: React.FC<IshaBriefingScreenProps> = ({
  settings,
  tasks,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onSpeakText,
}) => {
  const [briefingText, setBriefingText] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newCat, setNewCat] = useState<IshaTaskItem['category']>('task');
  const [newDue, setNewDue] = useState('Today');

  const fetchBriefing = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userName: settings.userName,
          city: settings.city,
          interests: settings.interests,
          tasks: tasks.filter((t) => !t.done).map((t) => t.title),
          preferredLanguage: settings.voice.language,
        }),
      });
      const data = (await res.json()) as { briefing?: string; error?: string; hint?: string };
      if (!res.ok) {
        throw new Error(data.error ? `${data.error}${data.hint ? ` ${data.hint}` : ''}` : 'Unable to fetch briefing.');
      }
      setBriefingText(data.briefing || 'No briefing text returned.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch briefing.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddTask({ title: newTitle.trim(), category: newCat, dueLabel: newDue.trim() || 'Today' });
    setNewTitle('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
            Daily Briefing
          </h1>
          <p className="text-sm text-[#938EAE] mt-1">
            Live weather & interest highlights for {settings.city} · Tasks, homework & important dates
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={fetchBriefing}
          className="min-h-[44px] px-5 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50 self-start"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Preparing...' : briefingText ? 'Refresh Briefing' : 'Generate Briefing'}</span>
        </button>
      </div>

      {/* Briefing Card */}
      <section className="isha-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Sunrise className="w-4 h-4 text-[#F472B6]" />
            <span>Morning Summary for {settings.userName}</span>
          </div>
          {briefingText && (
            <button
              type="button"
              onClick={() => onSpeakText(briefingText)}
              className="text-xs text-[#C4B5FD] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Read aloud</span>
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/12 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {briefingText ? (
          <div className="text-sm text-[#EAE7F7] leading-relaxed whitespace-pre-wrap">
            {briefingText}
          </div>
        ) : (
          <p className="text-sm text-[#938EAE]">
            Tap Generate Briefing to pull today’s live weather, tech/AI/gaming news highlights, and focus suggestions via Gemini + Google Search.
          </p>
        )}
      </section>

      {/* Tasks, Homework & Study Planner */}
      <section className="isha-glass rounded-3xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Tasks, Study Plan & Important Dates</h2>

        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add task, homework, study block, or birthday..."
            className="sm:col-span-6 min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
          />
          <select
            value={newCat}
            onChange={(e) => setNewCat(e.target.value as IshaTaskItem['category'])}
            className="sm:col-span-2 min-h-[44px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-xs text-white"
          >
            <option value="task">Task</option>
            <option value="study">Study</option>
            <option value="homework">Homework</option>
            <option value="date">Date</option>
          </select>
          <input
            type="text"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            placeholder="Due"
            className="sm:col-span-2 min-h-[44px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-xs text-white"
          />
          <button
            type="submit"
            className="sm:col-span-2 min-h-[44px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add</span>
          </button>
        </form>

        <div className="space-y-2">
          {tasks.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl bg-white/[0.03] border border-white/[0.07]"
            >
              <button
                type="button"
                onClick={() => onToggleTask(t.id)}
                className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
              >
                {t.done ? (
                  <CheckCircle2 className="w-5 h-5 text-[#38BDF8] shrink-0" />
                ) : (
                  <Circle className="w-5 h-5 text-[#7C7699] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className={`text-sm truncate ${t.done ? 'line-through text-[#7C7699]' : 'text-white'}`}>
                    {t.title}
                  </div>
                  <div className="text-xs text-[#938EAE]">
                    {t.category} · {t.dueLabel}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onDeleteTask(t.id)}
                aria-label="Delete task"
                className="min-h-[36px] min-w-[36px] rounded-xl text-[#8F89AA] hover:text-rose-300 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
