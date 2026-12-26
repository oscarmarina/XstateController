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
        padding-top: 0.75rem;
        color: var(--plant-muted);
        font-size: 0.875rem;
        border-top: 1px solid var(--plant-border);
      }
      h2 {
        color: var(--plant-text);
      }
      li {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.75rem;
        background: var(--plant-surface-soft);
        border: 1px solid var(--plant-border);
        border-radius: 0.75rem;
      }
      li + li {
        margin-top: 0.55rem;
      }
      li.alarm {
        background: var(--plant-danger-soft);
        border-color: #f0c4bd;
        font-weight: 650;
      }
      li button {
        flex: 0 0 auto;
        min-height: 2.25rem;
        padding: 0.35rem 0.65rem;
        color: var(--plant-danger);
        background: white;
        border-color: #edb6ad;
        font-size: 0.75rem;
      }
      li button:hover:not(:disabled) {
        background: #fff8f6;
        border-color: var(--plant-danger);
      }
      em {
        display: block;
        margin-top: 0.15rem;
        color: var(--plant-muted);
        font-size: 0.75rem;
        font-style: normal;
        font-weight: 450;
      }
      .empty {
        padding: 1rem;
        color: #236343;
        background: var(--plant-primary-soft);
        border: 1px solid #d2e8d8;
        border-radius: 0.75rem;
        font-size: 0.875rem;
      }
      .empty strong {
        display: block;
        margin-bottom: 0.2rem;
      }
      .log-title {
        margin-bottom: 0.35rem;
        color: var(--plant-muted);
        font-size: 0.7rem;
        font-weight: 750;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      .log li {
        display: list-item;
        padding: 0.25rem 0;
        background: none;
        border: 0;
        border-radius: 0;
        font-size: 0.75rem;
        font-weight: 450;
      }
      .log li + li {
        margin-top: 0;
      }
      @media (max-width: 420px) {
        li {
          flex-direction: column;
        }
      }
    `,
  ];

  // The plant keeps the same `alarms` array while no alarm changes (`Object.is` is enough)
  alarms = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.alarms,
  });
  silencedAlarmIds = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.silencedAlarmIds,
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
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    this.log = [{ time, text: `${what}: ${alarm.message}` }, ...this.log].slice(0, LOG_SIZE);
    this.requestUpdate();
  }

  override render() {
    const alarms = this.alarms.value;
    const silencedAlarmIds = this.silencedAlarmIds.value;
    return html`
      <div class="panel">
        <h2>Alarms</h2>
        <div role="region" aria-live="polite" aria-label="Active alarms" aria-atomic="false">
          ${alarms.length
            ? html`<ul>
                ${alarms.map(
                  (alarm) => {
                    const silenced = !alarm.acknowledged && silencedAlarmIds.includes(alarm.id);
                    return html`
                      <li class=${alarm.acknowledged ? '' : 'alarm'}>
                        ${alarm.message}
                        ${alarm.acknowledged
                          ? html`<em>Acknowledged; still active</em>`
                          : silenced
                            ? html`<div>
                                <em>Silenced · pending acknowledgement</em>
                                <button
                                  type="button"
                                  aria-label="Unsilence alarm: ${alarm.message}"
                                  @click=${() =>
                                    plant.send({ type: 'alarm.unsilence', id: alarm.id })}
                                >
                                  Unsilence
                                </button>
                              </div>`
                            : html`<div>
                                <button
                                  type="button"
                                  aria-label="Acknowledge alarm: ${alarm.message}"
                                  @click=${() =>
                                    plant.send({ type: 'alarm.acknowledge', id: alarm.id })}
                                >
                                  Acknowledge
                                </button>
                                <button
                                  type="button"
                                  aria-label="Silence alarm: ${alarm.message}"
                                  @click=${() => plant.send({ type: 'alarm.silence', id: alarm.id })}
                                >
                                  Silence
                                </button>
                              </div>`}
                      </li>
                    `;
                  },
                )}
              </ul>`
            : html`<p class="empty"><strong>All clear</strong>No active alarms.</p>`}
        </div>
        ${this.log.length
          ? html`<div class="log">
              <p class="log-title">Recent activity</p>
              <ol aria-label="Latest alarm events">
                ${this.log.map(({ time, text }) => html`<li>${time} · ${text}</li>`)}
              </ol>
            </div>`
          : ''}
        <small class="renders">${++this.renders} updates</small>
      </div>
    `;
  }
}
