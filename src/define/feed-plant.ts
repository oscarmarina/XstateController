import { AlarmBadge } from '../plant/AlarmBadge.js';
import { AlarmList } from '../plant/AlarmList.js';
import { BatchCard } from '../plant/BatchCard.js';
import { FeedPlant } from '../plant/FeedPlant.js';
import { SensorPanel } from '../plant/SensorPanel.js';

window.customElements.define('alarm-badge', AlarmBadge);
window.customElements.define('alarm-list', AlarmList);
window.customElements.define('batch-card', BatchCard);
window.customElements.define('sensor-panel', SensorPanel);
window.customElements.define('feed-plant', FeedPlant);

declare global {
  interface HTMLElementTagNameMap {
    'alarm-badge': AlarmBadge;
    'alarm-list': AlarmList;
    'batch-card': BatchCard;
    'sensor-panel': SensorPanel;
    'feed-plant': FeedPlant;
  }
}
