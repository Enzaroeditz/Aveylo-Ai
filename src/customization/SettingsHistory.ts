import type { CustomizationSnapshot } from './CustomizationTypes';

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  snapshot: CustomizationSnapshot;
}

const MAX_HISTORY_ITEMS = 20;

export class SettingsHistoryStack {
  private entries: HistoryEntry[] = [];

  public push(label: string, snapshot: CustomizationSnapshot): void {
    this.entries.push({
      id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      timestamp: Date.now(),
      snapshot: structuredClone(snapshot),
    });
    if (this.entries.length > MAX_HISTORY_ITEMS) {
      this.entries.shift();
    }
  }

  public pop(): HistoryEntry | null {
    return this.entries.pop() ?? null;
  }

  public peek(): HistoryEntry | null {
    return this.entries[this.entries.length - 1] ?? null;
  }

  public size(): number {
    return this.entries.length;
  }

  public list(): HistoryEntry[] {
    return [...this.entries].reverse();
  }

  public clear(): void {
    this.entries = [];
  }
}
