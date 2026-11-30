import { handleWorkerRequest } from '../worker/src/index.js';

declare const process: { env: Record<string, string | undefined> };

export const config = { runtime: 'edge' };

export default function handler(request: Request): Promise<Response> {
  return handleWorkerRequest(request, {
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN ?? 'https://thekogit.github.io',
    ALLOW_LOCALHOST: process.env.ALLOW_LOCALHOST,
  });
}
