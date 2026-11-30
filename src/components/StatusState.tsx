interface StatusStateProps {
  mode: 'loading' | 'error';
  message: string;
  fileName?: string;
  canRetry?: boolean;
  onRetry?: () => void;
  onReset: () => void;
}

export function StatusState({
  mode,
  message,
  fileName,
  canRetry,
  onRetry,
  onReset,
}: StatusStateProps) {
  if (mode === 'loading') {
    return (
      <div className="status-card" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
        <p className="dropzone-title">{fileName ?? 'Przetwarzanie dokumentu'}</p>
        <p className="dropzone-hint">{message}</p>
      </div>
    );
  }

  return (
    <div className="status-card status-card--error" role="alert">
      <p className="dropzone-title">Nie udało się przeanalizować dokumentu</p>
      <p className="dropzone-hint">{message}</p>
      <div className="status-actions">
        {canRetry && onRetry && (
          <button type="button" className="btn-primary" onClick={onRetry}>
            Spróbuj ponownie
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={onReset}>
          Wybierz inny plik
        </button>
      </div>
    </div>
  );
}
