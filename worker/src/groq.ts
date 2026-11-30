import { AnalyzeRequest, PdfInsight, PdfInsightSchema, ProcessingMeta } from '../../src/lib/schema';
import { chunkPages, detectPromptInjection, PageText } from '../../src/lib/chunker';
import {
  EXTRACTION_SYSTEM_PROMPT,
  MERGE_SYSTEM_PROMPT,
  OCR_SYSTEM_PROMPT,
  PDF_INSIGHT_JSON_SCHEMA,
} from './prompts';

export interface WorkerEnv {
  GROQ_API_KEY?: string;
  ALLOWED_ORIGIN: string;
  ALLOW_LOCALHOST?: string;
}

export interface ProviderRoute {
  kind: 'groq' | 'openai';
  endpoint: string;
  apiKey: string;
  ocrModel: string;
  primaryModel: string;
  secondaryModel: string;
  chunkMaxChars: number;
}

export class WorkerAppError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const CUSTOM_KEY_RE = /^(gsk_[A-Za-z0-9_-]{20,200}|sk-[A-Za-z0-9_-]{20,250})$/;
const SECRET_SCRUB_RE = /(gsk_|sk-)[A-Za-z0-9_*-]{8,}/g;

export function redactSecrets(text: string): string {
  return text.replace(SECRET_SCRUB_RE, '[REDACTED_KEY]');
}

export function resolveProviderRoute(env: WorkerEnv, customApiKey: string | null): ProviderRoute {
  if (customApiKey !== null) {
    const trimmed = customApiKey.trim();
    if (!CUSTOM_KEY_RE.test(trimmed)) {
      throw new WorkerAppError(
        400,
        'Nieprawidłowy format własnego klucza API (wymagany klucz Groq gsk_... lub OpenAI sk-...).',
      );
    }
    if (trimmed.startsWith('sk-')) {
      return {
        kind: 'openai',
        endpoint: OPENAI_ENDPOINT,
        apiKey: trimmed,
        ocrModel: 'gpt-4o-mini',
        primaryModel: 'gpt-4o-mini',
        secondaryModel: 'gpt-4o-mini',
        chunkMaxChars: 24_000,
      };
    }
    return {
      kind: 'groq',
      endpoint: GROQ_ENDPOINT,
      apiKey: trimmed,
      ocrModel: 'qwen/qwen3.8-27b',
      primaryModel: 'openai/gpt-oss-120b',
      secondaryModel: 'openai/gpt-oss-20b',
      chunkMaxChars: 11_000,
    };
  }

  if (!env.GROQ_API_KEY) {
    throw new WorkerAppError(500, 'Brak skonfigurowanego klucza API po stronie serwera.');
  }

  return {
    kind: 'groq',
    endpoint: GROQ_ENDPOINT,
    apiKey: env.GROQ_API_KEY,
    ocrModel: 'qwen/qwen3.8-27b',
    primaryModel: 'openai/gpt-oss-120b',
    secondaryModel: 'openai/gpt-oss-20b',
    chunkMaxChars: 11_000,
  };
}

function parseWaitMs(headers: Headers): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 10_000);
  }
  const resetTokens = headers.get('x-ratelimit-reset-tokens');
  if (resetTokens) {
    const msMatch = /^(\d+(?:\.\d+)?)ms$/.exec(resetTokens);
    if (msMatch?.[1]) return Math.min(Math.ceil(Number(msMatch[1])) + 150, 10_000);
    const secMatch = /^(\d+(?:\.\d+)?)s$/.exec(resetTokens);
    if (secMatch?.[1]) return Math.min(Math.ceil(Number(secMatch[1]) * 1000) + 150, 10_000);
  }
  return 2_500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

async function callChatCompletion(
  route: ProviderRoute,
  payload: Record<string, unknown>,
  usedByok: boolean,
  fetchImpl: typeof fetch,
): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetchImpl(route.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${route.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (response.status === 429 && attempt < 2) {
      await sleep(parseWaitMs(response.headers));
      continue;
    }

    if (response.status === 401 || response.status === 403) {
      throw new WorkerAppError(
        401,
        usedByok
          ? 'Podany własny klucz API został odrzucony przez dostawcę (401). Sprawdź klucz lub wyczyść go, aby użyć klucza demo.'
          : 'Błąd autoryzacji usługi AI po stronie serwera.',
      );
    }

    if (!response.ok) {
      const detail = redactSecrets(await response.text().catch(() => ''));
      if (response.status === 429) {
        throw new WorkerAppError(
          429,
          'Limit zapytań API AI został chwilowo wyczerpany. Odczekaj kilka sekund i spróbuj ponownie.',
        );
      }
      throw new WorkerAppError(
        502,
        `Błąd komunikacji z API AI (${String(response.status)})${detail ? ': ' + detail.slice(0, 140) : ''}`,
      );
    }

    const data: ChatCompletionResponse = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new WorkerAppError(502, 'API AI zwróciło pustą odpowiedź.');
    }
    return content;
  }

  throw new WorkerAppError(429, 'Limit zapytań API AI został chwilowo wyczerpany.');
}

async function transcribeOcrPages(
  route: ProviderRoute,
  req: AnalyzeRequest,
  usedByok: boolean,
  fetchImpl: typeof fetch,
): Promise<{ pages: PageText[]; ocrPages: number[] }> {
  const pageMap = new Map<number, string>(req.pages.map((p) => [p.page, p.text]));
  if (req.ocrImages.length === 0) {
    return {
      pages: req.pages.map((p) => ({ page: p.page, text: p.text })),
      ocrPages: [],
    };
  }

  const ocrResults = await Promise.all(
    req.ocrImages.map(async (img) => {
      const payload: Record<string, unknown> = {
        model: route.ocrModel,
        temperature: 0,
        max_tokens: 1800,
        messages: [
          { role: 'system', content: OCR_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `Przepisz dokładnie treść zeskanowanej strony nr ${String(img.page)} dokumentu "${req.fileName}".`,
              },
              { type: 'image_url', image_url: { url: img.dataUrl } },
            ],
          },
        ],
      };
      if (route.kind === 'groq') {
        payload.reasoning_effort = 'none';
      }
      const text = await callChatCompletion(route, payload, usedByok, fetchImpl);
      return { page: img.page, text: text.trim() };
    }),
  );

  const ocrPages: number[] = [];
  for (const res of ocrResults) {
    if (res.text) {
      const existing = pageMap.get(res.page)?.trim() ?? '';
      pageMap.set(res.page, existing ? `${existing}\n${res.text}` : res.text);
      ocrPages.push(res.page);
    }
  }

  const pages = Array.from(pageMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([page, text]) => ({ page, text }));

  return { pages, ocrPages: ocrPages.sort((a, b) => a - b) };
}

function buildStructuredPayload(
  route: ProviderRoute,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  schemaName: string,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model,
    temperature: 0.1,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: schemaName,
        strict: true,
        schema: PDF_INSIGHT_JSON_SCHEMA,
      },
    },
  };
  if (route.kind === 'groq') {
    payload.reasoning_effort = 'low';
  }
  return payload;
}

function normalizeAndValidate(
  rawJson: string,
  fileName: string,
  totalPages: number,
): { ok: true; data: PdfInsight } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Odpowiedź nie jest poprawnym formatem JSON.' };
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (obj.document && typeof obj.document === 'object' && !Array.isArray(obj.document)) {
      const doc = obj.document as Record<string, unknown>;
      // Ground-truth PDF metadata cannot be spoofed by prompt injection or hallucination.
      doc.fileName = fileName;
      doc.pages = totalPages;
    }
  }

  const checked = PdfInsightSchema.safeParse(parsed);
  if (!checked.success) {
    return {
      ok: false,
      error: checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  return { ok: true, data: checked.data };
}

async function runStructuredWithRetry(
  route: ProviderRoute,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  fileName: string,
  totalPages: number,
  usedByok: boolean,
  fetchImpl: typeof fetch,
): Promise<PdfInsight> {
  const firstRaw = await callChatCompletion(
    route,
    buildStructuredPayload(route, model, systemPrompt, userPrompt, 'pdf_insight'),
    usedByok,
    fetchImpl,
  );
  const firstCheck = normalizeAndValidate(firstRaw, fileName, totalPages);
  if (firstCheck.ok) return firstCheck.data;

  // Brief Section 04: 1 automatic retry with validation feedback before failing.
  const retryPrompt = `${userPrompt}\n\nPoprzednia odpowiedź nie przeszła walidacji schematu (${firstCheck.error}). Popraw wyłącznie format i zwróć poprawny JSON.`;
  const secondRaw = await callChatCompletion(
    route,
    buildStructuredPayload(route, model, systemPrompt, retryPrompt, 'pdf_insight'),
    usedByok,
    fetchImpl,
  );
  const secondCheck = normalizeAndValidate(secondRaw, fileName, totalPages);
  if (secondCheck.ok) return secondCheck.data;

  throw new WorkerAppError(
    502,
    'Model AI zwrócił nieprawidłowy format danych po ponownej próbie. Spróbuj ponownie.',
  );
}

export async function analyzeDocument(
  env: WorkerEnv,
  req: AnalyzeRequest,
  customApiKey: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<{ result: PdfInsight; meta: ProcessingMeta }> {
  const usedByok = customApiKey !== null;
  const route = resolveProviderRoute(env, customApiKey);

  const { pages, ocrPages } = await transcribeOcrPages(route, req, usedByok, fetchImpl);
  const injectionDetected = pages.some((p) => detectPromptInjection(p.text));
  const chunks = chunkPages(pages, route.chunkMaxChars);

  if (chunks.length === 0) {
    throw new WorkerAppError(422, 'Dokument nie zawiera tekstu możliwego do analizy.');
  }

  if (chunks.length === 1) {
    const userPrompt = `Przeanalizuj poniższy dokument PDF ("${req.fileName}", liczba stron: ${String(req.totalPages)}).\n\n<document_data>\n${chunks[0] ?? ''}\n</document_data>`;
    const result = await runStructuredWithRetry(
      route,
      route.primaryModel,
      EXTRACTION_SYSTEM_PROMPT,
      userPrompt,
      req.fileName,
      req.totalPages,
      usedByok,
      fetchImpl,
    );
    return {
      result,
      meta: { ocrPages, chunks: 1, injectionDetected },
    };
  }

  // Alternate across primary/secondary models to split free-tier 8k TPM pressure across buckets.
  const partials = await Promise.all(
    chunks.map((chunk, idx) => {
      const model = idx % 2 === 0 ? route.primaryModel : route.secondaryModel;
      const chunkPrompt = `To jest fragment ${String(idx + 1)} z ${String(chunks.length)} dokumentu "${req.fileName}" (łącznie ${String(req.totalPages)} stron). Wyodrębnij wszystkie fakty z tego fragmentu.\n\n<document_data>\n${chunk}\n</document_data>`;
      return runStructuredWithRetry(
        route,
        model,
        EXTRACTION_SYSTEM_PROMPT,
        chunkPrompt,
        req.fileName,
        req.totalPages,
        usedByok,
        fetchImpl,
      );
    }),
  );

  const mergePrompt = `Połącz poniższe ${String(partials.length)} częściowe analizy dokumentu "${req.fileName}" (${String(req.totalPages)} stron) w jeden spójny wynik końcowy JSON:\n\n${JSON.stringify(partials)}`;
  const merged = await runStructuredWithRetry(
    route,
    route.primaryModel,
    MERGE_SYSTEM_PROMPT,
    mergePrompt,
    req.fileName,
    req.totalPages,
    usedByok,
    fetchImpl,
  );

  return {
    result: merged,
    meta: { ocrPages, chunks: chunks.length, injectionDetected },
  };
}
