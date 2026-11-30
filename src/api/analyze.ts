import { z } from 'zod';
import {
  AnalyzeRequest,
  AnalyzeResponse,
  AnalyzeResponseSchema,
  CustomProvider,
} from '../lib/schema';
import { analyzeWithLocalModel } from './localModel';

export interface CustomAiConfig {
  apiKey: string;
  provider: CustomProvider;
  model: string;
  localUrl: string;
}

const ErrorBodySchema = z.object({ error: z.string() });
const REQUEST_TIMEOUT_MS = 45_000;

export async function analyzePdfPayload(
  payload: AnalyzeRequest,
  customAi?: CustomAiConfig,
): Promise<AnalyzeResponse> {
  if (customAi && (customAi.provider === 'lmstudio' || customAi.provider === 'ollama-local')) {
    return analyzeWithLocalModel(payload, {
      kind: customAi.provider,
      baseUrl: customAi.localUrl,
      model: customAi.model,
    });
  }

  const apiBase = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
  if (!apiBase) {
    throw new Error('Brak skonfigurowanego adresu backendu (VITE_API_URL).');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmedKey = customAi?.apiKey.trim();
  if (trimmedKey) {
    headers['X-Custom-Api-Key'] = trimmedKey;
    if (customAi && customAi.provider !== 'auto') {
      headers['X-Custom-Provider'] = customAi.provider;
    }
    const trimmedModel = customAi?.model.trim();
    if (trimmedModel) {
      headers['X-Custom-Model'] = trimmedModel;
    }
  }

  try {
    const response = await fetch(`${apiBase}/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsedJson: unknown = null;
    if (rawText) {
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        parsedJson = null;
      }
    }

    if (!response.ok) {
      const apiError = ErrorBodySchema.safeParse(parsedJson);
      if (apiError.success) {
        throw new Error(apiError.data.error);
      }
      throw new Error(
        `Serwer analizy zwrócił błąd (${String(response.status)}). Spróbuj ponownie.`,
      );
    }

    const validated = AnalyzeResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new Error('Odpowiedź AI nie przeszła walidacji schematu po stronie przeglądarki.');
    }
    return validated.data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Przekroczono czas oczekiwania na analizę (45 s). Spróbuj ponownie.');
    }
    if (err instanceof Error) {
      if (err.message === 'Failed to fetch') {
        throw new Error(
          'Nie można połączyć się z serwerem analizy. Sprawdź połączenie i spróbuj ponownie.',
        );
      }
      throw err;
    }
    throw new Error('Wystąpił nieoczekiwany błąd podczas analizy.');
  } finally {
    clearTimeout(timeoutId);
  }
}
