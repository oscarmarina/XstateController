import '../src/define/feed-plant.ts';
import { plant } from '../src/plant/plant.ts';
import { startSensorFeed } from '../src/plant/sensorFeed.ts';

// Simulated sensors: a reading every half second, sent to the global plant actor
startSensorFeed(plant);
