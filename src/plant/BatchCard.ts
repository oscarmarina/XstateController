import { css, html, LitElement, nothing } from 'lit';
import type { EventFromLogic } from 'xstate';
import { UseSelector } from '../../xstate-lit/src/index.js';
import type { batchMachine } from './batchMachine.js';
import type { BatchActor } from './plantMachine.js';
import { styles } from '../styles/plant-styles.css.js';

type BatchEvent = EventFromLogic<typeof batchMachine>['type'];

/** The operator's actions, shown only when the batch accepts them. */
const ACTIONS: [BatchEvent, string][] = [
  ['start', 'Start'],
  ['release', 'Release'],
  ['hold', 'Hold'],
  ['rework', 'Rework'],
  ['discard', 'Discard'],
];

const STEPS = ['dosing', 'mixing', 'pelleting', 'cooling', 'inspection', 'bagging', 'done'];

/**
 * One batch. The list passes it the batch actor, and the card does the rest: it shows the
 * phase and the actions the batch accepts now, and sends them to the batch. The list does not
 * need to know the steps of a batch.
 */
export class BatchCard extends LitElement {
  static override properties = { actor: { attribute: false } };

  static override styles = [
    styles,
    css`
      .panel {
        display: grid;
        gap: 0.5rem;
      }
      progress {
        width: 100%;
      }
      .phase {
        font-weight: bold;
      }
    `,
  ];

  actor?: BatchActor;

  // The whole snapshot: a batch only changes when its phase changes, and every change is shown.
  // The plant's readings are not the batch's snapshots: they do not re-render the card.
  batch = new UseSelector(this, {
    actor: () => this.actor,
    selector: (snapshot) => snapshot,
  });

  renders = 0;

  override render() {
    const snapshot = this.batch.value;
    if (!snapshot) {
      return nothing;
    }
    const { id, formula } = snapshot.context;
    const phase = snapshot.value;
    return html`
      <div class="panel">
        <strong>#${id} · ${formula}</strong>
        <span class="phase ${phase === 'held' || phase === 'discarded' ? 'alarm' : ''}"
          >${phase}</span
        >
        <progress max=${STEPS.length} value=${STEPS.indexOf(phase) + 1}></progress>
        <span>
          ${ACTIONS.filter(([type]) => snapshot.can({ type })).map(
            ([type, label]) =>
              html`<button data-action=${type} @click=${() => this.actor?.send({ type })}>
                ${label}
              </button>`,
          )}
        </span>
        <small class="renders">${++this.renders} renders</small>
      </div>
    `;
  }
}
