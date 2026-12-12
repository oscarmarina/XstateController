import { css, html, LitElement } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { UseSelector } from '../../xstate-lit/src/index.js';
import { plant } from './plant.js';
import { styles } from '../styles/plant-styles.css.js';

export const FORMULAS = [
  'Broiler starter',
  'Layer mash',
  'Dairy cattle',
  'Medicated piglet',
];

/**
 * The operator's screen. It lists the batches the plant spawns and gives each card its actor.
 * The header badge, the sensors and the alarms observe the plant on their own.
 */
export class FeedPlant extends LitElement {
  static override styles = [
    styles,
    css`
      :host {
        width: 100%;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        margin-bottom: 1.5rem;
      }
      .eyebrow {
        margin: 0 0 0.35rem;
        color: var(--plant-primary);
        font-size: 0.7rem;
        font-weight: 800;
        letter-spacing: 0.12em;
        text-transform: uppercase;
      }
      h1 {
        margin: 0;
        font-size: clamp(1.7rem, 4vw, 2.35rem);
        font-weight: 760;
        letter-spacing: -0.045em;
        line-height: 1.1;
      }
      .subtitle {
        margin: 0.45rem 0 0;
        color: var(--plant-muted);
        font-size: 0.9rem;
      }
      .heading-actions {
        display: flex;
        align-items: center;
        gap: 0.8rem;
      }
      .connected {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.45rem 0.7rem;
        color: #236343;
        background: var(--plant-primary-soft);
        border: 1px solid #d2e8d8;
        border-radius: 999px;
        font-size: 0.75rem;
        font-weight: 700;
        white-space: nowrap;
      }
      .connected::before {
        width: 0.45rem;
        height: 0.45rem;
        background: #2f9e62;
        border-radius: 50%;
        content: '';
        box-shadow: 0 0 0 3px #2f9e621f;
      }
      .overview {
        display: grid;
        grid-template-columns: minmax(0, 1.15fr) minmax(18rem, 0.85fr);
        align-items: start;
        gap: 1.125rem;
        margin-bottom: 1.125rem;
      }
      .batches-panel {
        padding: clamp(1rem, 2.5vw, 1.5rem);
      }
      .section-heading {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 1rem;
        margin-bottom: 1.25rem;
      }
      .section-heading h2 {
        margin: 0 0 0.35rem;
        color: var(--plant-text);
        font-size: 1.15rem;
        letter-spacing: -0.02em;
        text-transform: none;
      }
      .section-heading p {
        margin: 0;
        color: var(--plant-muted);
        font-size: 0.85rem;
      }
      form {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.625rem;
        margin-bottom: 1rem;
        padding: 0.75rem;
        background: var(--plant-surface-soft);
        border: 1px solid var(--plant-border);
        border-radius: 0.85rem;
      }
      .primary-action {
        color: white;
        background: var(--plant-primary);
        border-color: var(--plant-primary);
      }
      .primary-action:hover:not(:disabled) {
        color: white;
        background: var(--plant-primary-hover);
        border-color: var(--plant-primary-hover);
      }
      .batch-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
        gap: 0.875rem;
      }
      .empty-state {
        padding: 2rem 1rem;
        color: var(--plant-muted);
        background: var(--plant-surface-soft);
        border: 1px dashed #cbd8cd;
        border-radius: 0.85rem;
        text-align: center;
      }
      .empty-state strong {
        display: block;
        margin-bottom: 0.25rem;
        color: var(--plant-text);
      }
      @media (max-width: 760px) {
        .overview {
          grid-template-columns: 1fr;
        }
      }
      @media (max-width: 520px) {
        header {
          align-items: flex-start;
        }
        .heading-actions {
          align-items: flex-end;
          flex-direction: column-reverse;
          gap: 0.4rem;
        }
        .connected {
          font-size: 0.6875rem;
        }
        form > * {
          width: 100%;
        }
        form select {
          min-width: 0;
        }
        .section-heading {
          flex-direction: column;
        }
      }
    `,
  ];

  // The same array until a batch is created or cleared: the readings do not re-render the
  // list, and a batch that changes phase re-renders only its card
  batches = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.batches,
  });

  renders = 0;

  #create(ev: SubmitEvent) {
    ev.preventDefault();
    const formula = new FormData(ev.target as HTMLFormElement).get('formula') as string;
    plant.send({ type: 'batch.create', formula });
  }

  override render() {
    return html`
      <header>
        <div>
          <p class="eyebrow">Production control</p>
          <h1>Feed mill</h1>
          <p class="subtitle">Live status of sensors, alarms, and active batches</p>
        </div>
        <div class="heading-actions">
          <span class="connected">Sensors connected</span>
          <alarm-badge></alarm-badge>
        </div>
      </header>
      <section class="overview" aria-label="Plant status">
        <sensor-panel></sensor-panel>
        <alarm-list></alarm-list>
      </section>
      <section class="panel batches-panel" aria-labelledby="batches-title">
        <div class="section-heading">
          <div>
            <h2 id="batches-title">Production batches</h2>
            <p>Create a batch and follow it through each stage.</p>
          </div>
        </div>
        <form @submit=${this.#create}>
          <label class="visually-hidden" for="formula">Batch formula</label>
          <select id="formula" name="formula" aria-label="Batch formula">
            ${FORMULAS.map((formula) => html`<option>${formula}</option>`)}
          </select>
          <button class="primary-action">Create batch</button>
          <button type="button" @click=${() => plant.send({ type: 'batch.clearFinished' })}>
            Clear finished batches
          </button>
        </form>
        <div class="batch-grid">
          ${this.batches.value.length
            ? repeat(
                this.batches.value,
                (batch) => batch.getSnapshot().context.id,
                (batch) => html`<batch-card .actor=${batch}></batch-card>`,
              )
            : html`<div class="empty-state">
                <strong>No active batches yet</strong>
                Create a batch to start production.
              </div>`}
        </div>
        <small class="renders">${++this.renders} list updates</small>
      </section>
    `;
  }
}
