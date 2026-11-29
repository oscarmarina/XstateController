import { setup, types } from 'xstate';

const MIN = 0;
const MAX = 10;

const counterSetup = setup({
  // v6: `schemas` (Standard Schema). `types<T>()` is type-only, no runtime validation.
  schemas: {
    // `disabledUntil`: when the `disabled` state ends (epoch ms), so the UI can count down.
    // It is in `context`, so it is persisted and restored with the `after` timer it mirrors.
    context: types<{ counter: number; disabledUntil: number }>(),
    events: {
      INC: types<void>(),
      DEC: types<void>(),
      TOGGLE: types<void>(),
    },
    // The element's public events: `UseMachine` dispatches them on the host (`dispatchEmitted`)
    emitted: {
      counterchange: types<{ counter: number }>(),
      disabledchange: types<{ disabled: boolean; disabledUntil: number }>(),
    },
    // Why `INC` / `DEC` are refused: `reject([...])` in the transition, read with
    // `snapshot.check(event)` (`controller.check.INC()`) without running it
    rejections: {
      'counter.max': types<{ limit: number }>(),
      'counter.min': types<{ limit: number }>(),
    },
  },
  guards: {
    canIncrement: ({ context }) => context.counter < MAX,
    canDecrement: ({ context }) => context.counter > MIN,
  },
  delays: {
    backoff: ({ context }) => context.counter * 1000,
  },
});

export const counterMachine = counterSetup.createMachine({
  context: { counter: 0, disabledUntil: 0 },
  initial: 'enabled',
  states: {
    enabled: {
      on: {
        // Transition functions: return the next `context`, or `reject([...])` to refuse the
        // event with typed reasons (`can` is then `false`). The guard comes first: a function
        // that calls `enq` handles the event even when it returns nothing.
        INC: ({ context, guards, reject }, enq) => {
          if (!guards.canIncrement({ context })) {
            return reject([{ type: 'counter.max', limit: MAX }]);
          }
          const counter = context.counter + 1;
          enq.emit({ type: 'counterchange', counter });
          return { context: { counter } };
        },
        DEC: ({ context, guards, reject }, enq) => {
          if (!guards.canDecrement({ context })) {
            return reject([{ type: 'counter.min', limit: MIN }]);
          }
          const counter = context.counter - 1;
          enq.emit({ type: 'counterchange', counter });
          return { context: { counter } };
        },
        TOGGLE: { target: 'disabled' },
      },
    },
    disabled: {
      // The only clock read in the machine: the `after` timer below is scheduled with the same
      // `backoff`, so both end at the same instant
      entry: (args, enq) => {
        const disabledUntil = Date.now() + args.delays.backoff(args);
        enq.emit({ type: 'disabledchange', disabled: true, disabledUntil });
        return { context: { disabledUntil } };
      },
      // Not run when the actor stops (the host is disconnected): only on leaving `disabled`
      exit: (_, enq) => {
        enq.emit({ type: 'disabledchange', disabled: false, disabledUntil: 0 });
      },
      after: {
        backoff: { target: 'enabled' },
      },
      on: {
        TOGGLE: { target: 'enabled' },
      },
    },
  },
});
