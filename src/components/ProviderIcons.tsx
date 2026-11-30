import type { CustomProvider } from '../lib/schema';

export function ProviderIcon({ provider }: { provider: CustomProvider }) {
  switch (provider) {
    case 'auto':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 1.5 9.8 6.2 14.5 8l-4.7 1.8L8 14.5 6.2 9.8 1.5 8l4.7-1.8L8 1.5Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'groq':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.6" stroke="#f55036" strokeWidth="1.7" />
          <path d="M8 8h4.2v3.2" stroke="#f55036" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'openai':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.3" />
          <path
            d="M8 1.8v2.6M8 11.6v2.6M2.6 4.9l2.3 1.3M11.1 9.8l2.3 1.3M13.4 4.9l-2.3 1.3M4.9 9.8l-2.3 1.3"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'gemini':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 1.2C8.7 5.2 10.8 7.3 14.8 8c-4 .7-6.1 2.8-6.8 6.8-.7-4-2.8-6.1-6.8-6.8 4-.7 6.1-2.8 6.8-6.8Z"
            fill="#4285F4"
          />
        </svg>
      );
    case 'anthropic':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M4.2 13 7.4 3h1.3L11.8 13M5.4 9.7h5.2"
            stroke="#d97757"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'openrouter':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="3.2" cy="8" r="1.6" fill="#6366f1" />
          <circle cx="12.5" cy="3.8" r="1.6" fill="#6366f1" />
          <circle cx="12.5" cy="12.2" r="1.6" fill="#6366f1" />
          <path
            d="M4.8 7.6 10.9 4.2M4.8 8.4l6.1 3.4"
            stroke="#6366f1"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'mistral':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="3" width="3" height="2.4" fill="#f59e0b" />
          <rect x="11" y="3" width="3" height="2.4" fill="#f59e0b" />
          <rect x="2" y="6.8" width="12" height="2.4" fill="#f97316" />
          <rect x="2" y="10.6" width="3" height="2.4" fill="#ef4444" />
          <rect x="6.5" y="10.6" width="3" height="2.4" fill="#ef4444" />
          <rect x="11" y="10.6" width="3" height="2.4" fill="#ef4444" />
        </svg>
      );
    case 'deepseek':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M2.5 9.2c1.2-3.4 5-5 8.5-3.8 1.5.5 2.5 1.7 2.8 3.2-1.8 2.6-5.6 3.7-8.8 2.6-1.1-.4-1.9-1.1-2.5-2Z"
            stroke="#3b82f6"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="10.4" cy="7.4" r="1" fill="#3b82f6" />
        </svg>
      );
    case 'xai':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'ollama':
    case 'ollama-local':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M5 3.8V6.2c-1.1.7-1.8 1.8-1.8 3.2 0 2.3 2.1 4.1 4.8 4.1s4.8-1.8 4.8-4.1c0-1.4-.7-2.5-1.8-3.2V3.8l-1.5 1.5H6.5L5 3.8Z"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <circle cx="6.4" cy="8.8" r="0.9" fill="currentColor" />
          <circle cx="9.6" cy="8.8" r="0.9" fill="currentColor" />
        </svg>
      );
    case 'lmstudio':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect
            x="2.2"
            y="2.2"
            width="11.6"
            height="11.6"
            rx="2.6"
            stroke="#8b5cf6"
            strokeWidth="1.4"
          />
          <path
            d="M5.2 5.2v5.6h2.3M9.5 10.8V5.2l1.8 2.6 1.8-2.6v5.6"
            stroke="#8b5cf6"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
