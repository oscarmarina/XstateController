import { css, html, LitElement } from 'lit';
import { UseSelector } from '../../xstate-lit/src/index.js';
import { plant } from './plant.js';
import { styles } from '../styles/plant-styles.css.js';

/**
 * How many alarms are waiting to be acknowledged. It lives in the header, far from the plant's
 * panels, and observes the global plant actor directly: nobody passes it anything.
 */
export class AlarmBadge extends LitElement {
  static override styles = [
    styles,
    css`
      :host {
        display: inline-block;
      }
      output {
        display: inline-block;
        min-width: 2rem;
        padding: 0.25rem 0.5rem;
        border-radius: 1rem;
        background: #ddd;
        text-align: center;
        font-weight: bold;
      }
      output.alarm {
        background: var(--color-alarm);
        color: white;
      }
    `,
  ];

  // A number: the sensor readings that arrive every half second do not change it, so they do
  // not re-render the badge
  pending = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.alarms.filter((alarm) => !alarm.acknowledged).length,
  });

  renders = 0;

  override render() {
    const pending = this.pending.value;
    return html`
      <output class=${pending ? 'alarm' : ''} aria-label="Alarms to acknowledge"
        >${pending}</output
      >
      <small class="renders">${++this.renders} renders</small>
    `;
  }
}
