import React, { useEffect, useState } from 'react';
import { Bell, Play, Plus, Timer, Trash2, Zap } from 'lucide-react';
import type { IshaAlarmItem, IshaRoutine } from '../../types/isha';

interface IshaAutomationScreenProps {
  routines: IshaRoutine[];
  alarms: IshaAlarmItem[];
  onRunRoutine: (routine: IshaRoutine) => void;
  onAddRoutine: (routine: Omit<IshaRoutine, 'id'>) => void;
  onDeleteRoutine: (id: string) => void;
  onAddTimer: (label: string, durationSec: number) => void;
  onDeleteAlarm: (id: string) => void;
}

function formatRemaining(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const m = Math.floor(diff / 60);
  const s = diff % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const IshaAutomationScreen: React.FC<IshaAutomationScreenProps> = ({
  routines,
  alarms,
  onRunRoutine,
  onAddRoutine,
  onDeleteRoutine,
  onAddTimer,
  onDeleteAlarm,
}) => {
  const [now, setNow] = useState(Date.now());
  const [timerLabel, setTimerLabel] = useState('Focus session');
  const [timerMinutes, setTimerMinutes] = useState(25);
  const [routineName, setRoutineName] = useState('');
  const [routineTrigger, setRoutineTrigger] = useState('');
  const [routineSpeak, setRoutineSpeak] = useState('');
  const [routineUrl, setRoutineUrl] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const submitTimer = (e: React.FormEvent) => {
    e.preventDefault();
    const secs = Math.max(10, Math.round(timerMinutes * 60));
    onAddTimer(timerLabel.trim() || 'Timer', secs);
  };

  const submitRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!routineName.trim() || !routineTrigger.trim()) return;
    const steps: IshaRoutine['steps'] = [];
    if (routineUrl.trim()) {
      steps.push({
        id: `st-url-${Date.now()}`,
        action: 'open_url',
        label: 'Open link',
        value: routineUrl.trim().startsWith('http') ? routineUrl.trim() : `https://${routineUrl.trim()}`,
      });
    }
    if (routineSpeak.trim()) {
      steps.push({
        id: `st-sp-${Date.now()}`,
        action: 'speak',
        label: 'Aveylo speaks',
        value: routineSpeak.trim(),
      });
    }
    if (steps.length === 0) {
      steps.push({
        id: `st-sp-${Date.now()}`,
        action: 'speak',
        label: 'Aveylo confirms',
        value: `${routineName.trim()} chalu kar diya hai.`,
      });
    }
    onAddRoutine({
      name: routineName.trim(),
      voiceTrigger: routineTrigger.trim().toLowerCase(),
      description: `Voice trigger: "${routineTrigger.trim()}"`,
      steps,
    });
    setRoutineName('');
    setRoutineTrigger('');
    setRoutineSpeak('');
    setRoutineUrl('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white">
          Automation & Timers
        </h1>
        <p className="text-sm text-[#938EAE] mt-1">
          Run routines by tap or voice (e.g., “Isha, study mode start karo”) · Real countdown timers with chime
        </p>
      </div>

      {/* Routines */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <Zap className="w-4 h-4 text-[#38BDF8]" />
          <span>Saved Routines</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {routines.map((r) => (
            <article key={r.id} className="isha-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-white">{r.name}</h3>
                    <p className="text-xs text-[#C4B5FD] mt-0.5">Trigger: “{r.voiceTrigger}”</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteRoutine(r.id)}
                    aria-label="Delete routine"
                    className="min-h-[34px] min-w-[34px] rounded-xl text-[#8F89AA] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-[#9D97B8] mt-2 leading-relaxed">{r.description}</p>
              </div>

              <button
                type="button"
                onClick={() => onRunRoutine(r)}
                className="min-h-[42px] px-4 rounded-xl bg-[#7C3AED]/25 hover:bg-[#7C3AED]/40 border border-[#C4B5FD]/30 text-sm font-medium text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Run {r.name}</span>
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* Active Timers & Create Timer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="isha-glass rounded-3xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Timer className="w-4 h-4 text-[#F472B6]" />
            <span>Timers & Reminders</span>
          </h2>
          <form onSubmit={submitTimer} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={timerLabel}
              onChange={(e) => setTimerLabel(e.target.value)}
              placeholder="Timer label"
              className="sm:col-span-6 min-h-[44px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <input
              type="number"
              min={0.5}
              max={180}
              step={0.5}
              value={timerMinutes}
              onChange={(e) => setTimerMinutes(Number(e.target.value))}
              className="sm:col-span-3 min-h-[44px] px-3 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white font-mono tabular-nums"
            />
            <button
              type="submit"
              className="sm:col-span-3 min-h-[44px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-xs font-semibold text-white cursor-pointer"
            >
              Start (min)
            </button>
          </form>

          <div className="space-y-2">
            {alarms.length === 0 ? (
              <p className="text-xs text-[#938EAE]">No active timers running.</p>
            ) : (
              alarms.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Bell className={`w-4 h-4 shrink-0 ${a.triggered ? 'text-[#F472B6]' : 'text-[#38BDF8]'}`} />
                    <div className="min-w-0">
                      <div className="text-sm text-white truncate">{a.label}</div>
                      <div className="text-xs font-mono tabular-nums text-[#C4B5FD]">
                        {a.triggered ? 'Finished' : formatRemaining(a.targetTimestamp, now)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteAlarm(a.id)}
                    className="min-h-[34px] min-w-[34px] rounded-lg text-[#8F89AA] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Create Custom Routine */}
        <section className="isha-glass rounded-3xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#C4B5FD]" />
            <span>Create Custom Routine</span>
          </h2>
          <form onSubmit={submitRoutine} className="space-y-2.5">
            <input
              type="text"
              value={routineName}
              onChange={(e) => setRoutineName(e.target.value)}
              placeholder="Routine name (e.g., Coding Sprint)"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <input
              type="text"
              value={routineTrigger}
              onChange={(e) => setRoutineTrigger(e.target.value)}
              placeholder="Voice trigger phrase (e.g., coding mode)"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <input
              type="text"
              value={routineUrl}
              onChange={(e) => setRoutineUrl(e.target.value)}
              placeholder="Optional URL to open (e.g., github.com)"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <input
              type="text"
              value={routineSpeak}
              onChange={(e) => setRoutineSpeak(e.target.value)}
              placeholder="Optional phrase Aveylo says"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#0D0C17] border border-white/[0.1] text-sm text-white"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#8B5CF6] text-xs font-semibold text-white cursor-pointer"
            >
              Save Routine
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
