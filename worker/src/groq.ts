import {
  AnalyzeRequest,
  CustomProvider,
  CustomProviderSchema,
  PdfInsight,
  ProcessingMeta,
} from '../../src/lib/schema.js';
import { chunkPages, detectPromptInjection, PageText } from '../../src/lib/chunker.js';
import { coerceAndValidateInsight } from '../../src/lib/coerce.js';
import {
  EXTRACTION_SYSTEM_PROMPT,
  MERGE_SYSTEM_PROMPT,
  OCR_SYSTEM_PROMPT,
  PDF_INSIGHT_JSON_SCHEMA,
} from '../../src/lib/prompts.js';

export interface WorkerEnv {
  GROQ_API_KEY?: string;
  ALLOWED_ORIGIN: string;
  ALLOW_LOCALHOST?: string;
}

type CloudProvider = Exclude<CustomProvider, 'auto' | 'lmstudio' | 'ollama-local'>;
type JsonMode = 'json_schema' | 'json_object' | 'prompt_only';

export interface ProviderRoute {
  kind: CloudProvider;
  endpoint: string;
  apiKey: string;
  ocrModel: string | null;
  primaryModel: string;
  mergeModel: string;
  chunkModels: [string, ...string[]];
  chunkMaxChars: number;
  maxTokens: number;
  jsonMode: JsonMode;
}

export interface CustomKeyOptions {
  apiKey: string | null;
  provider: string | null;
  model: string | null;
}

export class WorkerAppError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface ProviderPreset {
  endpoint: string;
  ocrModel: string | null;
  primaryModel: string;
  mergeModel?: string;
  chunkModels: [string, ...string[]];
  chunkMaxChars: number;
  jsonMode: JsonMode;
}

const PROVIDER_REGISTRY: Record<CloudProvider, ProviderPreset> = {
  groq: {
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    ocrModel: 'qwen/qwen3.8-27b',
    primaryModel: 'openai/gpt-oss-120b',
    mergeModel: 'openai/gpt-oss-120b',
    chunkModels: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    chunkMaxChars: 12_000,
    jsonMode: 'json_object',
  },
  openai: {
    endpoint: 'https://api.openai.com/v1/chat/completions',
    ocrModel: 'gpt-4o-mini',
    primaryModel: 'gpt-4o-mini',
    chunkModels: ['gpt-4o-mini'],
    chunkMaxChars: 24_000,
    jsonMode: 'json_schema',
  },
  gemini: {
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    ocrModel: 'gemini-2.5-flash',
    primaryModel: 'gemini-2.5-flash',
    chunkModels: ['gemini-2.5-flash'],
    chunkMaxChars: 24_000,
    jsonMode: 'json_object',
  },
  anthropic: {
    endpoint: 'https://api.anthropic.com/v1/chat/completions',
    ocrModel: 'claude-3-5-haiku-latest',
    primaryModel: 'claude-3-5-haiku-latest',
    chunkModels: ['claude-3-5-haiku-latest'],
    chunkMaxChars: 24_000,
    jsonMode: 'prompt_only',
  },
  openrouter: {
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    ocrModel: 'openai/gpt-4o-mini',
    primaryModel: 'openai/gpt-4o-mini',
    chunkModels: ['openai/gpt-4o-mini'],
    chunkMaxChars: 24_000,
    jsonMode: 'json_object',
  },
  mistral: {
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    ocrModel: 'pixtral-12b-2409',
    primaryModel: 'pixtral-12b-2409',
    chunkModels: ['pixtral-12b-2409'],
    chunkMaxChars: 20_000,
    jsonMode: 'json_object',
  },
  deepseek: {
    endpoint: 'https://api.deepseek.com/chat/completions',
    ocrModel: null,
    primaryModel: 'deepseek-chat',
    chunkModels: ['deepseek-chat'],
    chunkMaxChars: 24_000,
    jsonMode: 'json_object',
  },
  xai: {
    endpoint: 'https://api.x.ai/v1/chat/completions',
    ocrModel: 'grok-2-vision-latest',
    primaryModel: 'grok-2-latest',
    chunkModels: ['grok-2-latest'],
    chunkMaxChars: 20_000,
    jsonMode: 'json_object',
  },
  ollama: {
    endpoint: 'https://ollama.com/v1/chat/completions',
    ocrModel: 'gemma4:31b',
    primaryModel: 'gpt-oss:120b',
    chunkModels: ['gpt-oss:120b'],
    chunkMaxChars: 20_000,
    jsonMode: 'json_schema',
  },
};

const CUSTOM_KEY_RE = /^[A-Za-z0-9._:-]{16,300}$/;
const CUSTOM_MODEL_RE = /^[A-Za-z0-9._:/-]{2,80}$/;
const SECRET_SCRUB_RE = /(gsk_|sk-ant-|sk-or-|sk-|AIza|xai-)[A-Za-z0-9._*-]{6,}/g;

export function redactSecrets(text: string, activeKey?: string): string {
  let scrubbed = text.replace(SECRET_SCRUB_RE, '[REDACTED_KEY]');
  if (activeKey && activeKey.length >= 8) {
    scrubbed = scrubbed.split(activeKey).join('[REDACTED_KEY]');
  }
  return scrubbed;
}

function detectProviderFromKey(key: string): CloudProvider | null {
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('xai-')) return 'xai';
  if (key.startsWith('sk-')) return 'openai';
  return null;
}

export function resolveProviderRoute(env: WorkerEnv, custom: CustomKeyOptions): ProviderRoute {
  if (custom.apiKey !== null && custom.apiKey.trim() !== '') {
    const trimmedKey = custom.apiKey.trim();
    if (!CUSTOM_KEY_RE.test(trimmedKey)) {
      throw new WorkerAppError(400, 'Nieprawidłowy format własnego klucza API.');
    }

    const rawProvider = custom.provider?.trim().toLowerCase() || 'auto';
    const providerCheck = CustomProviderSchema.safeParse(rawProvider);
    if (!providerCheck.success) {
      throw new WorkerAppError(400, 'Nieobsługiwany dostawca AI.');
    }
    if (providerCheck.data === 'lmstudio' || providerCheck.data === 'ollama-local') {
      throw new WorkerAppError(400, 'Modele lokalne łączą się bezpośrednio z przeglądarki.');
    }

    let resolved: CloudProvider;
    if (providerCheck.data === 'auto') {
      const detected = detectProviderFromKey(trimmedKey);
      if (!detected) {
        throw new WorkerAppError(
          400,
          'Nie rozpoznano dostawcy po prefiksie klucza — wybierz dostawcę z listy obok pola klucza.',
        );
      }
      resolved = detected;
    } else {
      resolved = providerCheck.data;
    }

    const preset = PROVIDER_REGISTRY[resolved];
    const trimmedModel = custom.model?.trim() || '';
    if (trimmedModel && !CUSTOM_MODEL_RE.test(trimmedModel)) {
      throw new WorkerAppError(400, 'Nieprawidłowa nazwa modelu AI.');
    }

    return {
      kind: resolved,
      endpoint: preset.endpoint,
      apiKey: trimmedKey,
      ocrModel: preset.ocrModel,
      primaryModel: trimmedModel || preset.primaryModel,
      mergeModel: trimmedModel || preset.mergeModel || preset.primaryModel,
      chunkModels: trimmedModel ? [trimmedModel] : preset.chunkModels,
      chunkMaxChars: trimmedModel ? Math.min(preset.chunkMaxChars, 6_000) : preset.chunkMaxChars,
      maxTokens: trimmedModel ? 1_000 : 2_600,
      jsonMode: preset.jsonMode,
    };
  }

  if (!env.GROQ_API_KEY) {
    throw new WorkerAppError(500, 'Brak skonfigurowanego klucza API po stronie serwera.');
  }

  const demoPreset = PROVIDER_REGISTRY.groq;
  return {
    kind: 'groq',
    endpoint: demoPreset.endpoint,
    apiKey: env.GROQ_API_KEY,
    ocrModel: demoPreset.ocrModel,
    primaryModel: demoPreset.primaryModel,
    mergeModel: demoPreset.mergeModel ?? demoPreset.primaryModel,
    chunkModels: demoPreset.chunkModels,
    chunkMaxChars: demoPreset.chunkMaxChars,
    maxTokens: 2_600,
    jsonMode: demoPreset.jsonMode,
  };
}

function parseWaitMs(headers: Headers): number {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 16_000);
  }
  const resetTokens = headers.get('x-ratelimit-reset-tokens');
  if (resetTokens) {
    const msMatch = /^(\d+(?:\.\d+)?)ms$/.exec(resetTokens);
    if (msMatch?.[1]) return Math.min(Math.ceil(Number(msMatch[1])) + 200, 16_000);
    const minSecMatch = /^(?:(\d+)m)?(\d+(?:\.\d+)?)s$/.exec(resetTokens);
    if (minSecMatch?.[2]) {
      const mins = Number(minSecMatch[1] ?? '0');
      const secs = Number(minSecMatch[2]);
      return Math.min(Math.ceil((mins * 60 + secs) * 1000) + 200, 16_000);
    }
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
      const detail = redactSecrets(await response.text().catch(() => ''), route.apiKey);
      if (response.status === 402 || /add usage credits|insufficient_quota/i.test(detail)) {
        throw new WorkerAppError(
          402,
          'Brak środków lub limitu na koncie wybranego dostawcy API. Użyj innego klucza lub wyczyść go, aby korzystać z darmowego klucza demo.',
        );
      }
      if (response.status === 429) {
        throw new WorkerAppError(
          429,
          'Limit zapytań API AI został chwilowo wyczerpany. Odczekaj kilka sekund i spróbuj ponownie.',
        );
      }
      throw new WorkerAppError(
        response.status === 400 ? 400 : 502,
        `Błąd komunikacji z API AI (${String(response.status)})${detail ? ': ' + detail.slice(0, 140) : ''}`,
      );
    }

    const data = JSON.parse(await response.text()) as ChatCompletionResponse;
    const content = data.choices?.[0]?.message?.content?.trim();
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
  const ocrModel = route.ocrModel;
  if (req.ocrImages.length === 0 || !ocrModel) {
    return {
      pages: req.pages.map((p) => ({ page: p.page, text: p.text })),
      ocrPages: [],
    };
  }

  const ocrResults = await Promise.all(
    req.ocrImages.map(async (img) => {
      const payload: Record<string, unknown> = {
        model: ocrModel,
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
      try {
        const text = await callChatCompletion(route, payload, usedByok, fetchImpl);
        return { page: img.page, text: text.trim() };
      } catch (err) {
        if (err instanceof WorkerAppError && (err.status === 401 || err.status === 402)) {
          throw err;
        }
        return { page: img.page, text: '' };
      }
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
  maxTokens: number,
  plainFallback: boolean,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model,
    temperature: 0.1,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  if (plainFallback) {
    return payload;
  }

  if (route.jsonMode === 'json_schema') {
    payload.response_format = {
      type: 'json_schema',
      json_schema: {
        name: schemaName,
        strict: true,
        schema: PDF_INSIGHT_JSON_SCHEMA,
      },
    };
  } else if (route.jsonMode === 'json_object') {
    payload.response_format = { type: 'json_object' };
  }

  if (route.kind === 'groq') {
    payload.reasoning_effort = model.startsWith('qwen/') ? 'none' : 'low';
  }
  return payload;
}

async function callStructuredWithFormatFallback(
  route: ProviderRoute,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  usedByok: boolean,
  fetchImpl: typeof fetch,
): Promise<string> {
  try {
    return await callChatCompletion(
      route,
      buildStructuredPayload(
        route,
        model,
        systemPrompt,
        userPrompt,
        'pdf_insight',
        maxTokens,
        false,
      ),
      usedByok,
      fetchImpl,
    );
  } catch (err) {
    if (err instanceof WorkerAppError && err.status === 400) {
      return callChatCompletion(
        route,
        buildStructuredPayload(
          route,
          model,
          systemPrompt,
          userPrompt,
          'pdf_insight',
          maxTokens,
          true,
        ),
        usedByok,
        fetchImpl,
      );
    }
    throw err;
  }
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
  maxTokens = route.maxTokens,
): Promise<PdfInsight> {
  let firstError = 'Brak odpowiedzi tekstowej';
  try {
    const firstRaw = await callStructuredWithFormatFallback(
      route,
      model,
      systemPrompt,
      userPrompt,
      maxTokens,
      usedByok,
      fetchImpl,
    );
    const firstCheck = coerceAndValidateInsight(firstRaw, fileName, totalPages);
    if (firstCheck.ok) return firstCheck.data;
    firstError = firstCheck.error;
  } catch (err) {
    if (!(err instanceof WorkerAppError && err.status === 502)) throw err;
    firstError = err.message;
  }

  // Brief Section 04: 1 automatic retry with validation feedback before failing.
  const retryPrompt = `${userPrompt}\n\nPoprzednia odpowiedź nie przeszła walidacji schematu (${firstError}). Popraw wyłącznie format i zwróć wyłącznie surowy obiekt JSON.`;
  const secondRaw = await callStructuredWithFormatFallback(
    route,
    model,
    systemPrompt,
    retryPrompt,
    maxTokens,
    usedByok,
    fetchImpl,
  );
  const secondCheck = coerceAndValidateInsight(secondRaw, fileName, totalPages);
  if (secondCheck.ok) return secondCheck.data;

  throw new WorkerAppError(
    502,
    'Model AI zwrócił nieprawidłowy format danych po ponownej próbie. Spróbuj ponownie.',
  );
}

function mergeDeterministicArrays(partials: PdfInsight[]) {
  const orgSet = new Set<string>();
  const peopleSet = new Set<string>();
  const amountMap = new Map<string, PdfInsight['amounts'][number]>();
  const dateMap = new Map<string, PdfInsight['dates'][number]>();
  const keywordMap = new Map<string, string>();

  for (const p of partials) {
    for (const org of p.entities.organizations) orgSet.add(org);
    for (const person of p.entities.people) peopleSet.add(person);
    for (const amt of p.amounts) {
      const k = `${String(amt.value)}|${amt.currency}|${amt.context.toLowerCase()}`;
      if (!amountMap.has(k)) amountMap.set(k, amt);
    }
    for (const dt of p.dates) {
      const k = `${dt.date}|${dt.context.toLowerCase()}`;
      if (!dateMap.has(k)) dateMap.set(k, dt);
    }
    for (const kw of p.keywords) {
      const lower = kw.toLowerCase();
      if (!keywordMap.has(lower)) keywordMap.set(lower, kw);
    }
  }

  return {
    entities: {
      organizations: Array.from(orgSet).slice(0, 25),
      people: Array.from(peopleSet).slice(0, 25),
    },
    amounts: Array.from(amountMap.values()).slice(0, 30),
    dates: Array.from(dateMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 25),
    keywords: Array.from(keywordMap.values()).slice(0, 20),
  };
}

export async function analyzeDocument(
  env: WorkerEnv,
  req: AnalyzeRequest,
  custom: CustomKeyOptions,
  fetchImpl: typeof fetch = fetch,
): Promise<{ result: PdfInsight; meta: ProcessingMeta }> {
  const usedByok = custom.apiKey !== null && custom.apiKey.trim() !== '';
  const route = resolveProviderRoute(env, custom);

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

  const batchSize = route.chunkModels.length;
  const partials: PdfInsight[] = [];
  for (let start = 0; start < chunks.length; start += batchSize) {
    const batch = chunks.slice(start, start + batchSize);
    const batchResults = await Promise.all(
      batch.map((chunk, offset) => {
        const idx = start + offset;
        const model = route.chunkModels[offset] ?? route.primaryModel;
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
    partials.push(...batchResults);
  }

  const mergedArrays = mergeDeterministicArrays(partials);
  const compactSynthesisInput = partials.map((p, idx) => ({
    chunk: idx + 1,
    document: p.document,
    summary: p.summary,
    keyPoints: p.keyPoints,
    amounts: p.amounts.slice(0, 8),
  }));

  const mergePrompt = `Połącz poniższe ${String(partials.length)} częściowe podsumowania dokumentu "${req.fileName}" (${String(req.totalPages)} stron) w jeden spójny obiekt JSON (document, summary, keyPoints):\n\n${JSON.stringify(compactSynthesisInput)}`;
  const rawSynth = await callStructuredWithFormatFallback(
    route,
    route.mergeModel,
    MERGE_SYSTEM_PROMPT,
    mergePrompt,
    1_200,
    usedByok,
    fetchImpl,
  );

  // Combine LLM-synthesized narrative + metadata with deterministic deduplicated arrays.
  let mergedPayload: unknown = null;
  try {
    const cleaned = rawSynth
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```(?:json)?\s*([\s\S]*?)\s*```/gi, '$1')
      .trim();
    const obj = JSON.parse(cleaned) as Record<string, unknown>;
    mergedPayload = {
      ...obj,
      ...mergedArrays,
    };
  } catch {
    mergedPayload = {
      document: partials[0]?.document,
      summary: partials.map((p) => p.summary).join(' '),
      keyPoints: partials.flatMap((p) => p.keyPoints).slice(0, 7),
      ...mergedArrays,
    };
  }

  const validated = coerceAndValidateInsight(
    JSON.stringify(mergedPayload),
    req.fileName,
    req.totalPages,
  );
  if (validated.ok) {
    return {
      result: validated.data,
      meta: { ocrPages, chunks: chunks.length, injectionDetected },
    };
  }

  throw new WorkerAppError(
    502,
    'Model AI zwrócił nieprawidłowy format danych po scaleniu fragmentów. Spróbuj ponownie.',
  );
}
