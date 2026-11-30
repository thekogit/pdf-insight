import { PdfInsight, PdfInsightSchema } from '../../src/lib/schema';

const LANGUAGE_ALIASES: Record<string, string> = {
  polish: 'pl',
  polski: 'pl',
  'pl-pl': 'pl',
  english: 'en',
  angielski: 'en',
  'en-us': 'en',
  'en-gb': 'en',
  german: 'de',
  niemiecki: 'de',
  'de-de': 'de',
  french: 'fr',
  francuski: 'fr',
  spanish: 'es',
  hiszpanski: 'es',
};

const TYPE_ALIASES: Record<string, PdfInsight['document']['type']> = {
  faktura: 'faktura',
  invoice: 'faktura',
  rachunek: 'faktura',
  'faktura zaliczkowa': 'faktura',
  umowa: 'umowa',
  contract: 'umowa',
  agreement: 'umowa',
  aneks: 'umowa',
  oferta: 'oferta',
  offer: 'oferta',
  quote: 'oferta',
  propozycja: 'oferta',
  raport: 'raport',
  report: 'raport',
  analiza: 'raport',
  analysis: 'raport',
  inne: 'inne',
  other: 'inne',
};

const CURRENCY_ALIASES: Record<string, string> = {
  ZŁ: 'PLN',
  ZL: 'PLN',
  ZLOTY: 'PLN',
  ZŁOTY: 'PLN',
  ZŁOTYCH: 'PLN',
  '€': 'EUR',
  EURO: 'EUR',
  $: 'USD',
  DOLAR: 'USD',
  '£': 'GBP',
};

function stripThinkAndFences(raw: string): string {
  const noThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(noThink);
  if (fenced?.[1]) return fenced[1].trim();
  return noThink;
}

function extractBalancedJsonObject(raw: string): string {
  const cleaned = stripThinkAndFences(raw);
  const start = cleaned.indexOf('{');
  if (start === -1) return cleaned;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return cleaned.slice(start, i + 1).replace(/,(\s*[}\]])/g, '$1');
      }
    }
  }
  return cleaned.slice(start).replace(/,(\s*[}\]])/g, '$1');
}

function nonEmptyStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function coerceNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /^(null|none|brak|n\/a|-)$/i.test(trimmed)) return null;
  return trimmed;
}

export function coerceIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(trimmed);
  if (isoMatch?.[1] && isoMatch[2] && isoMatch[3]) {
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
    return null;
  }

  const dmyMatch = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (dmyMatch?.[1] && dmyMatch[2] && dmyMatch[3]) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${dmyMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  const ymdSlashMatch = /^(\d{4})[./](\d{1,2})[./](\d{1,2})$/.exec(trimmed);
  if (ymdSlashMatch?.[1] && ymdSlashMatch[2] && ymdSlashMatch[3]) {
    const month = Number(ymdSlashMatch[2]);
    const day = Number(ymdSlashMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${ymdSlashMatch[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

function coerceNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const normalized = value
    .replace(/\s+/g, '')
    .replace(/[^\d,.-]/g, '')
    .replace(/,(\d{1,2})$/, '.$1')
    .replace(/,/g, '');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function coerceCurrency(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  const mapped = CURRENCY_ALIASES[upper] ?? upper;
  return /^[A-Z]{3}$/.test(mapped) ? mapped : null;
}

export function coerceAndValidateInsight(
  rawText: string,
  fileName: string,
  totalPages: number,
): { ok: true; data: PdfInsight } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractBalancedJsonObject(rawText));
  } catch {
    return { ok: false, error: 'Odpowiedź nie jest poprawnym formatem JSON.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Główny element odpowiedzi musi być obiektem JSON.' };
  }

  const root = parsed as Record<string, unknown>;
  const rawDoc =
    root.document && typeof root.document === 'object' && !Array.isArray(root.document)
      ? (root.document as Record<string, unknown>)
      : {};

  let summary = typeof root.summary === 'string' ? root.summary.trim() : '';
  let keyPoints = nonEmptyStrings(root.keyPoints).slice(0, 7);

  if (summary.length < 20 && keyPoints.length > 0) {
    summary = keyPoints.slice(0, 3).join('. ');
  }
  if (keyPoints.length === 0 && summary.length >= 20) {
    keyPoints = summary
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 5)
      .slice(0, 3);
  }

  const rawLang = typeof rawDoc.language === 'string' ? rawDoc.language.trim().toLowerCase() : '';
  let language = LANGUAGE_ALIASES[rawLang] ?? rawLang;
  if (!/^[a-z]{2}$/.test(language)) {
    language = /[ąćęłńóśźż]/i.test(summary) ? 'pl' : 'en';
  }

  const rawType = typeof rawDoc.type === 'string' ? rawDoc.type.trim().toLowerCase() : '';
  const type = TYPE_ALIASES[rawType] ?? 'inne';

  const rawEntities =
    root.entities && typeof root.entities === 'object' && !Array.isArray(root.entities)
      ? (root.entities as Record<string, unknown>)
      : {};

  const amounts = Array.isArray(root.amounts)
    ? root.amounts
        .map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
          const rec = item as Record<string, unknown>;
          const val = coerceNumber(rec.value);
          const currency = coerceCurrency(rec.currency);
          const context = typeof rec.context === 'string' ? rec.context.trim() : '';
          if (val === null || !currency || !context) return null;
          return { value: val, currency, context };
        })
        .filter((x): x is PdfInsight['amounts'][number] => x !== null)
    : [];

  const dates = Array.isArray(root.dates)
    ? root.dates
        .map((item) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
          const rec = item as Record<string, unknown>;
          const date = coerceIsoDate(rec.date);
          const context = typeof rec.context === 'string' ? rec.context.trim() : '';
          if (!date || !context) return null;
          return { date, context };
        })
        .filter((x): x is PdfInsight['dates'][number] => x !== null)
    : [];

  const candidate: PdfInsight = {
    document: {
      fileName,
      pages: totalPages,
      language,
      type,
      title: coerceNullableString(rawDoc.title),
      date: coerceIsoDate(rawDoc.date),
    },
    summary,
    keyPoints,
    entities: {
      organizations: nonEmptyStrings(rawEntities.organizations),
      people: nonEmptyStrings(rawEntities.people),
    },
    amounts,
    dates,
    keywords: nonEmptyStrings(root.keywords),
  };

  const checked = PdfInsightSchema.safeParse(candidate);
  if (!checked.success) {
    return {
      ok: false,
      error: checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  return { ok: true, data: checked.data };
}
