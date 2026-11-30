import { AnalyzeRequestSchema } from '../../src/lib/schema.js';
import { analyzeDocument, redactSecrets, WorkerAppError, WorkerEnv } from './groq.js';

const MAX_BODY_BYTES = 4_500_000;
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 8;
const MAX_RATE_MAP_ENTRIES = 1_000;

// shortcut: per-isolate in-memory rate limit resets on cold eviction, upgrade to Cloudflare Rate Limiting binding for multi-region abuse
const ipRequests = new Map<string, number[]>();

const LOCALHOST_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

function isOriginAllowed(origin: string | null, env: WorkerEnv): boolean {
  if (!origin) return false;
  if (origin === env.ALLOWED_ORIGIN) return true;
  if (env.ALLOW_LOCALHOST === 'true' && LOCALHOST_ORIGINS.has(origin)) return true;
  return false;
}

function buildSecurityHeaders(origin: string | null, allowed: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  if (allowed && origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      'Content-Type, X-Custom-Api-Key, X-Custom-Provider, X-Custom-Model';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function jsonResponse(
  status: number,
  body: unknown,
  origin: string | null,
  allowedOrigin: boolean,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildSecurityHeaders(origin, allowedOrigin),
  });
}

function checkRateLimit(ip: string, now: number): boolean {
  if (ipRequests.size >= MAX_RATE_MAP_ENTRIES) {
    for (const [key, timestamps] of ipRequests.entries()) {
      const fresh = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) ipRequests.delete(key);
      else ipRequests.set(key, fresh);
    }
    if (ipRequests.size >= MAX_RATE_MAP_ENTRIES) {
      ipRequests.clear();
    }
  }

  const recent = (ipRequests.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
    ipRequests.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipRequests.set(ip, recent);
  return true;
}

export function resetRateLimitForTests(): void {
  ipRequests.clear();
}

export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const allowedOrigin = isOriginAllowed(origin, env);

  if (request.method === 'OPTIONS') {
    if (!allowedOrigin) {
      return jsonResponse(403, { error: 'Niedozwolone źródło żądania (CORS).' }, origin, false);
    }
    return new Response(null, {
      status: 204,
      headers: buildSecurityHeaders(origin, true),
    });
  }

  if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/api/health')) {
    return jsonResponse(200, { status: 'ok' }, origin, allowedOrigin);
  }

  if (
    request.method !== 'POST' ||
    (url.pathname !== '/analyze' && url.pathname !== '/api/analyze')
  ) {
    return jsonResponse(404, { error: 'Nie znaleziono punktu końcowego.' }, origin, allowedOrigin);
  }

  if (!allowedOrigin) {
    return jsonResponse(403, { error: 'Niedozwolone źródło żądania (CORS).' }, origin, false);
  }

  const clientIp = request.headers.get('CF-Connecting-IP') ?? 'local';
  if (!checkRateLimit(clientIp, Date.now())) {
    return jsonResponse(
      429,
      { error: 'Przekroczono limit zapytań. Odczekaj chwilę i spróbuj ponownie.' },
      origin,
      true,
    );
  }

  const declaredLength = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return jsonResponse(413, { error: 'Przekroczono dopuszczalny rozmiar danych.' }, origin, true);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse(413, { error: 'Przekroczono dopuszczalny rozmiar danych.' }, origin, true);
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return jsonResponse(400, { error: 'Nieprawidłowy format JSON żądania.' }, origin, true);
  }

  const validatedReq = AnalyzeRequestSchema.safeParse(parsedBody);
  if (!validatedReq.success) {
    return jsonResponse(400, { error: 'Nieprawidłowe dane wejściowe dokumentu.' }, origin, true);
  }

  const customApiKey = request.headers.get('X-Custom-Api-Key');
  const customProvider = request.headers.get('X-Custom-Provider');
  const customModel = request.headers.get('X-Custom-Model');

  try {
    const response = await analyzeDocument(
      env,
      validatedReq.data,
      { apiKey: customApiKey, provider: customProvider, model: customModel },
      fetchImpl,
    );
    return jsonResponse(200, response, origin, true);
  } catch (err) {
    if (err instanceof WorkerAppError) {
      return jsonResponse(
        err.status,
        { error: redactSecrets(err.message, customApiKey ?? undefined) },
        origin,
        true,
      );
    }
    return jsonResponse(
      500,
      { error: 'Wystąpił nieoczekiwany błąd podczas analizy dokumentu.' },
      origin,
      true,
    );
  }
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
};
