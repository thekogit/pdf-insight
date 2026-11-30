import type { CustomAiConfig } from '../api/analyze';
import { ApiKeyControl } from './ApiKeyControl';

interface HeaderProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  historyCount: number;
  customAi: CustomAiConfig;
  onChangeCustomAi: (next: CustomAiConfig) => void;
}

export function Header({
  theme,
  onToggleTheme,
  sidebarOpen,
  onToggleSidebar,
  historyCount,
  customAi,
  onChangeCustomAi,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="header-left">
        <button
          type="button"
          className="icon-btn"
          aria-expanded={sidebarOpen}
          aria-label="Przełącz panel historii"
          onClick={onToggleSidebar}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M2.5 4h11M2.5 8h11M2.5 12h7"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span>Historia{historyCount > 0 ? ` (${String(historyCount)})` : ''}</span>
        </button>

        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
              <path
                d="M4 2.5h5.5L12.5 5.5v8a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z"
                stroke="currentColor"
                strokeWidth="1.4"
              />
              <path
                d="M9.5 2.5v3h3M5.5 8.5h5M5.5 11h3.5"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span>PDF Insight</span>
        </div>
      </div>

      <div className="header-right">
        <ApiKeyControl config={customAi} onChangeConfig={onChangeCustomAi} />

        <button
          type="button"
          className="icon-btn icon-btn--round"
          aria-label={theme === 'dark' ? 'Włącz jasny motyw' : 'Włącz ciemny motyw'}
          title={theme === 'dark' ? 'Motyw jasny' : 'Motyw ciemny'}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M13 9.8A5.2 5.2 0 0 1 6.2 3a5.3 5.3 0 1 0 6.8 6.8Z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}
