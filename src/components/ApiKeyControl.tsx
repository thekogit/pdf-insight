import { useEffect, useId, useRef, useState } from 'react';

interface ApiKeyControlProps {
  apiKey: string;
  onChangeApiKey: (nextKey: string) => void;
}

function getProviderLabel(key: string): string | null {
  if (key.startsWith('gsk_')) return 'Groq';
  if (key.startsWith('sk-')) return 'OpenAI';
  return null;
}

export function ApiKeyControl({ apiKey, onChangeApiKey }: ApiKeyControlProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [draft, setDraft] = useState(apiKey);
  const [validationError, setValidationError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const editorId = useId();

  useEffect(() => {
    setDraft(apiKey);
  }, [apiKey]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setEditorOpen(false);
        setHelpOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditorOpen(false);
        setHelpOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const activeProvider = getProviderLabel(apiKey);

  const handleApply = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      onChangeApiKey('');
      setValidationError(null);
      setEditorOpen(false);
      return;
    }
    if (!/^(gsk_[A-Za-z0-9_-]{20,200}|sk-[A-Za-z0-9_-]{20,250})$/.test(trimmed)) {
      setValidationError('Wymagany klucz Groq (gsk_...) lub OpenAI (sk-...).');
      return;
    }
    onChangeApiKey(trimmed);
    setValidationError(null);
    setEditorOpen(false);
  };

  const handleClear = () => {
    setDraft('');
    onChangeApiKey('');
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
          setHelpOpen(false);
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
            if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) {
              setHelpOpen(false);
            }
          }}
          onClick={() => {
            setHelpOpen((prev) => !prev);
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
                <strong>Domyślnie bez konfiguracji:</strong> aplikacja od razu korzysta z klucza
                demo po stronie serwera.
              </li>
              <li>
                <strong>Opcjonalnie własny klucz:</strong> podaj klucz <strong>Groq</strong> (
                <code>gsk_...</code>) lub <strong>OpenAI</strong> (<code>sk-...</code>), aby używać
                własnych limitów.
              </li>
              <li>
                <strong>Bezpieczeństwo:</strong> klucz istnieje wyłącznie w pamięci RAM otwartej
                karty (znika po odświeżeniu, nigdy nie trafia do <code>localStorage</code>) i jest
                wysyłany szyfrowanym nagłówkiem HTTPS przez bezstanowe proxy Cloudflare Worker.
              </li>
            </ul>
          </div>
        )}
      </div>

      {editorOpen && (
        <form id={editorId} className="popover-panel" onSubmit={handleApply}>
          <p className="popover-title">Własny klucz API (opcjonalnie)</p>
          <input
            type="password"
            className="key-input"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setValidationError(null);
            }}
            placeholder="gsk_... lub sk-..."
            autoComplete="off"
            spellCheck={false}
            data-1p-ignore="true"
            data-lpignore="true"
            aria-label="Klucz API Groq lub OpenAI"
          />
          <p className={`key-hint ${validationError ? 'key-hint--error' : ''}`}>
            {validationError ??
              'Klucz działa tylko w pamięci RAM tej sesji i nigdy nie jest zapisywany na dysku.'}
          </p>
          <div className="key-actions">
            <button type="submit" className="btn-primary">
              Zastosuj
            </button>
            {apiKey && (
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
