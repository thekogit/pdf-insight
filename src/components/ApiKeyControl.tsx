import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { CustomAiConfig } from '../api/analyze';
import { fetchLocalModels, getDefaultLocalUrl, LocalProviderKind } from '../api/localModel';
import type { CustomProvider } from '../lib/schema';
import { ProviderIcon } from './ProviderIcons';

interface ApiKeyControlProps {
  config: CustomAiConfig;
  onChangeConfig: (next: CustomAiConfig) => void;
}

const CLOUD_PROVIDERS: Array<{ value: CustomProvider; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'groq', label: 'Groq' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'anthropic', label: 'Claude' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'mistral', label: 'Mistral' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'xai', label: 'xAI' },
  { value: 'ollama', label: 'Ollama Cloud' },
];

const LOCAL_PROVIDERS: Array<{ value: LocalProviderKind; label: string }> = [
  { value: 'lmstudio', label: 'LM Studio' },
  { value: 'ollama-local', label: 'Ollama Local' },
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
  ollama: 'Ollama Cloud',
  lmstudio: 'LM Studio',
  'ollama-local': 'Ollama Local',
};

function isLocalProvider(provider: CustomProvider): provider is LocalProviderKind {
  return provider === 'lmstudio' || provider === 'ollama-local';
}

function getActiveBadge(
  config: CustomAiConfig,
): { label: string; provider: CustomProvider } | null {
  if (isLocalProvider(config.provider)) {
    return { label: PROVIDER_LABELS[config.provider], provider: config.provider };
  }
  const key = config.apiKey.trim();
  if (!key) return null;
  if (config.provider !== 'auto') {
    return { label: PROVIDER_LABELS[config.provider], provider: config.provider };
  }
  if (key.startsWith('gsk_')) return { label: 'Groq', provider: 'groq' };
  if (key.startsWith('sk-ant-')) return { label: 'Claude', provider: 'anthropic' };
  if (key.startsWith('sk-or-')) return { label: 'OpenRouter', provider: 'openrouter' };
  if (key.startsWith('AIza')) return { label: 'Gemini', provider: 'gemini' };
  if (key.startsWith('xai-')) return { label: 'xAI', provider: 'xai' };
  if (key.startsWith('sk-')) return { label: 'OpenAI', provider: 'openai' };
  return { label: 'Własny', provider: 'auto' };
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
  const [draftLocalUrl, setDraftLocalUrl] = useState(config.localUrl);

  const [localModels, setLocalModels] = useState<string[]>([]);
  const [detectingLocal, setDetectingLocal] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const editorId = useId();

  useEffect(() => {
    setDraftKey(config.apiKey);
    setDraftProvider(config.provider);
    setDraftModel(config.model);
    setDraftLocalUrl(config.localUrl);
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

  const probeLocal = useCallback(async (urlToProbe: string, kind: LocalProviderKind) => {
    setDetectingLocal(true);
    setValidationError(null);
    try {
      const models = await fetchLocalModels(urlToProbe, kind);
      setLocalModels(models);
      if (models.length === 0) {
        setValidationError('Połączono z serwerem, ale nie wykryto załadowanych modeli czatu.');
      } else {
        setDraftModel((prev) => (prev && models.includes(prev) ? prev : (models[0] ?? '')));
      }
    } catch (err) {
      setLocalModels([]);
      setValidationError(err instanceof Error ? err.message : 'Nie wykryto serwera lokalnego.');
    } finally {
      setDetectingLocal(false);
    }
  }, []);

  const handleSelectProvider = (next: CustomProvider) => {
    setDraftProvider(next);
    setValidationError(null);
    if (isLocalProvider(next)) {
      const nextUrl = getDefaultLocalUrl(next);
      setDraftLocalUrl(nextUrl);
      void probeLocal(nextUrl, next);
    }
  };

  const activeBadge = getActiveBadge(config);

  const handleApply = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const trimmedModel = draftModel.trim();

    if (isLocalProvider(draftProvider)) {
      if (!trimmedModel) {
        setValidationError('Wybierz lub wpisz nazwę lokalnego modelu.');
        return;
      }
      onChangeConfig({
        apiKey: '',
        provider: draftProvider,
        model: trimmedModel,
        localUrl: draftLocalUrl.trim() || getDefaultLocalUrl(draftProvider),
      });
      setValidationError(null);
      setEditorOpen(false);
      return;
    }

    const trimmedKey = draftKey.trim();
    if (!trimmedKey) {
      onChangeConfig({
        apiKey: '',
        provider: 'auto',
        model: '',
        localUrl: 'http://127.0.0.1:1234',
      });
      setValidationError(null);
      setEditorOpen(false);
      return;
    }

    if (!/^[A-Za-z0-9._:-]{16,300}$/.test(trimmedKey)) {
      setValidationError('Nieprawidłowy format klucza API (min. 16 znaków, bez spacji).');
      return;
    }

    if (draftProvider === 'auto' && !hasDetectablePrefix(trimmedKey)) {
      setValidationError('Wybierz dostawcę z ikon powyżej (ten klucz nie ma prefiksu).');
      return;
    }

    if (trimmedModel && !/^[A-Za-z0-9._:/-]{2,80}$/.test(trimmedModel)) {
      setValidationError('Nieprawidłowa nazwa modelu AI.');
      return;
    }

    onChangeConfig({
      apiKey: trimmedKey,
      provider: draftProvider,
      model: trimmedModel,
      localUrl: config.localUrl,
    });
    setValidationError(null);
    setEditorOpen(false);
  };

  const handleClear = () => {
    setDraftKey('');
    setDraftProvider('auto');
    setDraftModel('');
    setLocalModels([]);
    onChangeConfig({ apiKey: '', provider: 'auto', model: '', localUrl: 'http://127.0.0.1:1234' });
    setValidationError(null);
    setEditorOpen(false);
  };

  return (
    <div className="api-key-group" ref={rootRef}>
      <button
        type="button"
        className={`api-key-pill ${activeBadge ? 'api-key-pill--active' : ''}`}
        aria-expanded={editorOpen}
        aria-controls={editorId}
        onClick={() => {
          setEditorOpen((prev) => !prev);
          setHelpOpen(false);
          setHelpPinned(false);
        }}
      >
        {activeBadge ? (
          <ProviderIcon provider={activeBadge.provider} />
        ) : (
          <span className="status-dot" />
        )}
        <span className="api-key-label-text">
          {activeBadge ? `${activeBadge.label} · własny` : 'Własny model / API'}
        </span>
        {!activeBadge && <span className="sr-only">Skonfiguruj własny model lub klucz API</span>}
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
          aria-label="Informacje o własnym kluczu API i modelach lokalnych"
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
            <p className="popover-title">Jak działa własny model lub klucz API?</p>
            <ul className="popover-list">
              <li>
                <strong>Domyślnie bez konfiguracji:</strong> aplikacja od razu korzysta z darmowego
                klucza demo po stronie serwera.
              </li>
              <li>
                <strong>Dowolne API lub model lokalny:</strong> wybierz firmę (Groq, OpenAI, Gemini,
                Claude, OpenRouter, Mistral, DeepSeek, xAI, Ollama) lub połącz się bezpośrednio z
                lokalnym <strong>LM Studio</strong> / <strong>Ollama</strong> na{' '}
                <code>127.0.0.1</code>.
              </li>
              <li>
                <strong>Bezpieczeństwo:</strong> klucze istnieją wyłącznie w pamięci RAM otwartej
                karty (nigdy w <code>localStorage</code>) i trafiają szyfrowanym nagłówkiem HTTPS
                przez bezstanowe proxy; modele lokalne działają w 100% na Twoim komputerze.
              </li>
            </ul>
          </div>
        )}
      </div>

      {editorOpen && (
        <form
          id={editorId}
          className="popover-panel popover-panel--wide byok-form"
          onSubmit={handleApply}
        >
          <p className="popover-title">Model AI (chmura lub lokalny)</p>

          <p className="provider-group-label">Dostawcy w chmurze</p>
          <div className="provider-grid" role="radiogroup" aria-label="Dostawca AI w chmurze">
            {CLOUD_PROVIDERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={draftProvider === opt.value}
                className={`provider-chip ${draftProvider === opt.value ? 'provider-chip--active' : ''}`}
                onClick={() => {
                  handleSelectProvider(opt.value);
                }}
              >
                <ProviderIcon provider={opt.value} />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <p className="provider-group-label">Lokalnie na Twoim komputerze</p>
          <div className="provider-grid" role="radiogroup" aria-label="Lokalny serwer modeli">
            {LOCAL_PROVIDERS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={draftProvider === opt.value}
                className={`provider-chip ${draftProvider === opt.value ? 'provider-chip--active' : ''}`}
                onClick={() => {
                  handleSelectProvider(opt.value);
                }}
              >
                <ProviderIcon provider={opt.value} />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          {isLocalProvider(draftProvider) ? (
            <>
              <div className="local-url-row">
                <input
                  type="url"
                  className="key-input"
                  value={draftLocalUrl}
                  onChange={(e) => {
                    setDraftLocalUrl(e.target.value);
                    setValidationError(null);
                  }}
                  placeholder="http://127.0.0.1:1234"
                  aria-label="Adres lokalnego serwera modeli"
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={detectingLocal}
                  onClick={() => {
                    void probeLocal(draftLocalUrl, draftProvider);
                  }}
                >
                  {detectingLocal ? 'Szukam…' : 'Wykryj'}
                </button>
              </div>

              {localModels.length > 0 && (
                <div className="local-models-list">
                  {localModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`model-chip ${draftModel === m ? 'model-chip--active' : ''}`}
                      onClick={() => {
                        setDraftModel(m);
                        setValidationError(null);
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}

              <input
                type="text"
                className="key-input"
                value={draftModel}
                onChange={(e) => {
                  setDraftModel(e.target.value);
                  setValidationError(null);
                }}
                placeholder="Nazwa załadowanego modelu (np. spark-x2.6-4b)"
                autoComplete="off"
                spellCheck={false}
                aria-label="Nazwa modelu lokalnego"
              />
            </>
          ) : (
            <>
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
            </>
          )}

          <p className={`key-hint ${validationError ? 'key-hint--error' : ''}`}>
            {validationError ??
              (isLocalProvider(draftProvider)
                ? 'Połączenie odbywa się bezpośrednio z przeglądarki do 127.0.0.1 bez klucza API.'
                : 'Klucz działa wyłącznie w pamięci RAM tej karty i nigdy nie jest zapisywany na dysku.')}
          </p>
          <div className="key-actions">
            <button type="submit" className="btn-primary">
              Zastosuj
            </button>
            {(config.apiKey || isLocalProvider(config.provider)) && (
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
