import { css } from 'lit';

/** Shared by the plant elements. */
export const styles = css`
  :host {
    --color-primary: #056dff;
    --color-alarm: #d62d20;
    --color-muted: #666;
    display: block;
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

  .panel {
    padding: 1rem;
    background: white;
    border-radius: 0.75rem;
    box-shadow: 0 0.5rem 1rem #0001;
  }

  h2 {
    margin: 0 0 0.75rem;
    font-size: 1rem;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  button {
    font: inherit;
    cursor: pointer;
  }

  /* How many times the element has rendered */
  .renders {
    display: block;
    margin-top: 0.5rem;
    color: var(--color-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }

  .alarm {
    color: var(--color-alarm);
  }
`;
