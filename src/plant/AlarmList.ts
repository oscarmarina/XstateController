import { css, html, LitElement } from 'lit';
import { UseSelector } from '../../xstate-lit/src/index.js';
import { plant } from './plant.js';
import type { Alarm } from './plantMachine.js';
import { styles } from '../styles/plant-styles.css.js';

/** How many entries the log keeps. */
const LOG_SIZE = 5;

/** The alarms, to acknowledge them, and a log of the latest ones raised and cleared. */
export class AlarmList extends LitElement {
  static override styles = [
    styles,
    css`
      .log {
        margin-top: 0.75rem;
        color: var(--color-muted);
        font-size: 0.875rem;
      }
    `,
  ];

  // The plant keeps the same `alarms` array while no alarm changes (`Object.is` is enough)
  alarms = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.alarms,
  });

  /**
   * Newest first. A cleared alarm is no longer in `context.alarms`: only the emitted events say
   * that it happened. Events emitted while the element is disconnected are not received.
   */
  log: { time: string; text: string }[] = [];

  renders = 0;

  constructor() {
    super();
    this.alarms.on('alarm.raised', ({ alarm }) => this.#addToLog('Raised', alarm));
    this.alarms.on('alarm.cleared', ({ alarm }) => this.#addToLog('Cleared', alarm));
  }

  #addToLog(what: string, alarm: Alarm) {
    const time = new Date().toLocaleTimeString();
    this.log = [{ time, text: `${what}: ${alarm.message}` }, ...this.log].slice(0, LOG_SIZE);
    this.requestUpdate();
  }

  override render() {
    const alarms = this.alarms.value;
    return html`
      <div class="panel">
        <h2>Alarms</h2>
        ${alarms.length
          ? html`<ul>
              ${alarms.map(
                (alarm) => html`
                  <li class=${alarm.acknowledged ? '' : 'alarm'}>
                    ${alarm.message}
                    ${alarm.acknowledged
                      ? html`<em>(acknowledged, still active)</em>`
                      : html`<button
                          @click=${() => plant.send({ type: 'alarm.acknowledge', id: alarm.id })}
                        >
                          Acknowledge
                        </button>`}
                  </li>
                `,
              )}
            </ul>`
          : html`<p>No alarms.</p>`}
        ${this.log.length
          ? html`<ol class="log" aria-label="Latest alarm events">
              ${this.log.map(({ time, text }) => html`<li>${time} · ${text}</li>`)}
            </ol>`
          : ''}
        <small class="renders">${++this.renders} renders</small>
      </div>
    `;
  }
}
