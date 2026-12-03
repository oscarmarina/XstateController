import type { PlantActor, Sensors } from './plantMachine.js';

type Feed = {
  /** Milliseconds between readings. */
  interval?: number;
  /** A number in `[0, 1)`, `Math.random` by default. */
  random?: () => number;
};

/** A value that wanders around `target`, pulled back a little on each reading. */
const drift = (value: number, target: number, noise: number, random: () => number) =>
  Math.round((value + (target - value) * 0.05 + (random() - 0.5) * noise) * 10) / 10;

/** The next reading from the current one. Now and then it goes over a limit. */
export const nextReading = (sensors: Sensors, random: () => number): Sensors => ({
  conditionerTemp: drift(sensors.conditionerTemp, 82, 6, random),
  millLoad: drift(sensors.millLoad, 80, 10, random),
});

/**
 * Simulates the sensors: a reading every `interval` ms, sent to the plant as `sensors.reading`.
 * Returns a function that stops the feed.
 */
export const startSensorFeed = (
  actor: Pick<PlantActor, 'send' | 'getSnapshot'>,
  { interval = 500, random = Math.random }: Feed = {},
): (() => void) => {
  const id = setInterval(() => {
    actor.send({
      type: 'sensors.reading',
      ...nextReading(actor.getSnapshot().context.sensors, random),
    });
  }, interval);
  return () => clearInterval(id);
};
