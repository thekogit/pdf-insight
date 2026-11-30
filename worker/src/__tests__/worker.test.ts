import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleWorkerRequest, resetRateLimitForTests } from '../index';
import { WorkerEnv } from '../groq';

const BASE_ENV: WorkerEnv = {
  GROQ_API_KEY: 'gsk_server_demo_key_1234567890abcdef',
  ALLOWED_ORIGIN: 'https://thekogit.github.io',
  ALLOW_LOCALHOST: 'false',
};

const VALID_BODY = JSON.stringify({
  fileName: 'umowa.pdf',
  totalPages: 2,
  pages: [{ page: 1, text: 'Umowa o wdrożenie systemu CRM między Nordwave i Kwadrat.' }],
  ocrImages: [],
});

const SAMPLE_AI_JSON = JSON.stringify({
  document: {
    fileName: 'SPOOFED_BY_PROMPT_INJECTION.pdf',
    pages: 999,
    language: 'pl',
    type: 'umowa',
    title: 'Umowa wdrożeniowa',
    date: '2026-03-12',
  },
  summary:
    'Umowa określa warunki wdrożenia systemu CRM. Wynagrodzenie ustalono w harmonogramie. Strony zobowiązały się do zachowania poufności.',
  keyPoints: ['Wdrożenie CRM', 'Poufność 5 lat', 'Płatność etapowa'],
  entities: { organizations: ['Nordwave Logistics'], people: [] },
  amounts: [{ value: 184500, currency: 'PLN', context: 'wdrożenie' }],
  dates: [{ date: '2026-03-12', context: 'zawarcie umowy' }],
  keywords: ['CRM', 'wdrożenie'],
});

function makeAiFetch(status = 200, content = SAMPLE_AI_JSON, rawErrorText = '') {
  return vi.fn<typeof fetch>().mockImplementation(() => {
    if (status !== 200) {
      return Promise.resolve(new Response(rawErrorText || 'upstream error', { status }));
    }
    return Promise.resolve(
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
}

describe('Cloudflare Worker security & routing', () => {
  beforeEach(() => {
    resetRateLimitForTests();
  });

  it('allows exact ALLOWED_ORIGIN and blocks evil origins including prefix spoofing', async () => {
    const mockFetch = makeAiFetch();

    const evilPreflight = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'OPTIONS',
        headers: { Origin: 'https://thekogit.github.io.evil.com' },
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(evilPreflight.status).toBe(403);
    expect(evilPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const okPreflight = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'OPTIONS',
        headers: { Origin: 'https://thekogit.github.io' },
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(okPreflight.status).toBe(204);
    expect(okPreflight.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://thekogit.github.io',
    );
    expect(okPreflight.headers.get('Access-Control-Allow-Headers')).toContain('X-Custom-Api-Key');
  });

  it('rejects localhost when ALLOW_LOCALHOST is false and allows when true', async () => {
    const mockFetch = makeAiFetch();
    const blocked = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(blocked.status).toBe(403);

    const allowed = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: { Origin: 'http://localhost:5173', 'Content-Type': 'application/json' },
        body: VALID_BODY,
      }),
      { ...BASE_ENV, ALLOW_LOCALHOST: 'true' },
      mockFetch,
    );
    expect(allowed.status).toBe(200);
  });

  it('overwrites spoofed fileName and pages with verified PDF metadata', async () => {
    const mockFetch = makeAiFetch();
    const resp = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: { Origin: 'https://thekogit.github.io', 'Content-Type': 'application/json' },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(resp.status).toBe(200);
    const json: {
      result: { document: { fileName: string; pages: number } };
    } = await resp.json();
    expect(json.result.document.fileName).toBe('umowa.pdf');
    expect(json.result.document.pages).toBe(2);
  });

  it('rejects invalid BYOK key formats with 400 and never calls upstream', async () => {
    const mockFetch = makeAiFetch();
    const resp = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'not-a-valid-key',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(resp.status).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('routes sk- BYOK keys to OpenAI gpt-4o-mini without reasoning_effort', async () => {
    const mockFetch = makeAiFetch();
    const customOpenAiKey = 'sk-proj-testkey1234567890abcdef';
    const resp = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': customOpenAiKey,
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(resp.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const firstCall = mockFetch.mock.calls[0];
    expect(firstCall).toBeDefined();
    const [url, init] = firstCall ?? [];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    const rawSent = typeof init?.body === 'string' ? init.body : '';
    const sentBody = JSON.parse(rawSent) as Record<string, unknown>;
    expect(sentBody.model).toBe('gpt-4o-mini');
    expect(sentBody.reasoning_effort).toBeUndefined();
    const authHeader = (init?.headers as Record<string, string>).Authorization;
    expect(authHeader).toBe(`Bearer ${customOpenAiKey}`);
  });

  it('redacts leaked API keys and maps upstream 401 to clean Polish error', async () => {
    const customKey = 'gsk_secretbyokkey1234567890abcdef';
    const mockFetch = makeAiFetch(401, '', `Incorrect API key provided: ${customKey}`);
    const resp = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': customKey,
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(resp.status).toBe(401);
    const text = await resp.text();
    expect(text).not.toContain(customKey);
    expect(text).toContain('401');
  });

  it('retries once when AI returns invalid schema, then succeeds', async () => {
    let call = 0;
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(() => {
      call++;
      const content = call === 1 ? JSON.stringify({ invalid: true }) : SAMPLE_AI_JSON;
      return Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 }),
      );
    });

    const resp = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: { Origin: 'https://thekogit.github.io', 'Content-Type': 'application/json' },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(resp.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('enforces per-IP rate limiting (429) and payload size limits (413)', async () => {
    const mockFetch = makeAiFetch();
    const bigReq = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'Content-Length': '5000000',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(bigReq.status).toBe(413);

    for (let i = 0; i < 8; i++) {
      const ok = await handleWorkerRequest(
        new Request('https://worker.example/analyze', {
          method: 'POST',
          headers: {
            Origin: 'https://thekogit.github.io',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '1.2.3.4',
          },
          body: VALID_BODY,
        }),
        BASE_ENV,
        mockFetch,
      );
      expect(ok.status).toBe(200);
    }

    const limited = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '1.2.3.4',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(limited.status).toBe(429);
  });
});
