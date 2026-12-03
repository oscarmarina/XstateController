import { css, html, LitElement } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { UseSelector } from '../../xstate-lit/src/index.js';
import { plant } from './plant.js';
import { styles } from '../styles/plant-styles.css.js';

export const FORMULAS = ['Broiler starter', 'Layer mash', 'Dairy cattle', 'Medicated piglet'];

/**
 * The operator's screen. It lists the batches the plant spawns and gives each card its actor.
 * The header badge, the sensors and the alarms observe the plant on their own.
 */
export class FeedPlant extends LitElement {
  static override styles = [
    styles,
    css`
      :host {
        width: min(60rem, 100% - 2rem);
        margin: 1rem auto;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
        gap: 1rem;
        margin-block: 1rem;
      }
      form {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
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
        <h1>Feed mill</h1>
        <alarm-badge></alarm-badge>
      </header>
      <div class="grid">
        <sensor-panel></sensor-panel>
        <alarm-list></alarm-list>
      </div>
      <section class="panel">
        <h2>Batches</h2>
        <form @submit=${this.#create}>
          <select name="formula" aria-label="Formula">
            ${FORMULAS.map((formula) => html`<option>${formula}</option>`)}
          </select>
          <button>New batch</button>
          <button type="button" @click=${() => plant.send({ type: 'batch.clearFinished' })}>
            Clear finished
          </button>
        </form>
        <div class="grid">
          ${repeat(
            this.batches.value,
            (batch) => batch.getSnapshot().context.id,
            (batch) => html`<batch-card .actor=${batch}></batch-card>`,
          )}
        </div>
        <small class="renders">${++this.renders} renders</small>
      </section>
      <slot></slot>
    `;
  }
}
