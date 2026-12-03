import { setup, types } from 'xstate';

/** How long each automatic phase lasts in the demo. */
export const PHASE_MS = 1500;

/**
 * One production batch: the plant spawns it and only lists it. The batch knows its own steps:
 * the automatic phases run on timers, and the operator starts it and decides after the quality
 * inspection.
 */
export const batchMachine = setup({
  schemas: {
    input: types<{ id: number; formula: string }>(),
    context: types<{ id: number; formula: string }>(),
    events: {
      start: types<void>(),
      release: types<void>(),
      hold: types<void>(),
      rework: types<void>(),
      discard: types<void>(),
    },
  },
  delays: {
    phase: () => PHASE_MS,
  },
}).createMachine({
  context: ({ input }) => ({ id: input.id, formula: input.formula }),
  initial: 'waiting',
  states: {
    waiting: { on: { start: { target: 'dosing' } } },
    dosing: { after: { phase: { target: 'mixing' } } },
    mixing: { after: { phase: { target: 'pelleting' } } },
    pelleting: { after: { phase: { target: 'cooling' } } },
    cooling: { after: { phase: { target: 'inspection' } } },
    // Moisture and pellet durability: the operator releases the batch or holds it
    inspection: {
      on: {
        release: { target: 'bagging' },
        hold: { target: 'held' },
      },
    },
    held: {
      on: {
        rework: { target: 'mixing' },
        discard: { target: 'discarded' },
      },
    },
    bagging: { after: { phase: { target: 'done' } } },
    done: { type: 'final' },
    discarded: { type: 'final' },
  },
});
