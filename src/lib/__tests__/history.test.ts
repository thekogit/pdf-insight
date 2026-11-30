import { describe, expect, it } from 'vitest';
import { clearHistory, loadHistory, removeFromHistory, saveToHistory } from '../history';
import type { AnalyzeResponse } from '../schema';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function sampleResponse(fileName: string): AnalyzeResponse {
  return {
    result: {
      document: {
        fileName,
        pages: 2,
        language: 'pl',
        type: 'umowa',
        title: `Umowa ${fileName}`,
        date: '2026-03-12',
      },
      summary:
        'Przykładowe podsumowanie dokumentu testowego. Zawiera trzy krótkie zdania bez zmyślonych danych. Umowa dotyczy usług IT.',
      keyPoints: ['Punkt pierwszy', 'Punkt drugi', 'Punkt trzeci'],
      entities: { organizations: ['Test sp. z o.o.'], people: [] },
      amounts: [],
      dates: [],
      keywords: ['umowa'],
    },
    meta: { ocrPages: [], chunks: 1, injectionDetected: false },
  };
}

describe('history localStorage safety', () => {
  it('saves up to 10 items and removes/clears cleanly', () => {
    const storage = new MemoryStorage();
    for (let i = 1; i <= 12; i++) {
      saveToHistory(sampleResponse(`doc-${String(i)}.pdf`), storage);
    }
    const items = loadHistory(storage);
    expect(items).toHaveLength(10);
    expect(items[0]?.result.document.fileName).toBe('doc-12.pdf');

    const firstId = items[0]?.id ?? '';
    const afterRemove = removeFromHistory(firstId, storage);
    expect(afterRemove).toHaveLength(9);

    expect(clearHistory(storage)).toHaveLength(0);
    expect(loadHistory(storage)).toHaveLength(0);
  });

  it('safely resets poisoned or malformed localStorage payloads', () => {
    const storage = new MemoryStorage();
    storage.setItem('pdf-insight:history:v1', '{"corrupt": true, "xss": "<script>"}');
    expect(loadHistory(storage)).toEqual([]);
    expect(storage.getItem('pdf-insight:history:v1')).toBeNull();
  });
});
