import { css } from 'lit';

/** Shared design tokens and primitives for the plant demo. */
export const styles = css`
  :host {
    --plant-surface: #ffffff;
    --plant-surface-soft: #f8faf8;
    --plant-text: #1d2b24;
    --plant-muted: #617168;
    --plant-border: #dce5dd;
    --plant-primary: #237a57;
    --plant-primary-hover: #195e42;
    --plant-primary-soft: #e8f4ec;
    --plant-warning: #805100;
    --plant-warning-soft: #fff3d6;
    --plant-danger: #b42318;
    --plant-danger-soft: #fff0ed;
    --plant-radius: 1rem;
    --plant-shadow: 0 0.5rem 1.5rem #1d392714, 0 1px 2px #1d39270a;
    display: block;
    color: var(--plant-text);
    font: 400 0.9375rem/1.5 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont,
      'Segoe UI', sans-serif;
    box-sizing: border-box;
  }

  :host([hidden]),
  [hidden] {
    display: none !important;
  }

  *,
  *::before,
  *::after {
    box-sizing: inherit;
  }

  h1,
  h2,
  h3,
  p {
    margin-top: 0;
  }

  h2 {
    margin-bottom: 0.9rem;
    font-size: 0.8rem;
    font-weight: 750;
    letter-spacing: 0.075em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .panel {
    min-width: 0;
    padding: clamp(1rem, 2vw, 1.375rem);
    background: var(--plant-surface);
    border: 1px solid var(--plant-border);
    border-radius: var(--plant-radius);
    box-shadow: var(--plant-shadow);
  }

  ul,
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  button,
  select {
    min-height: 2.75rem;
    border-radius: 0.65rem;
    font: inherit;
  }

  button {
    padding: 0.55rem 0.9rem;
    color: var(--plant-text);
    background: var(--plant-surface);
    border: 1px solid var(--plant-border);
    cursor: pointer;
    font-size: 0.875rem;
    font-weight: 650;
    transition:
      background-color 140ms ease,
      border-color 140ms ease,
      color 140ms ease,
      transform 140ms ease;
  }

  button:hover:not(:disabled) {
    background: var(--plant-surface-soft);
    border-color: #b6c8ba;
  }

  button:active:not(:disabled) {
    transform: translateY(1px);
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  button:focus-visible,
  select:focus-visible {
    outline: 3px solid #8cc9a5;
    outline-offset: 2px;
  }

  select {
    min-width: min(100%, 14rem);
    padding: 0.55rem 2rem 0.55rem 0.75rem;
    color: var(--plant-text);
    background: var(--plant-surface);
    border: 1px solid var(--plant-border);
  }

  .renders {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.9rem;
    padding: 0.2rem 0.5rem;
    color: var(--plant-muted);
    background: var(--plant-surface-soft);
    border: 1px solid var(--plant-border);
    border-radius: 999px;
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
  }

  .alarm {
    color: var(--plant-danger);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      scroll-behavior: auto !important;
      transition-duration: 0.01ms !important;
    }
  }
`;
