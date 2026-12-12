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
        display: flex;
        align-items: center;
        gap: 0.4rem;
      }
      output {
        display: grid;
        min-width: 1.8rem;
        min-height: 1.8rem;
        padding-inline: 0.45rem;
        place-items: center;
        border: 1px solid var(--plant-border);
        border-radius: 999px;
        background: #ddd;
        text-align: center;
        font-size: 0.75rem;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
      .label {
        color: var(--plant-muted);
        font-size: 0.75rem;
        font-weight: 650;
      }
      output.alarm {
        background: var(--plant-danger);
        border-color: var(--plant-danger);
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
      <output
        class=${pending ? 'alarm' : ''}
        aria-label="${pending} ${pending === 1 ? 'alarm' : 'alarms'} pending"
        >${pending}</output
      >
      <span class="label">pending</span>
      <small class="renders visually-hidden">${++this.renders} updates</small>
    `;
  }
}
