import { useCallback, useEffect, useRef, useState } from 'react';
import '../intro.css';

type IntroStage = 'enter' | 'spread' | 'ascend';

export interface IntroChoreographyProps {
  onComplete: () => void;
}

interface WorkflowStep {
  index: string;
  head: string;
  tail: string;
  tag: string;
}

const WORKFLOW_STEPS: readonly WorkflowStep[] = [
  {
    index: '[01]',
    head: 'Wgranie',
    tail: 'PDF',
    tag: 'drag & drop · 10 MB',
  },
  {
    index: '[02]',
    head: 'Odczyt',
    tail: 'i OCR skanów',
    tag: 'pdf.js + vision',
  },
  {
    index: '[03]',
    head: 'Analiza AI',
    tail: 'i ochrona promptu',
    tag: 'groq / lokalne LLM',
  },
  {
    index: '[04]',
    head: 'Walidacja',
    tail: 'i eksport JSON',
    tag: 'zod strict',
  },
];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Three-stage opening choreography overlay inspired by estherramon.com,
 * styled for Obsidian Minimal with blue accent and full keyboard/click skip.
 */
export function IntroChoreography({ onComplete }: IntroChoreographyProps) {
  const [reducedMotion] = useState<boolean>(prefersReducedMotion);
  const [stage, setStage] = useState<IntroStage>('enter');
  const [passthrough, setPassthrough] = useState<boolean>(false);

  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef<() => void>(onComplete);
  onCompleteRef.current = onComplete;

  const completeOnce = useCallback(() => {
    if (completedRef.current) {
      return;
    }
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      completeOnce();
      return;
    }

    const spreadTimer = window.setTimeout(() => {
      setStage('spread');
    }, 550);

    const ascendTimer = window.setTimeout(() => {
      setStage('ascend');
    }, 1150);

    const passthroughTimer = window.setTimeout(() => {
      setPassthrough(true);
    }, 1450);

    const doneTimer = window.setTimeout(() => {
      completeOnce();
    }, 1900);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault();
        completeOnce();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(spreadTimer);
      window.clearTimeout(ascendTimer);
      window.clearTimeout(passthroughTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [completeOnce, reducedMotion]);

  if (reducedMotion) {
    return null;
  }

  return (
    <div
      className="intro-overlay"
      data-stage={stage}
      data-passthrough={passthrough ? 'true' : 'false'}
      onClick={completeOnce}
      role="presentation"
      aria-label="Ekran powitalny PDF Insight — kliknij lub naciśnij Escape, aby pominąć"
    >
      <div className="intro-stage">
        <div className="intro-item intro-item--brand">
          <div className="intro-item-inner">
            <span className="intro-brand-text">PDF INSIGHT</span>
          </div>
        </div>

        <div className="intro-item intro-item--export">
          <div className="intro-item-inner">
            <span className="intro-mono-text">[04] EKSPORT JSON</span>
          </div>
        </div>

        <div className="intro-item intro-item--crest" aria-hidden="true">
          <div className="intro-item-inner">
            <svg
              className="intro-crest-svg"
              viewBox="0 0 64 44"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <g className="intro-crest-wings">
                <path
                  d="M24 22L6 10L12 22L6 34L24 22Z"
                  fill="var(--accent-subtle)"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <path
                  d="M40 22L58 10L52 22L58 34L40 22Z"
                  fill="var(--accent-subtle)"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
              </g>
              <path
                d="M32 5L42 15V33L32 39L22 33V15L32 5Z"
                fill="var(--bg-secondary)"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M32 5V39M22 15L32 22L42 15"
                stroke="var(--accent-text)"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>

        <div className="intro-item intro-item--upload">
          <div className="intro-item-inner">
            <span className="intro-mono-text">[01] WGRANIE PDF</span>
          </div>
        </div>

        <div className="intro-item intro-item--subtitle">
          <div className="intro-item-inner">
            <span className="intro-subtitle-text">ANALIZA DOKUMENTÓW AI</span>
          </div>
        </div>
      </div>

      <button
        type="button"
        className="intro-skip-btn"
        onClick={(event) => {
          event.stopPropagation();
          completeOnce();
        }}
      >
        [ESC] POMIŃ
      </button>
    </div>
  );
}

/**
 * Compact 4-row numbered workflow index strip with split-reveal micro-tags
 * on hover or keyboard focus.
 */
export function WorkflowIndexStrip() {
  return (
    <ol className="workflow-strip" aria-label="Etapy przetwarzania PDF">
      {WORKFLOW_STEPS.map((step) => (
        <li key={step.index} className="workflow-row" tabIndex={0}>
          <span className="workflow-index">{step.index}</span>
          <span className="workflow-phrase">
            <span className="workflow-head">{step.head}</span>
            <span className="workflow-split" aria-hidden="false">
              <span className="workflow-split-inner">
                <span className="workflow-tag">{step.tag}</span>
              </span>
            </span>
            <span className="workflow-tail">{step.tail}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
