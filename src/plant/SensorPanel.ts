import { html, LitElement } from 'lit';
import { UseSelector } from '../../xstate-lit/src/index.js';
import { plant } from './plant.js';
import { LIMITS } from './plantMachine.js';
import { styles } from '../styles/plant-styles.css.js';

/** The live readings: the one element that has to render on every reading. */
export class SensorPanel extends LitElement {
  static override styles = [styles];

  // A new object on every reading, and only on a reading
  sensors = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.sensors,
  });

  renders = 0;

  override render() {
    const { conditionerTemp, millLoad } = this.sensors.value;
    return html`
      <div class="panel">
        <h2>Sensors</h2>
        <ul>
          <li class=${conditionerTemp > LIMITS.conditionerTemp ? 'alarm' : ''}>
            Conditioner: <span data-sensor="conditionerTemp">${conditionerTemp.toFixed(1)}</span>
            °C
          </li>
          <li class=${millLoad > LIMITS.millLoad ? 'alarm' : ''}>
            Pellet mill load: <span data-sensor="millLoad">${millLoad.toFixed(1)}</span> %
          </li>
        </ul>
        <small class="renders">${++this.renders} renders</small>
      </div>
    `;
  }
}
