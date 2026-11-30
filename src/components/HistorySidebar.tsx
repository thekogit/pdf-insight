import type { HistoryEntry } from '../lib/history';

interface HistorySidebarProps {
  open: boolean;
  entries: HistoryEntry[];
  activeId: string | null;
  onSelect: (entry: HistoryEntry) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onNewAnalysis: () => void;
  onCloseMobile: () => void;
}

export function HistorySidebar({
  open,
  entries,
  activeId,
  onSelect,
  onDelete,
  onClear,
  onNewAnalysis,
  onCloseMobile,
}: HistorySidebarProps) {
  if (!open) return null;

  return (
    <>
      <button
        type="button"
        className="sidebar-backdrop"
        aria-label="Zamknij panel historii"
        onClick={onCloseMobile}
      />
      <aside className="sidebar" aria-label="Historia analiz">
        <div className="sidebar-top">
          <h2 className="sidebar-heading">Ostatnie analizy</h2>
          <button type="button" className="icon-btn" onClick={onNewAnalysis}>
            + Nowa
          </button>
        </div>

        {entries.length === 0 ? (
          <p className="empty-muted">
            Brak zapisanych analiz. Wyniki pojawiają się tu lokalnie w Twojej przeglądarce.
          </p>
        ) : (
          <ul className="sidebar-list">
            {entries.map((entry) => {
              const isActive = entry.id === activeId;
              const label = entry.result.document.title ?? entry.result.document.fileName;
              const shortDate = entry.createdAt.slice(0, 10);
              return (
                <li
                  key={entry.id}
                  className={`history-row ${isActive ? 'history-row--active' : ''}`}
                >
                  <button
                    type="button"
                    className="history-item-btn"
                    onClick={() => {
                      onSelect(entry);
                    }}
                  >
                    <span className="history-title">{label}</span>
                    <span className="history-meta">
                      <span>{entry.result.document.type}</span>
                      <span>·</span>
                      <span>{shortDate}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="history-del-btn"
                    aria-label={`Usuń ${label} z historii`}
                    onClick={() => {
                      onDelete(entry.id);
                    }}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {entries.length > 0 && (
          <button type="button" className="icon-btn" onClick={onClear}>
            Wyczyść historię
          </button>
        )}
      </aside>
    </>
  );
}
