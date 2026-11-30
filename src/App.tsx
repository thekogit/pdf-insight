import { useCallback, useEffect, useState } from 'react';
import { analyzePdfPayload, CustomAiConfig } from './api/analyze';
import { DropZone } from './components/DropZone';
import { Header } from './components/Header';
import { HistorySidebar } from './components/HistorySidebar';
import { InsightView } from './components/InsightView';
import { IntroChoreography } from './components/IntroChoreography';
import { StatusState } from './components/StatusState';
import {
  clearHistory,
  HistoryEntry,
  loadHistory,
  removeFromHistory,
  saveToHistory,
} from './lib/history';
import { extractPdfPayload } from './lib/pdf';
import type { AnalyzeResponse } from './lib/schema';

type ViewState =
  | { status: 'empty' }
  | { status: 'loading'; fileName: string; message: string }
  | { status: 'error'; fileName?: string; message: string }
  | { status: 'ready'; data: AnalyzeResponse; historyId: string | null };

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('pdf-insight:theme') === 'light' ? 'light' : 'dark';
}

function isDesktopViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth >= 860;
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(isDesktopViewport);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [customAi, setCustomAi] = useState<CustomAiConfig>({
    apiKey: '',
    provider: 'auto',
    model: '',
    localUrl: 'http://127.0.0.1:1234',
  });
  const [showIntro, setShowIntro] = useState<boolean>(true);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [view, setView] = useState<ViewState>({ status: 'empty' });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('pdf-insight:theme', theme);
    } catch {
      // Ignore storage write errors.
    }
  }, [theme]);

  const processFile = useCallback(
    async (file: File) => {
      setLastFile(file);
      setView({ status: 'loading', fileName: file.name, message: 'Sprawdzanie pliku PDF…' });

      try {
        const payload = await extractPdfPayload(file, (message) => {
          setView({ status: 'loading', fileName: file.name, message });
        });

        setView({
          status: 'loading',
          fileName: file.name,
          message: 'Analiza AI i walidacja struktury JSON…',
        });

        const analysis = await analyzePdfPayload(payload, customAi);
        const updatedHistory = saveToHistory(analysis);
        setHistory(updatedHistory);

        setView({
          status: 'ready',
          data: analysis,
          historyId: updatedHistory[0]?.id ?? null,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Wystąpił nieoczekiwany błąd podczas analizy.';
        setView({ status: 'error', fileName: file.name, message });
      }
    },
    [customAi],
  );

  const handleReset = () => {
    setView({ status: 'empty' });
  };

  return (
    <div className="app-shell">
      {showIntro && (
        <IntroChoreography
          onComplete={() => {
            setShowIntro(false);
          }}
        />
      )}
      <Header
        theme={theme}
        onToggleTheme={() => {
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
        }}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => {
          setSidebarOpen((prev) => !prev);
        }}
        historyCount={history.length}
        customAi={customAi}
        onChangeCustomAi={setCustomAi}
      />

      <div className="workspace">
        <HistorySidebar
          open={sidebarOpen}
          entries={history}
          activeId={view.status === 'ready' ? view.historyId : null}
          onSelect={(entry) => {
            setView({
              status: 'ready',
              data: { result: entry.result, meta: entry.meta },
              historyId: entry.id,
            });
            if (!isDesktopViewport()) setSidebarOpen(false);
          }}
          onDelete={(id) => {
            const next = removeFromHistory(id);
            setHistory(next);
            if (view.status === 'ready' && view.historyId === id) {
              setView({ status: 'empty' });
            }
          }}
          onClear={() => {
            setHistory(clearHistory());
            setView({ status: 'empty' });
          }}
          onNewAnalysis={() => {
            setView({ status: 'empty' });
            if (!isDesktopViewport()) setSidebarOpen(false);
          }}
          onCloseMobile={() => {
            setSidebarOpen(false);
          }}
        />

        <main className="main-pane">
          <div className="content-container">
            {view.status === 'empty' && (
              <DropZone
                onFileSelected={(file) => {
                  void processFile(file);
                }}
              />
            )}
            {view.status === 'loading' && (
              <StatusState
                mode="loading"
                fileName={view.fileName}
                message={view.message}
                onReset={handleReset}
              />
            )}
            {view.status === 'error' && (
              <StatusState
                mode="error"
                fileName={view.fileName}
                message={view.message}
                canRetry={lastFile !== null}
                onRetry={() => {
                  if (lastFile) {
                    void processFile(lastFile);
                  }
                }}
                onReset={handleReset}
              />
            )}
            {view.status === 'ready' && <InsightView data={view.data} onReset={handleReset} />}
          </div>
        </main>
      </div>
    </div>
  );
}
