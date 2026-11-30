import { useEffect, useId, useRef, useState } from 'react';
import type { CustomAiConfig } from '../api/analyze';
import type { CustomProvider } from '../lib/schema';

interface ApiKeyControlProps {
  config: CustomAiConfig;
  onChangeConfig: (next: CustomAiConfig) => void;
}

const PROVIDER_OPTIONS: Array<{ value: CustomProvider; label: string }> = [
  { value: 'auto', label: 'Auto (wykryj z klucza)' },
  { value: 'groq', label: 'Groq' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'anthropic', label: 'Anthropic Claude' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'mistral', label: 'Mistral' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'xai', label: 'xAI (Grok)' },
  { value: 'ollama', label: 'Ollama Cloud' },
];

const PROVIDER_LABELS: Record<Exclude<CustomProvider, 'auto'>, string> = {
  groq: 'Groq',
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Claude',
  openrouter: 'OpenRouter',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  xai: 'xAI',
  ollama: 'Ollama',
};

function inferProviderLabel(config: CustomAiConfig): string | null {
  const key = config.apiKey.trim();
  if (!key) return null;
  if (config.provider !== 'auto') return PROVIDER_LABELS[config.provider];
  if (key.startsWith('gsk_')) return 'Groq';
  if (key.startsWith('sk-ant-')) return 'Claude';
  if (key.startsWith('sk-or-')) return 'OpenRouter';
  if (key.startsWith('AIza')) return 'Gemini';
  if (key.startsWith('xai-')) return 'xAI';
  if (key.startsWith('sk-')) return 'OpenAI';
  return 'Własny';
}

function hasDetectablePrefix(key: string): boolean {
  return /^(gsk_|sk-|AIza|xai-)/.test(key);
}

export function ApiKeyControl({ config, onChangeConfig }: ApiKeyControlProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpPinned, setHelpPinned] = useState(false);
  const [draftKey, setDraftKey] = useState(config.apiKey);
  const [draftProvider, setDraftProvider] = useState<CustomProvider>(config.provider);
  const [draftModel, setDraftModel] = useState(config.model);
  const [validationError, setValidationError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const editorId = useId();

  useEffect(() => {
    setDraftKey(config.apiKey);
    setDraftProvider(config.provider);
    setDraftModel(config.model);
  }, [config]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setEditorOpen(false);
        setHelpOpen(false);
        setHelpPinned(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditorOpen(false);
        setHelpOpen(false);
        setHelpPinned(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const activeProvider = inferProviderLabel(config);

  const handleApply = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const trimmedKey = draftKey.trim();
    const trimmedModel = draftModel.trim();

    if (!trimmedKey) {
      onChangeConfig({ apiKey: '', provider: 'auto', model: '' });
      setValidationError(null);
      setEditorOpen(false);
      return;
    }

    if (!/^[A-Za-z0-9._:-]{16,300}$/.test(trimmedKey)) {
      setValidationError('Nieprawidłowy format klucza API (min. 16 znaków, bez spacji).');
      return;
    }

    if (draftProvider === 'auto' && !hasDetectablePrefix(trimmedKey)) {
      setValidationError(
        'Wybierz dostawcę z listy powyżej (ten klucz nie ma rozpoznawalnego prefiksu).',
      );
      return;
    }

    if (trimmedModel && !/^[A-Za-z0-9._:/-]{2,80}$/.test(trimmedModel)) {
      setValidationError('Nieprawidłowa nazwa modelu AI.');
      return;
    }

    onChangeConfig({ apiKey: trimmedKey, provider: draftProvider, model: trimmedModel });
    setValidationError(null);
    setEditorOpen(false);
  };

  const handleClear = () => {
    setDraftKey('');
    setDraftProvider('auto');
    setDraftModel('');
    onChangeConfig({ apiKey: '', provider: 'auto', model: '' });
    setValidationError(null);
    setEditorOpen(false);
  };

  return (
    <div className="api-key-group" ref={rootRef}>
      <button
        type="button"
        className={`api-key-pill ${activeProvider ? 'api-key-pill--active' : ''}`}
        aria-expanded={editorOpen}
        aria-controls={editorId}
        onClick={() => {
          setEditorOpen((prev) => !prev);
          setHelpOpen(false);
          setHelpPinned(false);
        }}
      >
        <span className={`status-dot ${activeProvider ? 'status-dot--active' : ''}`} />
        <span className="api-key-label-text">
          {activeProvider ? `${activeProvider} · własny` : 'Własny klucz API'}
        </span>
        {!activeProvider && <span className="sr-only">Skonfiguruj własny klucz API</span>}
      </button>

      <div
        className="help-trigger-wrap"
        onMouseEnter={() => {
          setHelpOpen(true);
        }}
        onMouseLeave={() => {
          if (!helpPinned) setHelpOpen(false);
        }}
      >
        <button
          type="button"
          className="help-btn"
          aria-label="Informacje o własnym kluczu API"
          aria-expanded={helpOpen}
          aria-controls={helpId}
          onFocus={() => {
            setHelpOpen(true);
          }}
          onBlur={(e) => {
            if (!helpPinned && !e.currentTarget.parentElement?.contains(e.relatedTarget)) {
              setHelpOpen(false);
            }
          }}
          onClick={() => {
            setHelpPinned((prev) => {
              const next = !prev;
              setHelpOpen(next);
              return next;
            });
            setEditorOpen(false);
          }}
        >
          ?
        </button>

        {helpOpen && (
          <div id={helpId} role="tooltip" className="popover-panel">
            <p className="popover-title">Jak działa własny klucz API?</p>
            <ul className="popover-list">
              <li>
                <strong>Domyślnie bez konfiguracji:</strong> aplikacja od razu korzysta z darmowego
                klucza demo po stronie serwera.
              </li>
              <li>
                <strong>Dowolny dostawca AI:</strong> możesz podać własny klucz{' '}
                <strong>Groq, OpenAI, Gemini, Claude, OpenRouter, Mistral, DeepSeek, xAI</strong>{' '}
                lub <strong>Ollama Cloud</strong> oraz opcjonalnie własny model.
              </li>
              <li>
                <strong>Bezpieczeństwo:</strong> klucz istnieje wyłącznie w pamięci RAM otwartej
                karty (znika po odświeżeniu, nigdy nie trafia do <code>localStorage</code>) i jest
                przesyłany szyfrowanym nagłówkiem HTTPS przez bezstanowe proxy Cloudflare Worker.
              </li>
            </ul>
          </div>
        )}
      </div>

      {editorOpen && (
        <form id={editorId} className="popover-panel byok-form" onSubmit={handleApply}>
          <p className="popover-title">Własny klucz API (opcjonalnie)</p>

          <label className="sr-only" htmlFor={`${editorId}-provider`}>
            Dostawca AI
          </label>
          <select
            id={`${editorId}-provider`}
            className="key-select"
            value={draftProvider}
            onChange={(e) => {
              setDraftProvider(e.target.value as CustomProvider);
              setValidationError(null);
            }}
          >
            {PROVIDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <input
            type="password"
            className="key-input"
            value={draftKey}
            onChange={(e) => {
              setDraftKey(e.target.value);
              setValidationError(null);
            }}
            placeholder="Wklej klucz API (gsk_..., sk-..., AIza...)"
            autoComplete="off"
            spellCheck={false}
            data-1p-ignore="true"
            data-lpignore="true"
            aria-label="Klucz API wybranego dostawcy"
          />

          <input
            type="text"
            className="key-input"
            value={draftModel}
            onChange={(e) => {
              setDraftModel(e.target.value);
              setValidationError(null);
            }}
            placeholder="Model (opcjonalnie, np. gpt-4o-mini)"
            autoComplete="off"
            spellCheck={false}
            aria-label="Opcjonalna nazwa modelu AI"
          />

          <p className={`key-hint ${validationError ? 'key-hint--error' : ''}`}>
            {validationError ??
              'Klucz działa wyłącznie w pamięci RAM tej karty i nigdy nie jest zapisywany na dysku.'}
          </p>
          <div className="key-actions">
            <button type="submit" className="btn-primary">
              Zastosuj
            </button>
            {config.apiKey && (
              <button type="button" className="btn-secondary" onClick={handleClear}>
                Wyczyść
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
