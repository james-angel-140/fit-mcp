import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { appendEntry, deleteEntry as storeDeleteEntry, getEntries } from '../storage/entryStore.js';
import { readProfile } from '../storage/profileStore.js';
import { LogEntry } from '../types.js';

// ── Schemas ────────────────────────────────────────────────────────────────────

export const logEntrySchema = z.object({
  categoryId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
  data: z.record(z.unknown()),
});

export const getHistorySchema = z.object({
  categoryId: z.string().optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.number().int().positive().max(500).optional(),
});

export const deleteEntrySchema = z.object({
  entryId: z.string().min(1),
});

// ── Tool handlers ──────────────────────────────────────────────────────────────

export async function logEntry(userId: string, input: unknown) {
  const { categoryId, date, data } = logEntrySchema.parse(input);

  const profile = await readProfile(userId);
  if (!profile) throw new Error('Profile not found. Call create_profile first.');

  const category = profile.categories.find(c => c.id === categoryId);
  if (!category) {
    throw new Error(
      `Category "${categoryId}" not found. ` +
      `Available categories: ${profile.categories.map(c => `${c.name} (${c.id})`).join(', ')}`
    );
  }

  const entry: LogEntry = {
    id: `ent_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
    categoryId,
    date,
    data,
    createdAt: new Date().toISOString(),
  };

  await appendEntry(userId, entry);

  return {
    message: `Entry logged under "${category.name}" for ${date}.`,
    entryId: entry.id,
    category: category.name,
    date,
  };
}

export async function getHistory(userId: string, input: unknown) {
  const filter = getHistorySchema.parse(input);

  const entries = await getEntries(userId, {
    categoryId: filter.categoryId,
    fromDate: filter.fromDate,
    toDate: filter.toDate,
    limit: filter.limit,
  });

  return {
    count: entries.length,
    entries,
  };
}

export async function deleteEntry(userId: string, input: unknown) {
  const { entryId } = deleteEntrySchema.parse(input);
  const deleted = await storeDeleteEntry(userId, entryId);

  if (!deleted) {
    throw new Error(`Entry "${entryId}" not found.`);
  }

  return { message: `Entry ${entryId} deleted.` };
}
