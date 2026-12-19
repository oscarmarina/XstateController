# XState v5 → v6 Migration Guide

> This guide records the original migration from XState v5 (`^5.32.5`, commit `c9bb982`) to
> v6 (`^6.0.0-alpha.59`). The v6 examples reflect the repository implementation at that time;
> the v5 blocks are reconstructed reference versions. The package has since moved to
> `xstate@^6.0.0-beta.13`; see [Current implementation notes](#7-current-implementation-notes).

---

## 1. Machine Creation

### v5 — `setup()` with `assign` import

```ts
// src/counterMachine.ts — v5
import { setup, assign } from 'xstate';

export const counterMachine = setup({
  types: {
    context: {} as { counter: number; event: unknown },
    events: {} as { type: 'INC' } | { type: 'DEC' } | { type: 'TOGGLE' },
  },
  actions: {
    increment: assign({
      counter: ({ context }) => context.counter + 1,
      event: ({ event }) => event,
    }),
    decrement: assign({
      counter: ({ context }) => context.counter - 1,
      event: ({ event }) => event,
    }),
  },
  guards: {
    isNotMax: ({ context }) => context.counter < 10,
    isNotMin: ({ context }) => context.counter > 0,
  },
}).createMachine({
  id: 'counter',
  context: { counter: 0, event: undefined },
  initial: 'enabled',
  states: {
    enabled: {
      on: {
        INC: { actions: { type: 'increment' }, guard: { type: 'isNotMax' } },
        DEC: { actions: { type: 'decrement' }, guard: { type: 'isNotMin' } },
        TOGGLE: { target: 'disabled' },
      },
    },
    disabled: {
      on: { TOGGLE: { target: 'enabled' } },
    },
  },
});
```

### v6 — no `assign`, transition functions instead

```ts
// src/counterMachine.ts — v6
import { setup, types } from 'xstate';

const counterSetup = setup({
  // v6: `schemas` (Standard Schema). `types<T>()` is type-only, no runtime validation.
  schemas: {
    context: types<{ counter: number }>(),
    events: {
      INC: types<void>(),
      DEC: types<void>(),
      TOGGLE: types<void>(),
    },
  },
  guards: {
    canIncrement: ({ context }) => context.counter < 10,
    canDecrement: ({ context }) => context.counter > 0,
  },
  delays: {
    backoff: ({ context }) => context.counter * 1000,
  },
});

export const counterMachine = counterSetup.createMachine({
  context: { counter: 0 },
  initial: 'enabled',
  states: {
    enabled: {
      on: {
        // Transition functions: return the next `context`, or `undefined` to ignore the event
        INC: ({ context, guards }) =>
          guards.canIncrement({ context })
            ? { context: { counter: context.counter + 1 } }
            : undefined,
        DEC: ({ context, guards }) =>
          guards.canDecrement({ context })
            ? { context: { counter: context.counter - 1 } }
            : undefined,
        TOGGLE: { target: 'disabled' },
      },
    },
    disabled: {
      after: {
        backoff: { target: 'enabled' },
      },
      on: {
        TOGGLE: { target: 'enabled' },
      },
    },
  },
});
```

**Key changes:**
| v5 | v6 |
|---|---|
| `import { setup, assign } from 'xstate'` | `import { setup, types } from 'xstate'` |
| `setup({ types: { context: {} as C, events: {} as E } })` | `setup({ schemas: { context: types<C>(), events: { INC: types<void>(), ... } } })` — events are a map keyed by `type` |
| Actions declared as `assign({ key: fn })` inside `setup({ actions })` | Transition functions return updates such as `{ context: {...} }`; guards can be read from `setup` |
| Transitions use `{ actions: { type }, guard: { type } }` | Transitions can use **functions** that call `guards.xxx({ context })` and return `{ context: {...} }` |
| `assign` is a named export | `assign` is **not** exported in v6 |
| String target shorthand `TOGGLE: 'disabled'` | Use `{ target: 'disabled' }` (the string shorthand is rejected by the v6 types) |

> **`types` vs `schemas`:** v6 `setup()` does not have a `types` option. When `guards`/`delays`
> are present TypeScript does not report it as an unknown property, but it is ignored: `context`,
> `event` and `guards` stay untyped (hence the `any`/casts that were needed before). `schemas` takes
> any [Standard Schema](https://standardschema.dev) (Zod, Valibot, ArkType...) for runtime validation,
> or `types<T>()` from `xstate` for type-only declarations. With `schemas`, transition functions
> can be written inline and are fully typed, and `actor.send()` rejects unknown events or payloads.

---

## 2. Feedback Machine — inline `assign`

### v5

```ts
// src/feedbackMachine.ts — v5
import { assign, setup } from 'xstate';

export const feedbackMachine = setup({
  types: {
    context: {} as { feedback: string },
    events: {} as
      | { type: 'feedback.good' }
      | { type: 'feedback.bad' }
      | { type: 'feedback.update'; value: string }
      | { type: 'submit' }
      | { type: 'close' }
      | { type: 'back' }
      | { type: 'restart' },
  },
  guards: {
    feedbackValid: ({ context }) => context.feedback.length > 0,
  },
}).createMachine({
  id: 'feedback',
  initial: 'prompt',
  context: { feedback: '' },
  states: {
    prompt: {
      on: {
        'feedback.good': 'thanks',
        'feedback.bad': 'form',
      },
    },
    form: {
      on: {
        'feedback.update': {
          actions: assign({ feedback: ({ event }) => event.value }),
        },
        back: { target: 'prompt' },
        submit: { guard: 'feedbackValid', target: 'thanks' },
      },
    },
    thanks: {},
    closed: {
      on: {
        restart: { target: 'prompt', actions: assign({ feedback: '' }) },
      },
    },
  },
  on: { close: '.closed' },
});
```

### v6

```ts
// src/feedbackMachine.ts — v6
import { setup, types } from 'xstate';

const feedbackSetup = setup({
  // v6: `schemas` (Standard Schema). `types<T>()` is type-only, no runtime validation.
  schemas: {
    context: types<{ feedback: string }>(),
    events: {
      'feedback.good': types<void>(),
      'feedback.bad': types<void>(),
      'feedback.update': types<{ value: string }>(),
      submit: types<void>(),
      close: types<void>(),
      back: types<void>(),
      restart: types<void>(),
    },
  },
  guards: {
    feedbackValid: ({ context }) => context.feedback.length > 0,
  },
});

export const feedbackMachine = feedbackSetup.createMachine({
  id: 'feedback',
  initial: 'prompt',
  context: { feedback: '' },
  states: {
    prompt: {
      on: {
        'feedback.good': { target: 'thanks' },
        'feedback.bad': { target: 'form' },
      },
    },
    form: {
      on: {
        'feedback.update': ({ event }) => ({ context: { feedback: event.value } }),
        back: { target: 'prompt' },
        submit: ({ context, guards }) =>
          guards.feedbackValid({ context }) ? { target: 'thanks' } : undefined,
      },
    },
    thanks: {},
    closed: {
      on: {
        restart: () => ({ target: 'prompt', context: { feedback: '' } }),
      },
    },
  },
  on: {
    close: { target: '.closed' },
  },
});
```

---

## 3. Controller — `UseMachine`

### v5

```ts
// xstate-lit/src/UseMachine.ts — v5
get snapshot(): SnapshotFrom<TMachine> | undefined {
  return this.actorRef?.getSnapshot?.();
}
```

### v6

```ts
// xstate-lit/src/UseMachine.ts — v6
get snapshot(): SnapshotFrom<TMachine> | undefined {
  return this.actorRef?.getSnapshot(); // no optional chaining on method call
}
```

Only one change: `getSnapshot?.()` → `getSnapshot()`. The method is guaranteed to exist in v6.

---

## 4. Components — `InspectionEvent` type

### v5 — `CounterElement.ts`

```ts
// v5
import { type InspectionEvent, type SnapshotFrom } from 'xstate';

#inspectEvents(inspEvent: InspectionEvent) {
  if (
    inspEvent.type === '@xstate.snapshot' &&
    inspEvent.event.type === 'xstate.stop'
  ) { /* ... */ }
}
```

### v6

```ts
// v6 — InspectionEvent is still exported, but does not include @xstate.snapshot
import { type InspectionEvent, type SnapshotFrom } from 'xstate';

type SnapshotInspectionEvent = {
  type: '@xstate.snapshot';
  event?: { type: string };
};

#inspectEvents(inspEvent: InspectionEvent | SnapshotInspectionEvent) {
  if (
    inspEvent.type === '@xstate.snapshot' &&
    inspEvent.event?.type === 'xstate.stop'
  ) { /* ... */ }
}
```

In `xstate@6.0.0-alpha.59`, `InspectionEvent` is still exported. However, its
type union does not correctly include the `@xstate.snapshot` event, even though
the runtime can pass it to `options.inspect`. Extend the type locally with the
snapshot event rather than degrading the entire parameter to `any`. The `event`
property should be treated as optional.

Starting with alpha.60, the inspection protocol changed: `InspectionEvent` uses
`@xstate.transition` (which carries a snapshot) instead of a separate
`@xstate.snapshot` event. This workaround is specific to alpha.59 and should
not be carried forward unchanged. For the alpha.65 event shape and the current
repository status, see [Inspection events in alpha.65](#inspection-events-in-alpha65).

---

## 5. Components — `FeedbackElement` and `@statelyai/inspect`

### v5

```ts
// src/FeedbackElement.ts — v5
import { createBrowserInspector } from '@statelyai/inspect';

const { inspect } = createBrowserInspector({ autoStart: false });

export class FeedbackElement extends LitElement {
  feedbackController = new UseMachine(this, {
    machine: feedbackMachine,
    options: { inspect },
  });
}
```

### v6

```ts
// src/FeedbackElement.ts — v6
// @statelyai/inspect removed — incompatible peer dep (needs xstate@^5)
export class FeedbackElement extends LitElement {
  feedbackController = new UseMachine(this, {
    machine: feedbackMachine,
    options: { inspect: this.#inspectEventsHandler },
    callback: this.#callbackHandler,
  });
}
```

`@statelyai/inspect@0.7.2` requires `xstate@^5`, so it cannot be used with v6.
The application code no longer imports or calls it and uses the built-in
`options.inspect` callback instead. The unused `@statelyai/inspect` dependency
has since been removed from `package.json`.

---

## 6. Package Dependencies

### v5 — `package.json`

```json
{
  "dependencies": {
    "@statelyai/inspect": "^0.7.2",
    "lit": "^3.3.3",
    "xstate": "^5.32.5"
  }
}
```

### v6

```json
{
  "dependencies": {
    "lit": "^3.3.3",
    "xstate": "^6.0.0-alpha.59"
  }
}
```

- At the time of migration, `xstate` was bumped from `^5.32.5` to `^6.0.0-alpha.59`
- Application code stopped using `@statelyai/inspect` (incompatible with xstate v6); the dependency has since been removed from the manifest.

The dependency example above is the migration-time snapshot, not the current
manifest. The current package uses `xstate@^6.0.0-beta.13` and no longer lists
`@statelyai/inspect`.

---

## 7. Current implementation notes

These changes happened after the original alpha.59 migration examples (alpha.65 through
beta.13). They describe the current repository implementation and should not be read as
differences that apply to every XState v6 release.

### Inspection events in alpha.65

The alpha.65 `InspectionEvent` union contains `@xstate.actor` and
`@xstate.transition`. A transition event includes the resulting `snapshot`; an
actor stop is reflected by `snapshot.status === 'stopped'`. There is no separate
`@xstate.snapshot` inspection event in this protocol.

```ts
import type { InspectionEvent } from 'xstate';

function inspect(event: InspectionEvent) {
  if (
    event.type === '@xstate.transition' &&
    event.snapshot.status === 'stopped'
  ) {
    // Handle the actor stopping.
  }
}
```

`src/CounterElement.ts` uses the `InspectionEvent` type. `src/FeedbackElement.ts`
no longer carries inspector code.

### Changes in 6.0.0-beta.2

The repository moved to `xstate@^6.0.0-beta.2` here. The alpha.65 notes in this
section still apply. The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.2>)
contain one breaking change that affects persisted data:

- Serialized output no longer uses field names starting with `$` or `_`:
  `{ $actor }` → `{ '@actor' }`, `_nextTimerId` → `nextTimerId`,
  `_nextActorIds` → `nextActorIds`, `_stateInputs` → `stateInputs`,
  `$error` → `@error`, `$stateNode` → `@stateNode`, `$systemMapper` → `@systemMapper`.
- Snapshots written by beta.1 still restore (`restoreActor`,
  `restoreMachineSnapshot` and `systemTransition` read both shapes); new
  snapshots use only the new names. Any schema that validates persisted
  snapshots must use the new names.

Impact here: `UseMachine` with `reconnect: 'restore'` treats the snapshot from
`getPersistedSnapshot()` as opaque and passes it to `restoreActor`, so no code
changes were needed. Only snapshots you store outside the element (for example
in a database) and validate by shape are affected.

Other changes in the release (`createFSM` fixes, inline-invoke `onDone.event.output`
typed as `unknown` without registered actors, `durable.checkpoint()`, inspector
`sent[]` memory fix) do not touch APIs used by this repository.

### Changes in 6.0.0-beta.3

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.3>)
do not require code changes here:

- Callback, event observable, listener and subscription actors process the
  events they send to their parent in their own transitions. This changes what
  inspection and those actors' subscribers see. `UseMachine` subscribes only to
  the root machine actor, and the machines here have no such children.
- `xstate/fsm` gains `always` transitions and now requires object targets
  (`{ target: 'ready' }`). `xstate/fsm` is not used here, and the machines
  already use object targets because v6 rejects the string shorthand.
- Delayed events are handled before `always` transitions, as in v5. Neither
  machine has `always` transitions, so the counter's `after: { backoff }`
  is unaffected.
- Targetless transitions with `reenter: true` no longer run entry actions.
  Neither machine uses `reenter`. Their targetless transitions (`INC`, `DEC`,
  `feedback.update`) only return `context`, which already ran no entry or exit
  actions.

### Changes in 6.0.0-beta.4

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.4>)
contain only patch changes and require no code changes here:

- `snapshot.can()` no longer throws when a transition calls `enq.spawn()` with
  a registered actor name. `UseMachine`'s `can` proxy calls `snapshot.can()`,
  so `controller.can.X()` now works for those transitions too
  (`test/UseMachine.test.ts` covers it; it fails on beta.3).
- Timers: each scheduling now has an `occurrence`, and an `xstate.timer`
  notification only fires the pending timer with the same occurrence. Before,
  a notification from a cancelled timer could fire a replacement with the same
  id early, but only if the old timer fired while the actor was still
  processing the events that cancelled and replaced it (the release's tests
  advance a `SimulatedClock` from inside an action). With the native
  `setTimeout` clock that cannot happen: a timer callback never runs in the
  middle of synchronous event processing, and leaving a state clears its
  timeouts. So the counter's `after: { backoff }`, restored or not, was not
  affected, and there is no regression test for it here. Only custom timer
  hosts (none here) must now keep the key's `occurrence`, and Effect snapshot
  schemas must keep `nextTimerOccurrence`. `UseMachine` passes the persisted
  snapshot through unchanged.
- `self.on(...)` in machine callbacks is typed from `schemas.emitted`. The
  machines here emit with `enq.emit` and `UseMachine` listens with
  `actor.on('*', ...)`, which was already typed.
- Not used here: eventless (`always`) transition functions are evaluated once
  per microstep; invoke `input` sees the context patch returned by the state's
  `entry`; ancestor context refinements are checked for descendant targets,
  and unknown literal targets returned by choice functions are type errors.

### Changes in 6.0.0-beta.5

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.5>)
require no code changes here. The two changes to transition semantics only
apply to parallel states, and neither machine has one:

- Breaking (v6 beta): a transition between parallel regions now exits and
  reenters the common parallel state, as in SCXML: the other regions restart,
  entry and exit run again, and invoked actors in exited states stop.
- Event transitions are selected from each active leaf in parallel states,
  in definition order, as `always` transitions already were.

Other changes do not touch APIs used by this repository:

- Machine configs accept `route: true`, and transition functions can raise
  `{ type: 'xstate.route', to: '#id' }`.
- Duration strings without a number (`'s'`, `'.s'`) are rejected instead of
  read as 0 ms. The counter's delay is the `backoff` function, not a string.
- `waitFor` rejects when its predicate throws and releases its timer and
  subscriptions. Neither the controller nor the tests use `waitFor`.
- The docs explain when a completing machine captures its `output`, and
  pure-transition snapshot lineages release memory sooner. Neither machine
  has final states with `output`, and `UseMachine` uses `createActor`, not
  the pure `transition` API.

### Changes in 6.0.0-beta.6

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.6>)
add typed transition rejections, which this repository now uses:

- `schemas.rejections` declares the reasons, a transition function refuses an
  event with `reject([...])`, and `snapshot.check(event)` returns
  `'accepted'`, `'unhandled'`, or `'rejected'` / `'partial'` with the reasons,
  without running the transition. A rejected event also makes `can()` return
  `false`. `UseMachine` exposes it as `controller.check.X(payload)`, a stable
  proxy shaped like `trigger` and `can` (`ControllerCheck`). The counter's
  `INC` / `DEC` and the feedback form's `submit` now return
  `reject([...])` instead of `undefined`, and the components show the reason.

Other changes do not touch APIs used by this repository:

- `xstate test` can sample event payloads from JSON Schemas (`generate`).
- `durable.inspect(observer)` subscribes to a durable execution's inspection.
- `actor.simulate.childDone({ id, output })` finishes an invoked child in
  tests. Neither machine invokes actors.
- `invoke.onSnapshot` types `event.snapshot` from the registered actor, and
  named action, guard and actor overrides in `setup(...).createMachine(...)`
  are checked against their setup types. Neither machine uses them.

### Changes in 6.0.0-beta.7

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.7>)
contain only patch changes and require no code changes here:

- Partial wildcard descriptors include the bare prefix in their types:
  `'feedback.*'` also matches `feedback`. `feedbackMachine` names its events
  `feedback.good`, `feedback.bad` and `feedback.update`, but handles each one
  by its full name and has no `feedback` event, and `UseMachine.on` only
  accepts an exact type or the full `'*'` wildcard.
- Targeting the machine root from a descendant resets its children and keeps
  the root active. Neither machine targets the root; `close: { target: '.closed' }`
  goes from the root to a child.
- Not used here: callback actor cleanup on `sendBack` reentry, durable timer
  deadlines with a host clock behind the recorded time (`UseMachine` restores
  with the same browser clock), and `machineFromJSON` with `@xstate.assign`.

#### Note for machines used with `UseMachine`

The wildcard change is not about the controller (`trigger`, `can` and `check`
use exact event names), but it can break the compilation of the machines
passed to it. It only matters when a machine has an event named like the
prefix (`feedback`) next to the prefixed ones (`feedback.good`): a
`'feedback.*'` handler now receives `feedback` too, so reading a payload that
only the prefixed events carry needs `event.type` checked first:

```ts
events: {
  feedback: types<void>(),
  'feedback.good': types<{ score: number }>(),
  'feedback.bad': types<{ score: number }>(),
},
// ...
on: {
  // beta.7: error, `score` does not exist on the `feedback` event
  'feedback.*': ({ event }) => ({ context: { score: event.score } }),

  // Narrow it first
  'feedback.*': ({ event }) =>
    event.type === 'feedback' ? undefined : { context: { score: event.score } },
},
```

The types now match the runtime, which already delivered `feedback` to
`'feedback.*'`: a handler that read `event.score` got `undefined` for it.

### Changes in 6.0.0-beta.8

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.8>)
require no code changes here. Two of them reach `UseMachine` through the
`createActor` options it passes on:

- `input: undefined` is a compile-time error when the machine requires input,
  in `createActor` and therefore in `UseMachine` (`options` in the
  constructor and the `options` property). Before, it compiled and failed
  when the machine read `input`.
- An `onUnhandledEvent` callback in the actor options now replaces the
  development warning for an event no transition handles, instead of running
  next to it. Passed in `options`, it applies to every actor the controller
  creates (on each connection, restored or not). The README documents it
  next to `trigger`.

Checked, with no change needed:

- Actor failures are reported at most once, and a late subscription with an
  `error` callback can suppress a pending report. `UseMachine` subscribes
  before `start()`, so it is never late: with `onError` the error is handled,
  without it XState reports it once.
- Not used here: compound duration strings in delays (`'1h10m10s'`) and
  timers beyond the native limit (the counter's delay returns milliseconds),
  `getTransitionEntrySet` in `xstate/graph`, and the cheaper type checking
  of `setup({ states })`.

### Changes in 6.0.0-beta.9 to 6.0.0-beta.11

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.9>,
<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.10>,
<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.11>)
require no code changes here.

#### Invariants and `ensures` (beta.9, experimental)

A machine can declare `invariants` at its root, checked on every settled
snapshot, and a transition function can return `ensures`, checked on its
before and after snapshots. A failed check throws a `ContractViolationError`
(`kind`, `assertion`), also in production builds. What it means for
`UseMachine`, checked with a test:

- `can.X()` and `check.X()` do not evaluate them: an event that breaks an
  invariant is still `true` / `'accepted'`.
- Sending it puts the actor in `'error'`: `onError` receives the
  `ContractViolationError`, and a new actor is created when the host
  connects again (with `'restore'` too: an actor in `'error'` restarts).
- An initial context, or a snapshot given to `restoreActor`, that breaks an
  invariant creates the actor in `'error'`.

They are assertions against bugs, not rules for the UI: the counter's limits
and the feedback form's required comment stay as `reject([...])`, which `can`
and `check` see. Neither machine uses them. For an actor observed with
`UseSelector`, nobody restarts it: a broken invariant leaves a shared actor in
`'error'` for every observer.

#### Other changes

Not used here:

- `invoke.input` typing next to `onDone` (beta.9): neither machine invokes.
- A smaller `xstate` bundle (beta.9), with no API change.
- `machineFromJSON` keeps `__proto__` keys (beta.10).
- `assertEvent` narrows generic event parameters (beta.11): the machines
  handle each event by name.
- A literal `always` with no target throws in `xstate/fsm` (beta.11).
- `getPersistedSnapshot()` keeps a child whose id is `__proto__` (beta.11).
  `reconnect: 'restore'` uses it, but no child here has that id.

### Changes in 6.0.0-beta.12

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.12>)
report transition rejections after an event is sent:

- A machine emits the built-in `xstate.rejection` event (`{ event, rejections }`)
  each time it refuses an event with `reject(...)`, typed on `Actor.on` from
  `schemas.rejections` and `schemas.events`. XState excludes it from `'*'`
  listeners (`actor.on('*', ...)` only receives the machine's own emitted
  events) and from `EmittedFrom<TMachine>`, so `EmittedEventMap` is unchanged.
  Both `UseMachine` and `UseSelector` now subscribe to `actor.on('xstate.rejection', ...)`
  next to `'*'` and deliver it only to `'xstate.rejection'` handlers (never to
  `'*'` or `dispatchEmitted`), keeping those handlers across reconnections and
  actor changes. Note that in beta.12 XState declares the `'xstate.rejection'`
  overload on `Actor`, not yet on `ActorRef`, so `UseSelector.on('xstate.rejection', ...)`
  is typed when observing an `Actor` (such as `plant`).
- `createActor` (and `restoreActor`) accepts an `onRejection(event, rejections, snapshot)`
  callback in `ActorOptions`, with the same typed `{ source, reasons }` groups
  as `snapshot.check(event)`. Passed in `UseMachine`'s `options`, it applies to
  every actor the controller creates (`'restart'` and `'restore'`).
- `@xstate.transition` inspection events carry a `rejections` field (empty when
  nothing rejected the event), visible in `CounterElement`'s `inspect` handler.

Other changes do not require changes here:

- `invoke.onRejection` (`xstate.rejection.actor`, with `relayRejections` kept
  across `getPersistedSnapshot()` / `restoreActor`), `enq.listen(child, 'xstate.rejection', mapper)`,
  and `xstate.rejection` effects in pure `transition(...)` / `systemTransition(...)`.
- A clearer development error when persisting an inline `enq.spawn(...)` actor
  instead of a source registered in `actors`. `plantMachine` spawns
  `batchMachine` inline, which is fine because `plant` is a module-level actor
  and is not persisted.

### Changes in 6.0.0-beta.13

The release notes
(<https://github.com/statelyai/xstate/releases/tag/xstate%406.0.0-beta.13>)
require no code changes here. The controllers depend on `Actor.subscribe`,
`on`, the emitted-event dispatch, `select` and `getSnapshot`; their compiled
code is unchanged from beta.12. `Actor.stop()` only adds the rejection of
pending `ask` requests. Checked against beta.13:

- Spawning inline logic still makes `getPersistedSnapshot()` throw `E41`, and
  an `ActorRef` kept in context still persists as `{ "@actor": address }`.
- `'xstate.rejection'` is still typed on `Actor.on` but not on `ActorRef.on`.
- A child's own transitions still do not notify its parent's observers; only
  its completion does (through the done event).

Not used here:

- `actor.ask(event)`, `schemas.replies`, `enq.reply(...)` and `enq.ask(...)`
  for request and response. `UseMachine` exposes the actor, so `ask` is
  available through `controller.actor`; `UseSelector` remains read-only.
- Transition functions under an object's `to` property, typed choice
  transitions, and `input` typed in invoke and state `onDone`/`onError`/`always`
  callbacks.
- Exact fractional ISO 8601 and compound durations: the machines use named
  delays that return milliseconds.
- Targeting an active parallel region by id keeps it active: no machine here
  has parallel regions.
- Smaller bundles and faster transitions with many children or parallel
  regions, with no API change.

### Required actor input in `UseMachine`

Alpha.65 exports `RequiredActorOptionsKeys` and `RequiredActorOptionsFor` to
express when actor creation needs `{ input }` (or a persisted `{ snapshot }`).
`xstate-lit/src/UseMachine.ts` applies those types to the controller constructor
options and its `options` property. This makes a missing required input a
compile-time error, including when the controller creates a fresh actor after
the host reconnects. Since 6.0.0-beta.8, `{ input: undefined }` is rejected
too.

The private `#createActor()` method contains one type assertion because
TypeScript cannot resolve `createActor`'s conditional options signature while
`TMachine` is generic. The constructor and property types enforce the required
options before that internal call.

### `snapshot.can()` in the UI

The counter and feedback components use `snapshot.can(event)` to disable controls
when the current snapshot cannot handle an event. For the counter, this disables
decrement at zero, increment at ten, and both controls in the disabled state.
This is a UI convenience; the machine's transition logic remains responsible
for ignoring invalid events.

Since 6.0.0-beta.6 the transitions refuse those events with `reject([...])`,
and the components read the reason with `controller.check.X()`
(`snapshot.check(event)`): the counter shows the limit it reached and the
feedback form says a comment is required.

---

## Summary

| Area | v5 | v6 |
|---|---|---|
| **Import** | `import { setup, assign } from 'xstate'` | `import { setup } from 'xstate'` |
| **`assign`** | Named export, used inside `setup({ actions })` | **Not exported** — use `{ context: {...} }` return from transition functions |
| **Guards** | `{ guard: 'name' }` or `{ guard: { type } }` in config | Inline `guards.xxx({ context })` inside transition functions |
| **Transition actions** | `{ actions: { type } }` in config | Function transitions returning `{ context }` or `{ target, context }` |
| **`getSnapshot`** | `actorRef?.getSnapshot?.()` | `actorRef?.getSnapshot()` |
| **`InspectionEvent`** | Exported from `xstate` | The original alpha.59 example extends it for `@xstate.snapshot`; alpha.60+ uses `@xstate.transition` with a snapshot |
| **`@statelyai/inspect`** | Compatible | Incompatible (requires xstate v5) |
| **`FeedbackElement`** | Constructor-assigned controller | Field-initialized controller with callback |
| **TypeScript** | `setup({ types: { context: {} as C, events: {} as E } })` | `setup({ schemas: { context: types<C>(), events: { NAME: types<Payload>() } } })` (Standard Schema) |
