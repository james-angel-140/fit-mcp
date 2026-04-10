import { z } from 'zod';
import { getEntries } from '../storage/entryStore.js';
import { readProfile } from '../storage/profileStore.js';
import { detectSignals } from '../signals/detect.js';

export const getSummarySchema = z.object({
  period: z.enum(['week', 'month', 'all']).default('week'),
});

export async function getSummary(userId: string, input: unknown) {
  const { period } = getSummarySchema.parse(input);

  const profile = await readProfile(userId);
  if (!profile) throw new Error('Profile not found. Call create_profile first.');

  const today = new Date().toISOString().slice(0, 10);
  let fromDate: string | undefined;

  if (period === 'week') {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    fromDate = d.toISOString().slice(0, 10);
  } else if (period === 'month') {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    fromDate = d.toISOString().slice(0, 10);
  }

  const entries = await getEntries(userId, { fromDate, toDate: today });

  // Count entries per category
  const byCategory: Record<string, { categoryName: string; count: number; lastEntry: string | null }> = {};
  for (const cat of profile.categories) {
    byCategory[cat.id] = { categoryName: cat.name, count: 0, lastEntry: null };
  }
  for (const entry of entries) {
    if (byCategory[entry.categoryId]) {
      byCategory[entry.categoryId].count++;
      const current = byCategory[entry.categoryId].lastEntry;
      if (!current || entry.date > current) {
        byCategory[entry.categoryId].lastEntry = entry.date;
      }
    }
  }

  const signals = await detectSignals(userId, profile.categories, profile.goals, period);

  return {
    period,
    fromDate: fromDate ?? 'all time',
    toDate: today,
    totalEntries: entries.length,
    byCategory,
    activeGoals: profile.goals.length,
    signals,
    scoreConfig: profile.scoreConfig
      ? 'Use get_profile to retrieve scoreConfig, then compute your composite score from recent get_history data.'
      : null,
  };
}
