import { z } from 'zod';
import { AnalyzeResponse, PdfInsightSchema, ProcessingMetaSchema } from './schema';

const STORAGE_KEY = 'pdf-insight:history:v1';
const MAX_HISTORY_ITEMS = 10;

export const HistoryEntrySchema = z
  .object({
    id: z.string().min(1),
    createdAt: z.string().min(1),
    result: PdfInsightSchema,
    meta: ProcessingMetaSchema,
  })
  .strict();

export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

const HistoryListSchema = z.array(HistoryEntrySchema);

export function loadHistory(storage: Storage | undefined = getSafeStorage()): HistoryEntry[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    const checked = HistoryListSchema.safeParse(parsed);
    if (!checked.success) {
      storage.removeItem(STORAGE_KEY);
      return [];
    }
    return checked.data;
  } catch {
    return [];
  }
}

export function saveToHistory(
  analysis: AnalyzeResponse,
  storage: Storage | undefined = getSafeStorage(),
): HistoryEntry[] {
  const existing = loadHistory(storage);
  const entry: HistoryEntry = {
    id: `${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    result: analysis.result,
    meta: analysis.meta,
  };
  const updated = [entry, ...existing].slice(0, MAX_HISTORY_ITEMS);
  persistHistory(updated, storage);
  return updated;
}

export function removeFromHistory(
  id: string,
  storage: Storage | undefined = getSafeStorage(),
): HistoryEntry[] {
  const updated = loadHistory(storage).filter((item) => item.id !== id);
  persistHistory(updated, storage);
  return updated;
}

export function clearHistory(storage: Storage | undefined = getSafeStorage()): HistoryEntry[] {
  if (storage) {
    storage.removeItem(STORAGE_KEY);
  }
  return [];
}

function persistHistory(entries: HistoryEntry[], storage: Storage | undefined): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore quota errors so localStorage limits never break the main analysis flow.
  }
}

function getSafeStorage(): Storage | undefined {
  return typeof window !== 'undefined' ? window.localStorage : undefined;
}
