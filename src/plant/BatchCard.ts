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

const STEPS = ['waiting', 'dosing', 'mixing', 'pelleting', 'cooling', 'inspection', 'bagging', 'done'];
const PHASE_LABELS: Record<string, string> = {
  waiting: 'Waiting',
  dosing: 'Dosing',
  mixing: 'Mixing',
  pelleting: 'Pelleting',
  cooling: 'Cooling',
  inspection: 'Inspection',
  held: 'Held',
  bagging: 'Bagging',
  done: 'Done',
  discarded: 'Discarded',
};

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
        gap: 0.85rem;
        padding: 1rem;
        box-shadow: none;
        transition:
          border-color 140ms ease,
          box-shadow 140ms ease;
      }
      .panel:hover {
        border-color: #bfcec1;
        box-shadow: 0 0.35rem 1rem #1d39270d;
      }
      .card-heading {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.75rem;
      }
      .batch-id {
        margin-bottom: 0.2rem;
        color: var(--plant-muted);
        font-size: 0.7rem;
        font-weight: 750;
        letter-spacing: 0.06em;
        text-transform: uppercase;
      }
      .formula {
        font-size: 0.95rem;
        font-weight: 720;
      }
      progress {
        width: 100%;
        height: 0.55rem;
        overflow: hidden;
        appearance: none;
        border: 0;
        border-radius: 999px;
        background: #e5ece6;
      }
      progress::-webkit-progress-bar {
        background: #e5ece6;
        border-radius: 999px;
      }
      progress::-webkit-progress-value {
        background: #48a875;
        border-radius: 999px;
      }
      progress::-moz-progress-bar {
        background: #48a875;
        border-radius: 999px;
      }
      .phase {
        display: inline-flex;
        align-items: center;
        min-height: 1.65rem;
        padding: 0.2rem 0.55rem;
        color: #236343;
        background: var(--plant-primary-soft);
        border-radius: 999px;
        font-size: 0.7rem;
        font-weight: 750;
        white-space: nowrap;
      }
      .phase[data-phase='waiting'],
      .phase[data-phase='inspection'] {
        color: var(--plant-warning);
        background: var(--plant-warning-soft);
      }
      .phase[data-phase='held'],
      .phase[data-phase='discarded'] {
        color: var(--plant-danger);
        background: var(--plant-danger-soft);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.45rem;
      }
      button[data-action='start'],
      button[data-action='release'],
      button[data-action='rework'] {
        color: white;
        background: var(--plant-primary);
        border-color: var(--plant-primary);
      }
      button[data-action='start']:hover:not(:disabled),
      button[data-action='release']:hover:not(:disabled),
      button[data-action='rework']:hover:not(:disabled) {
        background: var(--plant-primary-hover);
        border-color: var(--plant-primary-hover);
      }
      button[data-action='discard'] {
        color: var(--plant-danger);
      }
      .progress-label {
        display: flex;
        justify-content: space-between;
        color: var(--plant-muted);
        font-size: 0.6875rem;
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
    const phaseIndex = STEPS.indexOf(phase);
    const stepNumber = phaseIndex < 0 ? 0 : phaseIndex + 1;
    return html`
      <div class="panel">
        <div class="card-heading">
          <div>
            <div class="batch-id">Batch #${id}</div>
            <div class="formula">${formula}</div>
          </div>
          <span class="phase" data-phase=${phase} aria-label="Status: ${PHASE_LABELS[phase] ?? phase}"
            >${PHASE_LABELS[phase] ?? phase}</span
          >
        </div>
        <div>
          <progress
            max=${STEPS.length}
            value=${stepNumber}
            aria-label="Batch ${id} progress"
            aria-valuetext="${PHASE_LABELS[phase] ?? phase}"
          ></progress>
          <div class="progress-label"><span>Process progress</span><span>${stepNumber} of ${STEPS.length}</span></div>
        </div>
        <div class="actions">
          ${ACTIONS.filter(([type]) => snapshot.can({ type })).map(
            ([type, label]) =>
              html`<button
                type="button"
                data-action=${type}
                aria-label="${label} batch ${id}"
                @click=${() => this.actor?.send({ type })}
              >
                ${label}
              </button>`,
          )}
        </div>
        <small class="renders">${++this.renders} updates</small>
      </div>
    `;
  }
}
