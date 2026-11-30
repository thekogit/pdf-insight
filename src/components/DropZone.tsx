import { useRef, useState } from 'react';
import { WorkflowIndexStrip } from './IntroChoreography';

interface DropZoneProps {
  onFileSelected: (file: File) => void;
}

export function DropZone({ onFileSelected }: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const openPicker = () => {
    inputRef.current?.click();
  };

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div>
      <div className="hero-head">
        <h1 className="hero-title">Analiza dokumentów PDF</h1>
        <p className="hero-sub">
          Wgraj dokument PDF, aby uzyskać zwięzłe podsumowanie i ustrukturyzowane dane JSON.
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        className={`dropzone ${dragging ? 'dropzone--drag' : ''}`}
        aria-label="Przeciągnij plik PDF lub kliknij, aby wybrać z dysku"
        onClick={openPicker}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPicker();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="dropzone-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path
              d="M12 16V4m0 0-4 4m4-4 4 4M4 17v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <p className="dropzone-title">Przeciągnij plik PDF tutaj lub kliknij, aby wybrać</p>
        <p className="dropzone-hint">Tylko pliki PDF · maks. 10 MB · obsługa tekstu i skanów</p>
      </div>

      <p className="privacy-note">
        <strong>Informacja o przetwarzaniu AI:</strong> plik PDF jest odczytywany lokalnie w Twojej
        przeglądarce, a wyodrębniona treść (oraz ewentualne strony skanów) trafia przez
        zabezpieczone proxy do zewnętrznego API AI (Groq lub wybranego dostawcy) wyłącznie na czas
        analizy — lub bezpośrednio do Twojego lokalnego modelu (LM Studio / Ollama).
      </p>

      <WorkflowIndexStrip />
    </div>
  );
}
