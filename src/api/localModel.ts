import { chunkPages, detectPromptInjection, PageText } from '../lib/chunker';
import { coerceAndValidateInsight } from '../lib/coerce';
import { EXTRACTION_SYSTEM_PROMPT, OCR_SYSTEM_PROMPT } from '../lib/prompts';
import { AnalyzeRequest, AnalyzeResponse } from '../lib/schema';

export type LocalProviderKind = 'lmstudio' | 'ollama-local';

export interface LocalModelConfig {
  kind: LocalProviderKind;
  baseUrl: string;
  model: string;
}

const DEFAULT_URLS: Record<LocalProviderKind, string> = {
  lmstudio: 'http://127.0.0.1:1234',
  'ollama-local': 'http://127.0.0.1:11434',
};

const DEV_PROXY_PREFIX: Record<LocalProviderKind, string> = {
  lmstudio: '/local-lmstudio',
  'ollama-local': '/local-ollama',
};

export function getDefaultLocalUrl(kind: LocalProviderKind): string {
  return DEFAULT_URLS[kind];
}

export function validateLocalBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Nieprawidłowy adres lokalnego serwera (wymagany http://127.0.0.1:PORT).');
  }

  const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'http:' || !isLocalHost || parsed.username || parsed.password) {
    throw new Error(
      'Ze względów bezpieczeństwa lokalny model może działać wyłącznie pod http://127.0.0.1 lub http://localhost.',
    );
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Adres serwera lokalnego nie może zawierać parametrów zapytania.');
  }

  return `${parsed.protocol}//${parsed.host}`;
}

async function fetchLocalWithDevFallback(
  baseUrl: string,
  kind: LocalProviderKind,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetch(`${baseUrl}${path}`, init);
  } catch (err) {
    if (err instanceof TypeError && import.meta.env.DEV) {
      return fetch(`${DEV_PROXY_PREFIX[kind]}${path}`, init);
    }
    throw err;
  }
}

function mapLocalNetworkError(err: unknown, kind: LocalProviderKind): Error {
  if (err instanceof TypeError) {
    const tip =
      kind === 'lmstudio'
        ? 'Włącz opcję "Enable CORS" w LM Studio (Developer → Local Server) i upewnij się, że serwer działa.'
        : 'Upewnij się, że Ollama działa lokalnie z ustawionym OLLAMA_ORIGINS=*.';
    // Chrome 142+ blocks public sites from reaching localhost until the user grants "Local network access".
    const browserTip =
      'Jeśli serwer działa, zezwól tej stronie na „Dostęp do sieci lokalnej” (ikona kłódki przy adresie → Ustawienia witryny) i odśwież stronę. Brave/Safari mogą blokować takie połączenia całkowicie.';
    return new Error(`Nie udało się połączyć z lokalnym modelem. ${tip} ${browserTip}`);
  }
  if (err instanceof Error) return err;
  return new Error('Nieoczekiwany błąd komunikacji z modelem lokalnym.');
}

interface ModelsListResponse {
  data?: Array<{ id?: string }>;
}

export async function fetchLocalModels(
  rawBaseUrl: string,
  kind: LocalProviderKind,
): Promise<string[]> {
  const baseUrl = validateLocalBaseUrl(rawBaseUrl);
  try {
    const resp = await fetchLocalWithDevFallback(baseUrl, kind, '/v1/models', {
      signal: AbortSignal.timeout(5_000),
    });
    if (!resp.ok) {
      throw new Error(`Serwer lokalny zwrócił błąd (${String(resp.status)}).`);
    }
    const json = (await resp.json()) as ModelsListResponse;
    return (json.data ?? [])
      .map((item) => item.id?.trim() ?? '')
      .filter((id) => id.length > 0 && !/embed/i.test(id));
  } catch (err) {
    throw mapLocalNetworkError(err, kind);
  }
}

interface ChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

async function callLocalChat(
  baseUrl: string,
  kind: LocalProviderKind,
  body: Record<string, unknown>,
): Promise<string> {
  const resp = await fetchLocalWithDevFallback(baseUrl, kind, '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!resp.ok) {
    throw new Error(`Lokalny model zwrócił błąd (${String(resp.status)}).`);
  }
  const json = (await resp.json()) as ChatResponse;
  const content = json.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('Lokalny model zwrócił pustą odpowiedź.');
  }
  return content;
}

export async function analyzeWithLocalModel(
  payload: AnalyzeRequest,
  config: LocalModelConfig,
): Promise<AnalyzeResponse> {
  const baseUrl = validateLocalBaseUrl(config.baseUrl);
  const model = config.model.trim();
  if (!model) {
    throw new Error('Wybierz lub wpisz nazwę lokalnego modelu przed analizą.');
  }

  try {
    const pageMap = new Map<number, string>(payload.pages.map((p) => [p.page, p.text]));
    const ocrPages: number[] = [];

    for (const img of payload.ocrImages) {
      try {
        const ocrText = await callLocalChat(baseUrl, config.kind, {
          model,
          temperature: 0,
          max_tokens: 1800,
          messages: [
            { role: 'system', content: OCR_SYSTEM_PROMPT },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `Przepisz dokładnie treść zeskanowanej strony nr ${String(img.page)} dokumentu "${payload.fileName}".`,
                },
                { type: 'image_url', image_url: { url: img.dataUrl } },
              ],
            },
          ],
        });
        if (ocrText) {
          const prev = pageMap.get(img.page)?.trim() ?? '';
          pageMap.set(img.page, prev ? `${prev}\n${ocrText}` : ocrText);
          ocrPages.push(img.page);
        }
      } catch {
        // Local text-only 4B models cannot process image_url payloads; keep text pages working cleanly.
      }
    }

    const pages: PageText[] = Array.from(pageMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([page, text]) => ({ page, text }));

    const injectionDetected = pages.some((p) => detectPromptInjection(p.text));
    const chunks = chunkPages(pages, 26_000);
    if (chunks.length === 0) {
      throw new Error('Dokument nie zawiera tekstu możliwego do analizy.');
    }

    const combinedText = chunks.join('\n\n');
    const userPrompt = `Przeanalizuj poniższy dokument PDF ("${payload.fileName}", liczba stron: ${String(payload.totalPages)}).\n\n<document_data>\n${combinedText}\n</document_data>`;

    const firstRaw = await callLocalChat(baseUrl, config.kind, {
      model,
      temperature: 0.1,
      max_tokens: 4_096,
      messages: [
        { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    });
    const firstCheck = coerceAndValidateInsight(firstRaw, payload.fileName, payload.totalPages);
    if (firstCheck.ok) {
      return {
        result: firstCheck.data,
        meta: { ocrPages, chunks: chunks.length, injectionDetected },
      };
    }

    const retryPrompt = `${userPrompt}\n\nPoprzednia odpowiedź nie przeszła walidacji schematu (${firstCheck.error}). Zwróć wyłącznie surowy obiekt JSON.`;
    const secondRaw = await callLocalChat(baseUrl, config.kind, {
      model,
      temperature: 0.1,
      max_tokens: 4_096,
      messages: [
        { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
        { role: 'user', content: retryPrompt },
      ],
    });
    const secondCheck = coerceAndValidateInsight(secondRaw, payload.fileName, payload.totalPages);
    if (secondCheck.ok) {
      return {
        result: secondCheck.data,
        meta: { ocrPages, chunks: chunks.length, injectionDetected },
      };
    }

    throw new Error('Lokalny model zwrócił nieprawidłowy format JSON po ponownej próbie.');
  } catch (err) {
    throw mapLocalNetworkError(err, config.kind);
  }
}
