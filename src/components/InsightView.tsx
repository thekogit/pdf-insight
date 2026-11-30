import { useMemo, useState } from 'react';
import type { AnalyzeResponse } from '../lib/schema';

interface InsightViewProps {
  data: AnalyzeResponse;
  onReset: () => void;
}

function formatAmount(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('pl-PL', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export function InsightView({ data, onReset }: InsightViewProps) {
  const { result, meta } = data;
  const [tab, setTab] = useState<'readable' | 'json'>('readable');
  const [copied, setCopied] = useState(false);

  const formattedJson = useMemo(() => JSON.stringify(result, null, 2), [result]);

  const handleDownloadJson = () => {
    const baseName = result.document.fileName.replace(/\.pdf$/i, '') || 'dokument';
    const blob = new Blob([formattedJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${baseName}-insight.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(formattedJson);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div>
      <div className="insight-header">
        <div>
          <h1 className="insight-title">{result.document.title ?? result.document.fileName}</h1>
          <div className="badge-row">
            <span className="pill pill--accent">{result.document.type}</span>
            <span className="pill">{result.document.fileName}</span>
            <span className="pill">{String(result.document.pages)} str.</span>
            <span className="pill">{result.document.language.toUpperCase()}</span>
            {result.document.date && <span className="pill">{result.document.date}</span>}
            {meta.ocrPages.length > 0 && (
              <span className="pill pill--accent">OCR: str. {meta.ocrPages.join(', ')}</span>
            )}
            {meta.chunks > 1 && <span className="pill">Fragmenty: {String(meta.chunks)}</span>}
            {meta.injectionDetected && (
              <span className="pill pill--warning">
                Zneutralizowano ukrytą instrukcję AI w treści PDF
              </span>
            )}
          </div>
        </div>

        <div className="insight-actions">
          <button type="button" className="btn-primary" onClick={handleDownloadJson}>
            Pobierz .json
          </button>
          <button type="button" className="btn-secondary" onClick={onReset}>
            Nowy plik
          </button>
        </div>
      </div>

      <div className="tabs-bar">
        <div className="tabs" role="tablist" aria-label="Widok wyników">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'readable'}
            className={`tab-btn ${tab === 'readable' ? 'tab-btn--active' : ''}`}
            onClick={() => {
              setTab('readable');
            }}
          >
            Podsumowanie i dane
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'json'}
            className={`tab-btn ${tab === 'json' ? 'tab-btn--active' : ''}`}
            onClick={() => {
              setTab('json');
            }}
          >
            Podgląd JSON
          </button>
        </div>

        {tab === 'json' && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              void handleCopyJson();
            }}
          >
            {copied ? 'Skopiowano!' : 'Kopiuj JSON'}
          </button>
        )}
      </div>

      {tab === 'json' ? (
        <pre className="json-pre">
          <code>{formattedJson}</code>
        </pre>
      ) : (
        <div className="cards-grid">
          <section className="card">
            <h2 className="card-title">Podsumowanie</h2>
            <p className="summary-text">{result.summary}</p>
          </section>

          <section className="card">
            <h2 className="card-title">Kluczowe punkty</h2>
            <ul className="bullets">
              {result.keyPoints.map((point, idx) => (
                <li key={`${String(idx)}-${point.slice(0, 20)}`}>{point}</li>
              ))}
            </ul>
          </section>

          <div className="two-col">
            <section className="card">
              <h2 className="card-title">Kwoty ({String(result.amounts.length)})</h2>
              {result.amounts.length === 0 ? (
                <p className="empty-muted">Brak wykrytych kwot.</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Kwota</th>
                      <th>Kontekst</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.amounts.map((item, idx) => (
                      <tr key={`${String(idx)}-${item.context.slice(0, 15)}`}>
                        <td className="mono">{formatAmount(item.value, item.currency)}</td>
                        <td>{item.context}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="card">
              <h2 className="card-title">Kluczowe daty ({String(result.dates.length)})</h2>
              {result.dates.length === 0 ? (
                <p className="empty-muted">Brak wykrytych dat.</p>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Kontekst</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.dates.map((item, idx) => (
                      <tr key={`${String(idx)}-${item.date}`}>
                        <td className="mono">{item.date}</td>
                        <td>{item.context}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          <div className="two-col">
            <section className="card">
              <h2 className="card-title">Podmioty i osoby</h2>
              <p className="empty-muted">Organizacje</p>
              {result.entities.organizations.length === 0 ? (
                <p className="empty-muted">Brak.</p>
              ) : (
                <div className="tag-cloud" style={{ margin: '6px 0 12px' }}>
                  {result.entities.organizations.map((org) => (
                    <span key={org} className="pill">
                      {org}
                    </span>
                  ))}
                </div>
              )}

              <p className="empty-muted">Osoby</p>
              {result.entities.people.length === 0 ? (
                <p className="empty-muted">Brak.</p>
              ) : (
                <div className="tag-cloud" style={{ marginTop: '6px' }}>
                  {result.entities.people.map((person) => (
                    <span key={person} className="pill">
                      {person}
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <h2 className="card-title">Słowa kluczowe</h2>
              {result.keywords.length === 0 ? (
                <p className="empty-muted">Brak słów kluczowych.</p>
              ) : (
                <div className="tag-cloud">
                  {result.keywords.map((kw) => (
                    <span key={kw} className="pill pill--accent">
                      {kw}
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
