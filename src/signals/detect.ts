import { getAllEntries } from '../storage/entryStore.js';
import {
  Category,
  FrequencyDropSignal,
  Goal,
  GoalAtRiskSignal,
  LogEntry,
  LoggingGapSignal,
  PlateauSignal,
  PotentialPrSignal,
  Signal,
} from '../types.js';

const DEFAULT_GAP_THRESHOLD_DAYS = 7;
const PLATEAU_MIN_ENTRIES = 4;
const GOAL_AT_RISK_DAYS = 14;
const GOAL_AT_RISK_PROGRESS_THRESHOLD = 0.7;
const FREQUENCY_DROP_THRESHOLD = 0.25;

function daysBetween(a: string, b: string): number {
  return Math.abs(
    (new Date(a).getTime() - new Date(b).getTime()) / (1000 * 60 * 60 * 24)
  );
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysFromToday(date: string): number {
  return Math.ceil(
    (new Date(date).getTime() - new Date(today()).getTime()) / (1000 * 60 * 60 * 24)
  );
}

function periodBounds(period: 'week' | 'month' | 'all'): { from: string; mid: string } {
  const now = new Date();
  if (period === 'week') {
    const mid = new Date(now);
    mid.setDate(mid.getDate() - 7);
    const from = new Date(now);
    from.setDate(from.getDate() - 14);
    return { from: from.toISOString().slice(0, 10), mid: mid.toISOString().slice(0, 10) };
  }
  if (period === 'month') {
    const mid = new Date(now);
    mid.setDate(mid.getDate() - 30);
    const from = new Date(now);
    from.setDate(from.getDate() - 60);
    return { from: from.toISOString().slice(0, 10), mid: mid.toISOString().slice(0, 10) };
  }
  // 'all' — compare last 30 days vs previous 30 days
  const mid = new Date(now);
  mid.setDate(mid.getDate() - 30);
  const from = new Date(now);
  from.setDate(from.getDate() - 60);
  return { from: from.toISOString().slice(0, 10), mid: mid.toISOString().slice(0, 10) };
}

// ── Signal detectors ──────────────────────────────────────────────────────────

function detectLoggingGaps(
  categories: Category[],
  entries: LogEntry[]
): LoggingGapSignal[] {
  const signals: LoggingGapSignal[] = [];
  const todayStr = today();

  for (const cat of categories) {
    const catEntries = entries.filter(e => e.categoryId === cat.id);
    if (catEntries.length === 0) continue; // Never logged — skip (handled by onboarding)

    const lastDate = catEntries.map(e => e.date).sort().at(-1)!;
    const days = daysBetween(lastDate, todayStr);
    const threshold = cat.gapThresholdDays ?? DEFAULT_GAP_THRESHOLD_DAYS;

    if (days >= threshold) {
      signals.push({
        type: 'logging_gap',
        categoryId: cat.id,
        categoryName: cat.name,
        daysSinceLast: Math.floor(days),
      });
    }
  }

  return signals;
}

function detectFrequencyDrop(
  categories: Category[],
  entries: LogEntry[],
  period: 'week' | 'month' | 'all'
): FrequencyDropSignal[] {
  const signals: FrequencyDropSignal[] = [];
  const { from, mid } = periodBounds(period);
  const todayStr = today();

  for (const cat of categories) {
    const previous = entries.filter(e => e.categoryId === cat.id && e.date >= from && e.date < mid);
    const current = entries.filter(e => e.categoryId === cat.id && e.date >= mid && e.date <= todayStr);

    if (previous.length === 0) continue; // No baseline to compare

    const drop = (previous.length - current.length) / previous.length;
    if (drop >= FREQUENCY_DROP_THRESHOLD) {
      signals.push({
        type: 'frequency_drop',
        categoryId: cat.id,
        categoryName: cat.name,
        currentCount: current.length,
        previousCount: previous.length,
        dropPercent: Math.round(drop * 100),
      });
    }
  }

  return signals;
}

function detectPlateaus(
  categories: Category[],
  entries: LogEntry[]
): PlateauSignal[] {
  const signals: PlateauSignal[] = [];

  for (const cat of categories) {
    const catEntries = entries
      .filter(e => e.categoryId === cat.id)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, PLATEAU_MIN_ENTRIES);

    if (catEntries.length < PLATEAU_MIN_ENTRIES) continue;

    // Find numeric fields present in all entries
    const firstData = catEntries[0].data;
    const numericFields = Object.keys(firstData).filter(
      k => typeof firstData[k] === 'number'
    );

    for (const field of numericFields) {
      const values = catEntries.map(e => e.data[field] as number | undefined).filter(v => v !== undefined) as number[];
      if (values.length < PLATEAU_MIN_ENTRIES) continue;

      const max = Math.max(...values);
      const min = Math.min(...values);
      // Plateau: less than 2% variation across last N entries
      if (max === 0 || (max - min) / max < 0.02) {
        signals.push({
          type: 'plateau',
          categoryId: cat.id,
          categoryName: cat.name,
          field,
          entriesChecked: values.length,
        });
      }
    }
  }

  return signals;
}

function detectPotentialPrs(
  categories: Category[],
  entries: LogEntry[],
  period: 'week' | 'month' | 'all'
): PotentialPrSignal[] {
  const signals: PotentialPrSignal[] = [];
  const { mid } = periodBounds(period);
  const todayStr = today();

  for (const cat of categories) {
    const allCatEntries = entries.filter(e => e.categoryId === cat.id);
    const recentEntries = allCatEntries.filter(e => e.date >= mid && e.date <= todayStr);

    if (recentEntries.length === 0 || allCatEntries.length <= recentEntries.length) continue;

    const olderEntries = allCatEntries.filter(e => e.date < mid);
    if (olderEntries.length === 0) continue;

    // Find numeric fields to compare
    const sampleData = recentEntries[0].data;
    const numericFields = Object.keys(sampleData).filter(k => typeof sampleData[k] === 'number');

    for (const field of numericFields) {
      const recentBest = Math.max(
        ...recentEntries.map(e => e.data[field] as number | undefined).filter(v => v !== undefined) as number[]
      );
      const historicBest = Math.max(
        ...olderEntries.map(e => e.data[field] as number | undefined).filter(v => v !== undefined) as number[]
      );

      if (!isFinite(recentBest) || !isFinite(historicBest)) continue;

      if (recentBest > historicBest) {
        const bestEntry = recentEntries.find(e => e.data[field] === recentBest);
        signals.push({
          type: 'potential_pr',
          categoryId: cat.id,
          categoryName: cat.name,
          field,
          newValue: recentBest,
          previousBest: historicBest,
          date: bestEntry?.date ?? todayStr,
        });
      }
    }
  }

  return signals;
}

function detectGoalsAtRisk(
  goals: Goal[],
  categories: Category[],
  entries: LogEntry[]
): GoalAtRiskSignal[] {
  const signals: GoalAtRiskSignal[] = [];
  const todayStr = today();

  for (const goal of goals) {
    const daysRemaining = daysFromToday(goal.deadline);
    if (daysRemaining > GOAL_AT_RISK_DAYS || daysRemaining < 0) continue;

    const catEntries = entries.filter(e => e.categoryId === goal.categoryId);
    const fieldValues = catEntries
      .map(e => e.data[goal.field] as number | undefined)
      .filter(v => v !== undefined) as number[];

    const currentBest = fieldValues.length > 0 ? Math.max(...fieldValues) : null;
    const progress = currentBest !== null ? currentBest / goal.target : 0;

    if (progress < GOAL_AT_RISK_PROGRESS_THRESHOLD) {
      signals.push({
        type: 'goal_at_risk',
        goalId: goal.id,
        categoryId: goal.categoryId,
        field: goal.field,
        target: goal.target,
        currentBest,
        daysRemaining,
      });
    }
  }

  return signals;
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function detectSignals(
  userId: string,
  categories: Category[],
  goals: Goal[],
  period: 'week' | 'month' | 'all'
): Promise<Signal[]> {
  const entries = await getAllEntries(userId);

  return [
    ...detectLoggingGaps(categories, entries),
    ...detectFrequencyDrop(categories, entries, period),
    ...detectPlateaus(categories, entries),
    ...detectPotentialPrs(categories, entries, period),
    ...detectGoalsAtRisk(goals, categories, entries),
  ];
}
