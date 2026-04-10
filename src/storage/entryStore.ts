import fs from 'fs/promises';
import path from 'path';
import { LogEntry } from '../types.js';

const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data');

function entriesPath(userId: string): string {
  return path.join(DATA_DIR, 'users', userId, 'entries.json');
}

async function readEntries(userId: string): Promise<LogEntry[]> {
  try {
    const raw = await fs.readFile(entriesPath(userId), 'utf-8');
    return JSON.parse(raw) as LogEntry[];
  } catch {
    return [];
  }
}

async function writeEntries(userId: string, entries: LogEntry[]): Promise<void> {
  await fs.writeFile(entriesPath(userId), JSON.stringify(entries, null, 2), 'utf-8');
}

export async function appendEntry(userId: string, entry: LogEntry): Promise<void> {
  const entries = await readEntries(userId);
  entries.push(entry);
  await writeEntries(userId, entries);
}

export interface GetEntriesFilter {
  categoryId?: string;
  fromDate?: string; // YYYY-MM-DD
  toDate?: string;   // YYYY-MM-DD
  limit?: number;
}

export async function getEntries(userId: string, filter: GetEntriesFilter = {}): Promise<LogEntry[]> {
  let entries = await readEntries(userId);

  if (filter.categoryId) {
    entries = entries.filter(e => e.categoryId === filter.categoryId);
  }
  if (filter.fromDate) {
    entries = entries.filter(e => e.date >= filter.fromDate!);
  }
  if (filter.toDate) {
    entries = entries.filter(e => e.date <= filter.toDate!);
  }

  // Sort newest first
  entries.sort((a, b) => b.date.localeCompare(a.date));

  if (filter.limit) {
    entries = entries.slice(0, filter.limit);
  }

  return entries;
}

export async function deleteEntry(userId: string, entryId: string): Promise<boolean> {
  const entries = await readEntries(userId);
  const index = entries.findIndex(e => e.id === entryId);
  if (index === -1) return false;
  entries.splice(index, 1);
  await writeEntries(userId, entries);
  return true;
}

export async function getAllEntries(userId: string): Promise<LogEntry[]> {
  return readEntries(userId);
}
