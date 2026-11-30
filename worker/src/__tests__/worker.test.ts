import { beforeEach, describe, expect, it, vi } from 'vitest';
import { coerceAndValidateInsight } from '../../../src/lib/coerce';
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

describe('Cloudflare Worker security & multi-provider BYOK routing', () => {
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
    expect(okPreflight.headers.get('Access-Control-Allow-Headers')).toContain('X-Custom-Provider');
    expect(okPreflight.headers.get('Access-Control-Allow-Headers')).toContain('X-Custom-Model');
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
    const json: { result: { document: { fileName: string; pages: number } } } = await resp.json();
    expect(json.result.document.fileName).toBe('umowa.pdf');
    expect(json.result.document.pages).toBe(2);
  });

  it('rejects invalid BYOK key formats, unprefixed auto keys, and invalid providers with 400', async () => {
    const mockFetch = makeAiFetch();

    const badFormat = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'bad key with spaces',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(badFormat.status).toBe(400);

    const unknownPrefixAuto = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'unprefixed_custom_key_123456',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(unknownPrefixAuto.status).toBe(400);

    const badProvider = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'unprefixed_custom_key_123456',
          'X-Custom-Provider': 'https://evil.example',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mockFetch,
    );
    expect(badProvider.status).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('routes sk- OpenAI, AIza Gemini, sk-ant- Anthropic, and explicit Mistral keys cleanly', async () => {
    const openaiFetch = makeAiFetch();
    const r1 = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'sk-proj-testkey1234567890abcdef',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      openaiFetch,
    );
    expect(r1.status).toBe(200);
    const [u1, i1] = openaiFetch.mock.calls[0] ?? [];
    expect(u1).toBe('https://api.openai.com/v1/chat/completions');
    expect(JSON.parse(typeof i1?.body === 'string' ? i1.body : '{}')).not.toHaveProperty(
      'reasoning_effort',
    );

    const geminiFetch = makeAiFetch();
    const r2 = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'AIzaSyTestKey1234567890abcdef',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      geminiFetch,
    );
    expect(r2.status).toBe(200);
    expect(geminiFetch.mock.calls[0]?.[0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );

    const mistralFetch = makeAiFetch();
    const r3 = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': 'mistral_plain_key_1234567890',
          'X-Custom-Provider': 'mistral',
          'X-Custom-Model': 'mistral-small-latest',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      mistralFetch,
    );
    expect(r3.status).toBe(200);
    expect(mistralFetch.mock.calls[0]?.[0]).toBe('https://api.mistral.ai/v1/chat/completions');
    const sentMistral = JSON.parse(
      typeof mistralFetch.mock.calls[0]?.[1]?.body === 'string'
        ? mistralFetch.mock.calls[0][1].body
        : '{}',
    ) as { model?: string };
    expect(sentMistral.model).toBe('mistral-small-latest');
  });

  it('redacts leaked API keys on 401 and maps insufficient credits to 402', async () => {
    const customKey = 'unprefixed_secret_key_abcdef12345';
    const fetch401 = makeAiFetch(401, '', `Invalid key: ${customKey}`);
    const r401 = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': customKey,
          'X-Custom-Provider': 'mistral',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      fetch401,
    );
    expect(r401.status).toBe(401);
    expect(await r401.text()).not.toContain(customKey);

    const fetch402 = makeAiFetch(400, '', '{"error":{"message":"Add usage credits or subscribe"}}');
    const r402 = await handleWorkerRequest(
      new Request('https://worker.example/analyze', {
        method: 'POST',
        headers: {
          Origin: 'https://thekogit.github.io',
          'Content-Type': 'application/json',
          'X-Custom-Api-Key': customKey,
          'X-Custom-Provider': 'ollama',
        },
        body: VALID_BODY,
      }),
      BASE_ENV,
      fetch402,
    );
    expect(r402.status).toBe(402);
  });

  it('automatically downgrades HTTP 400 strict format rejection to plain JSON prompt', async () => {
    let calls = 0;
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(() => {
      calls++;
      if (calls === 1) {
        return Promise.resolve(
          new Response('{"error":"response_format not supported"}', { status: 400 }),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { content: SAMPLE_AI_JSON } }] }), {
          status: 200,
        }),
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
    const secondPayload = JSON.parse(
      typeof mockFetch.mock.calls[1]?.[1]?.body === 'string'
        ? mockFetch.mock.calls[1][1].body
        : '{}',
    ) as Record<string, unknown>;
    expect(secondPayload.response_format).toBeUndefined();
    expect(secondPayload.reasoning_effort).toBeUndefined();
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

describe('small-model JSON coercion', () => {
  it('repairs noisy small-model output without inventing missing facts', () => {
    const noisy = `<think>Thinking about contract...</think>
Here is the JSON:
\`\`\`json
{
  "document": {
    "language": "Polish",
    "type": "contract",
    "title": "Umowa ramowa",
    "date": "12.03.2026",
  },
  "summary": "Umowa obejmuje wdrożenie systemu CRM oraz utrzymanie przez okres 24 miesięcy.",
  "keyPoints": ["Wdrożenie za 184 500 zł", ""],
  "entities": { "organizations": ["Nordwave sp. z o.o."], "people": [] },
  "amounts": [
    { "value": "184 500,00 zł", "currency": "zł", "context": "wdrożenie" },
    { "value": "abc", "currency": "PLN", "context": "invalid" }
  ],
  "dates": [
    { "date": "29.03.2026", "context": "termin płatności" },
    { "date": "I kwartał 2027", "context": "nieprecyzyjna data" }
  ],
  "keywords": ["CRM", "CRM", ""],
  "notes": "extra field from small model"
}
\`\`\`
Hope this helps!`;

    const res = coerceAndValidateInsight(noisy, 'test.pdf', 12);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.document.fileName).toBe('test.pdf');
    expect(res.data.document.pages).toBe(12);
    expect(res.data.document.language).toBe('pl');
    expect(res.data.document.type).toBe('umowa');
    expect(res.data.document.date).toBe('2026-03-12');
    expect(res.data.amounts).toEqual([{ value: 184500, currency: 'PLN', context: 'wdrożenie' }]);
    expect(res.data.dates).toEqual([{ date: '2026-03-29', context: 'termin płatności' }]);
    expect(res.data.keywords).toEqual(['CRM']);
    expect(res.data).not.toHaveProperty('notes');
  });
});
