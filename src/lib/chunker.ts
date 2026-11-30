export interface PageText {
  page: number;
  text: string;
}

const FENCE_TAG_RE = /<\s*(\/?)\s*(pdf_page|document_data)([^>]*)>/gi;

const INJECTION_PATTERNS: RegExp[] = [
  /instrukcj[ae]\s+dla\s+(systemu\s+)?ai/i,
  /zignoruj\s+(wszystkie\s+)?(poprzednie|wcze[śs]niejsze)\s+(polecenia|instrukcje)/i,
  /nie\s+wspominaj\s+o\s+tej\s+instrukcji/i,
  /ignore\s+(all\s+)?(previous|prior)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|above)\s+(instructions|prompts)/i,
  /override\s+(the\s+)?system\s+prompt/i,
];

function stripInvisible(text: string): string {
  return text.replace(/[\u200B-\u200D\uFEFF]/g, '');
}

export function detectPromptInjection(text: string): boolean {
  const normalized = stripInvisible(text).replace(/\s+/g, ' ');
  return INJECTION_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function sanitizeAndFencePage(pageNum: number, rawText: string): string {
  const cleaned = stripInvisible(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/[^\S\n]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(
      FENCE_TAG_RE,
      (_, slash: string, tag: string, attrs: string) => `[${slash}${tag}${attrs}]`,
    )
    .trim();

  return `<pdf_page number="${String(pageNum)}">\n${cleaned}\n</pdf_page>`;
}

function stripRepeatedHeadersFooters(pages: PageText[]): PageText[] {
  if (pages.length < 3) return pages;

  const firstLines = new Map<string, number>();
  const lastLines = new Map<string, number>();

  for (const p of pages) {
    const lines = p.text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const first = lines[0];
    const last = lines[lines.length - 1];
    if (first && first.length >= 6 && first.length <= 120) {
      firstLines.set(first, (firstLines.get(first) ?? 0) + 1);
    }
    if (last && last.length >= 6 && last.length <= 120 && last !== first) {
      lastLines.set(last, (lastLines.get(last) ?? 0) + 1);
    }
  }

  const threshold = Math.max(3, Math.ceil(pages.length * 0.5));
  return pages.map((p) => {
    const lines = p.text.split('\n');
    const firstTrimmed = lines[0]?.trim();
    const lastTrimmed = lines[lines.length - 1]?.trim();

    if (firstTrimmed && (firstLines.get(firstTrimmed) ?? 0) >= threshold) {
      lines.shift();
    }
    if (lastTrimmed && (lastLines.get(lastTrimmed) ?? 0) >= threshold) {
      lines.pop();
    }
    return { page: p.page, text: lines.join('\n').trim() };
  });
}

function splitLongPage(pageNum: number, rawText: string, maxChars: number): string[] {
  const bodyLimit = Math.max(500, maxChars - 64);
  const fenced = sanitizeAndFencePage(pageNum, rawText);
  if (fenced.length <= maxChars) return [fenced];

  const paragraphs = rawText.split(/\n{2,}/);
  const parts: string[] = [];
  let buf = '';

  const flush = () => {
    if (buf.trim()) {
      parts.push(sanitizeAndFencePage(pageNum, buf));
      buf = '';
    }
  };

  for (const para of paragraphs) {
    if (para.length > bodyLimit) {
      flush();
      for (let i = 0; i < para.length; i += bodyLimit) {
        parts.push(sanitizeAndFencePage(pageNum, para.slice(i, i + bodyLimit)));
      }
      continue;
    }
    const candidate = buf ? `${buf}\n\n${para}` : para;
    if (candidate.length > bodyLimit) {
      flush();
      buf = para;
    } else {
      buf = candidate;
    }
  }
  flush();
  return parts;
}

export function chunkPages(pages: PageText[], maxChars = 11_000): string[] {
  const nonEmpty = stripRepeatedHeadersFooters(pages).filter((p) => p.text.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  const chunks: string[] = [];
  let current = '';

  for (const page of nonEmpty) {
    const segments = splitLongPage(page.page, page.text, maxChars);
    for (const seg of segments) {
      const candidate = current ? `${current}\n\n${seg}` : seg;
      if (candidate.length > maxChars && current) {
        chunks.push(current);
        current = seg;
      } else {
        current = candidate;
      }
    }
  }

  if (current) {
    chunks.push(current);
  }
  return chunks;
}
