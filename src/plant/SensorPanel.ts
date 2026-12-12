import { css, html, LitElement } from 'lit';
import { UseSelector } from '../../xstate-lit/src/index.js';
import { plant } from './plant.js';
import { LIMITS } from './plantMachine.js';
import { styles } from '../styles/plant-styles.css.js';

/** The live readings: the one element that has to render on every reading. */
export class SensorPanel extends LitElement {
  static override styles = [
    styles,
    css`
      h2 {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 1.15rem;
        color: var(--plant-text);
      }
      h2::after {
        color: var(--plant-muted);
        content: 'LIVE';
        font-size: 0.625rem;
        letter-spacing: 0.08em;
      }
      ul {
        display: grid;
        gap: 0.75rem;
      }
      li {
        padding: 0.875rem;
        background: var(--plant-surface-soft);
        border: 1px solid var(--plant-border);
        border-radius: 0.8rem;
      }
      li.alarm {
        background: var(--plant-danger-soft);
        border-color: #f0c4bd;
      }
      .metric-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 0.75rem;
      }
      .metric-name {
        color: var(--plant-muted);
        font-size: 0.8rem;
        font-weight: 600;
      }
      .reading {
        margin-top: 0.15rem;
        font-size: clamp(1.7rem, 3vw, 2rem);
        font-variant-numeric: tabular-nums;
        font-weight: 760;
        letter-spacing: -0.05em;
        line-height: 1.15;
      }
      .unit {
        margin-left: 0.2rem;
        color: var(--plant-muted);
        font-size: 0.9rem;
        font-weight: 600;
        letter-spacing: 0;
      }
      .status {
        flex: 0 0 auto;
        margin-top: 0.15rem;
        padding: 0.2rem 0.45rem;
        color: #236343;
        background: var(--plant-primary-soft);
        border-radius: 999px;
        font-size: 0.6875rem;
        font-weight: 700;
      }
      .alarm .status {
        color: var(--plant-danger);
        background: #ffe0db;
      }
      .meter {
        position: relative;
        height: 0.4rem;
        margin-top: 0.85rem;
        overflow: visible;
        background: #e4ebe5;
        border-radius: 999px;
      }
      .meter-fill {
        height: 100%;
        background: #48a875;
        border-radius: inherit;
        transition: width 180ms ease;
      }
      .alarm .meter-fill {
        background: var(--plant-danger);
      }
      .meter-threshold {
        position: absolute;
        top: -0.15rem;
        bottom: -0.15rem;
        width: 2px;
        background: #52635a;
        opacity: 0.65;
      }
      .threshold-label {
        display: flex;
        justify-content: space-between;
        margin-top: 0.4rem;
        color: var(--plant-muted);
        font-size: 0.6875rem;
      }
    `,
  ];

  // A new object on every reading, and only on a reading
  sensors = new UseSelector(this, {
    actor: plant,
    selector: (snapshot) => snapshot.context.sensors,
  });

  renders = 0;

  override render() {
    const { conditionerTemp, millLoad } = this.sensors.value;
    const conditionerAlarm = conditionerTemp > LIMITS.conditionerTemp;
    const millAlarm = millLoad > LIMITS.millLoad;
    return html`
      <div class="panel">
        <h2>Sensors</h2>
        <ul>
          <li class=${conditionerAlarm ? 'alarm' : ''}>
            <div class="metric-top">
              <div>
                <div class="metric-name">Conditioner temperature</div>
                <div class="reading">
                  <span data-sensor="conditionerTemp">${conditionerTemp.toFixed(1)}</span><span
                    class="unit"
                    >°C</span
                  >
                </div>
              </div>
              <span class="status">${conditionerAlarm ? 'Alert' : 'Normal'}</span>
            </div>
            <div
              class="meter"
              role="meter"
              aria-label="Conditioner temperature"
              aria-valuemin="0"
              aria-valuemax="110"
              aria-valuenow=${conditionerTemp.toFixed(1)}
              aria-valuetext="${conditionerTemp.toFixed(1)} degrees Celsius; threshold ${LIMITS.conditionerTemp}"
            >
              <div class="meter-fill" style="width:${Math.min(100, Math.max(0, conditionerTemp / 110 * 100))}%"></div>
              <span class="meter-threshold" style="left:${LIMITS.conditionerTemp / 110 * 100}%"></span>
            </div>
            <div class="threshold-label"><span>0 °C</span><span>Threshold ${LIMITS.conditionerTemp} °C</span></div>
          </li>
          <li class=${millAlarm ? 'alarm' : ''}>
            <div class="metric-top">
              <div>
                <div class="metric-name">Pellet mill load</div>
                <div class="reading">
                  <span data-sensor="millLoad">${millLoad.toFixed(1)}</span><span class="unit">%</span>
                </div>
              </div>
              <span class="status">${millAlarm ? 'Alert' : 'Normal'}</span>
            </div>
            <div
              class="meter"
              role="meter"
              aria-label="Pellet mill load"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow=${millLoad.toFixed(1)}
              aria-valuetext="${millLoad.toFixed(1)} percent; threshold ${LIMITS.millLoad} percent"
            >
              <div class="meter-fill" style="width:${Math.min(100, Math.max(0, millLoad))}%"></div>
              <span class="meter-threshold" style="left:${LIMITS.millLoad}%"></span>
            </div>
            <div class="threshold-label"><span>0 %</span><span>Threshold ${LIMITS.millLoad} %</span></div>
          </li>
        </ul>
        <small class="renders">${++this.renders} updates</small>
      </div>
    `;
  }
}
