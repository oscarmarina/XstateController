# @xstate/lit

This package contains utilities for using [XState](https://github.com/statelyai/xstate) with [Lit](https://github.com/litjs/lit).

- [Read the full documentation in the XState docs](https://xstate.js.org/docs/packages/xstate-lit/).
- [Read our contribution guidelines](https://github.com/statelyai/xstate/blob/main/CONTRIBUTING.md).

## Quick Start

1. Install `xstate` and `@xstate/lit`:

```bash
npm i xstate @xstate/lit
```

**Via CDN**

```html
<script src="https://unpkg.com/@xstate/lit/dist/xstate-lit.min.js"></script>
```

By using the global variable `XStatelit`

2. Import `UseMachine`

```ts
import { html, LitElement } from 'lit';
import { UseMachine } from '@xstate/lit';
import { createMachine } from 'xstate';

const toggleMachine = createMachine({
  id: 'toggle',
  initial: 'inactive',
  states: {
    inactive: {
      on: { TOGGLE: { target: 'active' } },
    },
    active: {
      on: { TOGGLE: { target: 'inactive' } },
    },
  },
});

export class ToggleComponent extends LitElement {
  toggleController = new UseMachine(this, {
    machine: toggleMachine,
  });

  private get _turn() {
    return this.toggleController.snapshot.matches('inactive');
  }

  override render() {
    return html`
      <button @click=${() => this.toggleController.send({ type: 'TOGGLE' })}>
        ${this._turn ? 'Turn on' : 'Turn off'}
      </button>
    `;
  }
}
```

`createMachine` is still exported in XState v6. Note that in v6 the string
shorthand for targets (`TOGGLE: 'active'`) is not accepted by the types; use
`{ target: 'active' }`. The v6 example below uses `setup(...).createMachine(...)`
with `schemas` to type context, events and named guards.

### Usage with XState v6

The `UseMachine` controller works with XState v6's new `setup` API and transition functions.
In v6, types are declared with `schemas` ([Standard Schema](https://standardschema.dev)) instead of
`types`. `types<T>()` from `xstate` is a type-only schema (no runtime validation); you can also use
Zod, Valibot, ArkType, etc. to validate at runtime.

```ts
import { html, LitElement } from 'lit';
import { UseMachine } from '@xstate/lit';
import { setup, types } from 'xstate';

const counterSetup = setup({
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
});

const counterMachine = counterSetup.createMachine({
  context: { counter: 0 },
  initial: 'enabled',
  states: {
    enabled: {
      on: {
        // `context`, `event` and `guards` are typed from `schemas`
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
      on: { TOGGLE: { target: 'enabled' } },
    },
  },
});

export class CounterElement extends LitElement {
  // The controller re-renders the element on every snapshot
  counterController = new UseMachine(this, { machine: counterMachine });

  override render() {
    const { can, trigger, snapshot } = this.counterController;
    return html`
      <span>Count: ${snapshot.context.counter}</span>
      <button ?disabled=${!can.INC()} @click=${() => trigger.INC()}>
        +
      </button>
      <button ?disabled=${!can.DEC()} @click=${() => trigger.DEC()}>
        -
      </button>
      <button @click=${() => trigger.TOGGLE()}>
        ${snapshot.matches('enabled') ? 'Disable' : 'Enable'}
      </button>
    `;
  }
}
```

### `trigger`, `can` and `check`

`trigger` sends typed events generated from `schemas.events`: `trigger.INC()`,
`trigger.RENAME({ label })`, like `send({ type: 'RENAME', label })`. It has the same signatures
as XState v6's `actor.trigger`, with one difference: XState's belongs to one actor, while the
controller's is a stable proxy (`ControllerTrigger`) that always sends to the current actor.

That matters because a new actor is created each time the host is connected again (stopped
actors cannot restart). `actor.trigger` kept from the first connection would send to a stopped
actor, and the event would be lost; `controller.trigger` can be kept or destructured safely.

`can` (`ControllerCan`) has the same shape, is also a stable proxy, and returns
`snapshot.can(event)` for the current actor: `can.INC()`,
`can.RENAME({ label })`. It is `false` when the transition function ignores the event (returns
`undefined`) or refuses it (returns `reject([...])`, below), or the actor has finished
(`'stopped'`, `'done'` or `'error'`), so `+` is disabled at 10, `-` at 0, and both in the
`disabled` state. The machine still rejects invalid events: `can` only drives the UI.

A `trigger` that no transition handles is ignored, and XState warns about it in development
builds. To handle it yourself (log it, show a message), pass `onUnhandledEvent` in `options`: it
receives the event and the unchanged snapshot, and replaces the warning (xstate
`6.0.0-beta.8`). Like the other `options`, it applies to every actor the controller creates:

```ts
new UseMachine(this, {
  machine: counterMachine,
  options: { onUnhandledEvent: (event, snapshot) => console.info('ignored', event.type) },
});
```

`check` (`ControllerCheck`) has the same shape and returns `snapshot.check(event)` for the
current actor, so the UI can say *why* an event would not be taken. A transition refuses an
event with typed reasons by returning `reject([...])`, declared in `schemas.rejections`
(xstate `6.0.0-beta.6`):

```ts
schemas: {
  rejections: { 'counter.max': types<{ limit: number }>() },
},
// ...
INC: ({ context, guards, reject }) =>
  guards.canIncrement({ context })
    ? { context: { counter: context.counter + 1 } }
    : reject([{ type: 'counter.max', limit: 10 }]),
```

```ts
const result = controller.check.INC();
// { status: 'accepted' }                      a transition would be taken (`can` is `true`)
// { status: 'unhandled' }                     nothing handles it, or the actor has finished
// { status: 'rejected' | 'partial', rejections: [{ source, reasons }] }
if (result.status === 'rejected') {
  const [reason] = result.rejections[0].reasons; // { type: 'counter.max'; limit: number }
}
```

Like `can`, `check` does not run the transition: no effects, no emitted events. `'partial'`
means other parallel regions accept the event.

Neither `can` nor `check` evaluates machine `invariants` or a transition's `ensures` (xstate
`6.0.0-beta.9`, experimental). Those are assertions against bugs: an event that breaks one is
still `accepted`, and sending it puts the actor in `'error'` with a `ContractViolationError`
(`onError` receives it, and a new actor is created when the host connects again). Refuse the
events the UI must not send with `reject([...])`, which `can` and `check` do see.

`snapshot`, `actor`, `send`, `trigger`, `can` and `check` are available as soon as the
controller is created, before the host is connected (see
[Machines whose input comes from a property](#machines-whose-input-comes-from-a-property) for a
controller created later).

### Disconnect and reconnect: `restart` or `restore`

A Lit element is disconnected and connected again more often than it seems: moving it in the
DOM, reordering a `repeat`, changing its parent. The actor is stopped on disconnect, and a
stopped actor cannot restart, so a new actor is created on reconnect. The `reconnect` option
decides what it starts from:

| `reconnect` | The new actor starts from |
| --- | --- |
| `'restart'` (default) | the initial state |
| `'restore'` | the state the previous actor had: its persisted snapshot |

```ts
counter = new UseMachine(this, { machine: counterMachine, reconnect: 'restore' });
```

With `'restore'`, the snapshot is persisted before the actor stops (`actor.getPersistedSnapshot()`)
and the new actor is created from it with `restoreActor(machine, snapshot)` from `xstate/persist`
(the `createActor` options are reused, except `input`: a restored actor resumes). It keeps:

- `context`, the state value and children.
- Pending timers, with their original deadlines: a `disabled` state with `after: { 3000: ... }`
  left after 1 second and restored 1 second later fires 1 second after reconnecting; a timer
  that expired while disconnected fires right away.
- Invoked work in flight, such as a `createAsyncLogic` request: stopping aborts it, and the new
  actor runs it again.

An actor that had finished (`'done'` or `'error'`) restarts, and so does one whose `machine` was
reassigned meanwhile. `onSnapshot` still receives the `'stopped'` snapshot on disconnect, then the
restored one.

### Emitted events: `on` and `dispatchEmitted`

A machine emits events with `enq.emit(...)` to say that something happened once: the counter
changed, a form was submitted. Declare them in `schemas.emitted`, and the element's public
events live in the machine, typed and testable without a DOM:

```ts
const counterMachine = setup({
  schemas: {
    context: types<{ counter: number }>(),
    events: { INC: types<void>() },
    emitted: { counterchange: types<{ counter: number }>() },
  },
}).createMachine({
  context: { counter: 0 },
  on: {
    INC: ({ context }, enq) => {
      const counter = context.counter + 1;
      enq.emit({ type: 'counterchange', counter });
      return { context: { counter } };
    },
  },
});
```

`dispatchEmitted: true` dispatches each emitted event on the host as a `CustomEvent`: the
emitted `type` is the event name and the rest is its `detail`, with `{ composed: true }` (pass
an object to change it). The event does not bubble: listen on the element itself, or on an
ancestor in the capture phase (`{ capture: true }`). `EmittedEventMap` types `addEventListener`:

```ts
export class CounterElement extends LitElement {
  counter = new UseMachine(this, { machine: counterMachine, dispatchEmitted: true });
}

declare global {
  interface HTMLElementEventMap extends EmittedEventMap<typeof counterMachine> {}
}

el.addEventListener('counterchange', (ev) => ev.detail.counter); // `number`
```

To handle emitted events in code, use `controller.on(type, handler)` (or `'*'`). It has the
signature of `actor.on`, but XState removes `actor.on` handlers when the actor stops, while
`controller.on` handlers keep receiving events from the actors created on reconnect.

When they are delivered:

- After the transition is applied: `controller.snapshot` already has the new state (the host
  has not re-rendered yet).
- Not when the host is disconnected (stopping the actor does not run `exit`), nor when an actor
  is restored with `reconnect: 'restore'` (`entry` does not run again): moving an element in the
  DOM dispatches nothing.
- `can.X()` and `check.X()` do not emit: they only evaluate the transition.

Listeners run synchronously, inside the `trigger` (or `send`) that caused the event:

- `controller.snapshot` is already the new state, but the host has not re-rendered yet. To read
  its rendered DOM, `await el.updateComplete` first.
- A `trigger` called from a listener is queued: it is processed when the current event is done,
  so `controller.snapshot` right after it is still the current state. Its own emitted events
  follow, in order.
- A listener that throws is reported as an uncaught error. Other listeners still receive the
  event, and the actor keeps running.

Emit for things that happen once; render current state from `snapshot`.

### `controller.trigger` vs `controller.actor.trigger`

Both have the same typed signatures. They differ in which actor receives the event:

| | Sends to | After the host is connected again |
| --- | --- | --- |
| `controller.trigger` | the current actor, looked up on each call | reaches the new actor |
| `controller.actor.trigger` | the actor that was current when it was read | reaches the stopped actor: the event is dropped (a warning in development builds) |

Use `controller.trigger` for events from the UI. For a response to a request made from the
component, it depends on `reconnect`:

- `'restore'`: the new actor continues the same session, so a response that arrives after a
  reconnection is still valid. Use `controller.trigger`.
- `'restart'`: the new actor starts a new session, so the response belongs to the old one. Read
  `controller.actor.trigger` before the `await`: the response is dropped instead of reaching the
  new actor.

Example: a search box fetches suggestions as the user types. With `'restart'`, if the element is
moved in the DOM while a request is pending, a new actor starts with an empty query:

```ts
const searchMachine = setup({
  schemas: {
    context: types<{ query: string; items: string[] }>(),
    events: {
      typed: types<{ query: string }>(),
      results: types<{ items: string[] }>(),
    },
  },
}).createMachine({
  context: { query: '', items: [] },
  on: {
    typed: ({ event }) => ({ context: { query: event.query, items: [] } }),
    results: ({ event }) => ({ context: { items: event.items } }),
  },
});

export class SearchBox extends LitElement {
  search = new UseMachine(this, { machine: searchMachine, reconnect: 'restart' });

  async #onInput(ev: InputEvent) {
    const query = (ev.target as HTMLInputElement).value;
    this.search.trigger.typed({ query });

    // Bound to this session: read before the `await`
    const session = this.search.actor.trigger;
    const items = await fetchSuggestions(query);

    // ✅ Dropped if the actor that asked was stopped in the meantime
    session.results({ items });
    // ❌ `this.search.trigger.results({ items })` would show results for `query`
    //    in the new session, whose query is empty
    //    (with `reconnect: 'restore'` the query is kept, and `this.search.trigger` is right)
  }

  override render() {
    const { query, items } = this.search.snapshot.context;
    return html`
      <input .value=${query} @input=${this.#onInput} />
      <ul>${items.map((item) => html`<li>${item}</li>`)}</ul>
    `;
  }
}
```

Moving the request into the machine (an invoked `createAsyncLogic`) avoids the choice: the
request belongs to the actor, and stopping the actor cancels it (its `AbortSignal` is aborted).
With `'restore'` the new actor runs it again; with `'restart'` it is gone with the old session.

### Options and required input

`options` are the `createActor` options (`input`, `inspect`, ...). As in `createActor`, they
are required when the machine's input does not accept `undefined`:

```ts
import { setup, types } from 'xstate';

const userMachine = setup({
  schemas: {
    input: types<{ userId: string }>(),
    context: types<{ userId: string }>(),
  },
}).createMachine({
  context: ({ input }) => ({ userId: input.userId }),
});

// Type error: `options.input` is required
new UseMachine(this, { machine: userMachine });

// OK
new UseMachine(this, {
  machine: userMachine,
  options: { input: { userId: '123' } },
});
```

Machines whose input accepts `undefined` (or that declare no input) can omit `options`.
The `options` property of the controller has the same type, so it cannot be reassigned without
`input`: a new actor is created with it each time the host is connected again.

### Machines whose input comes from a property

The controller creates its actor with `options` in its own constructor. A controller created in
a class field runs before Lit applies the element's attributes and initial properties, so
`this.userId` would still be its default value there. Reassigning `controller.options` before
the host connects does not help either: the actor already exists and is started as it is.

Create the controller in the first `willUpdate` instead. It runs before the first render, with
the properties already set, and the actor starts right away because the host is connected.
Until then `controller` is `undefined`, so code that can run earlier must check it.

`input` only initializes an actor. When the property changes while the host is connected, tell
the running actor with an event, and update `options` for the actor created on reconnection
(`reconnect: 'restart'`; with `'restore'` the actor resumes and `input` is not read):

```ts
import { html, LitElement, type PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { setup, types } from 'xstate';

const userMachine = setup({
  schemas: {
    input: types<{ userId: string }>(),
    context: types<{ userId: string }>(),
    events: { 'user.changed': types<{ userId: string }>() },
  },
}).createMachine({
  context: ({ input }) => ({ userId: input.userId }),
  on: {
    'user.changed': ({ event }) => ({ context: { userId: event.userId } }),
  },
});

class UserCard extends LitElement {
  @property({ attribute: 'user-id' }) userId = '';

  controller?: UseMachine<typeof userMachine>;

  override willUpdate(changed: PropertyValues<this>) {
    const options = { input: { userId: this.userId } };
    if (!this.controller) {
      // First update: the actor starts with the properties already set
      this.controller = new UseMachine(this, { machine: userMachine, options });
    } else if (changed.has('userId')) {
      this.controller.trigger['user.changed']({ userId: this.userId });
      this.controller.options = options;
    }
  }

  override render() {
    return html`${this.controller?.snapshot.context.userId}`;
  }
}
```

The `else` matters: on the first update `changed.has('userId')` is also `true` when the value
came from an attribute, and the new actor already has it. Sending the event from `willUpdate`
does not cost a render: the new snapshot is rendered in the same update. If the machine loads
data for the id, the handler can target the loading state instead, which stops the previous
request and starts a new one.

`firstUpdated` also works, but it runs after the first render: that render has no controller,
and creating it requests a second one. `connectedCallback` (before `super.connectedCallback()`)
renders once too, but runs on every connection, so it needs the same check.

### Observing an actor you do not own: `UseSelector`

`UseMachine` owns its actor: it creates it, and stops it when the host is disconnected. That is
wrong for an actor that belongs to someone else, such as a cart shared by the application (a
module, `@lit/context`) or a child actor passed as a property: a component that leaves the DOM
must not stop it. `UseSelector` only observes. It subscribes while the host is connected,
unsubscribes when it is disconnected, and requests an update only when the selected value
changes:

```ts
import { UseSelector } from '@xstate/lit';

class CartBadge extends LitElement {
  count = new UseSelector(this, {
    actor: cartActor,
    selector: (snapshot) => snapshot.context.items.length,
  });

  render() {
    // Changes to other parts of the cart do not re-render the badge
    return html`${this.count.value}`;
  }
}
```

For an actor that arrives later or changes (a property, a context value), pass a function. It is
read when the host connects and before each update, and the controller follows the actor it
returns. While it returns `undefined`, so does `value`:

```ts
class EditorPane extends LitElement {
  @property({ attribute: false }) actor?: ActorRefFrom<typeof editorMachine>;

  title = new UseSelector(this, {
    actor: () => this.actor,
    selector: (snapshot) => snapshot.context.title,
  });

  render() {
    return html`${this.title.value ?? 'No document'}`;
  }
}
```

- `actor` accepts any `ActorRef`, the type XState recommends for consumers
  (`ActorRefFrom<typeof machine>`): the controller only uses `getSnapshot`, `subscribe` and
  `on`.
- `value` is computed from the current actor's snapshot when read, so it is up to date in
  `render`, in `willUpdate` and after a reconnection. A change made while the host was
  disconnected is rendered when it connects again.
- The selector also runs when the actor stops or fails (`actor.select()` would only run it on
  new snapshots), so a selector that reads `snapshot.status` sees `'stopped'`, `'done'` or
  `'error'`. The actor's errors are still reported as unhandled: they are its owner's to handle.
- `equalityFn` decides whether two selected values are the same (`Object.is` by default). A
  selector that builds a new object or array on each call needs its own, or it re-renders on
  every snapshot.
- It only observes: send events with the actor itself (`actor.send(...)`).

#### Emitted events: `on`

`on(type, handler)` handles the events the observed actor emits (`enq.emit`), with `'*'` for every
event. It has the signature of `actor.on`, typed from the actor's `schemas.emitted`, and returns
a subscription to remove the handler. Use it for things that happen once and are not in the
snapshot, such as an alarm that was raised and has already gone away:

```ts
class AlarmLog extends LitElement {
  alarms = new UseSelector(this, {
    actor: plantActor,
    selector: (snapshot) => snapshot.context.alarms,
  });

  log: string[] = [];

  constructor() {
    super();
    this.alarms.on('alarm.cleared', ({ alarm }) => {
      this.log = [`Cleared: ${alarm.message}`, ...this.log];
      this.requestUpdate();
    });
  }
}
```

Unlike `actor.on`, the handlers belong to the controller, not to the actor:

- They can be added before the host connects, and are kept across reconnections.
- They receive events only while the host is connected: what the actor emits meanwhile is not
  delivered later. Keep in the actor's `context` what the element must show after being away.
- They follow the actor a function source returns: events of the previous actor are no longer
  received.
- A handler that throws is reported as an uncaught error. The other handlers still receive the
  event.

There is no `dispatchEmitted`: several elements can observe the same actor, and each one would
dispatch the same event. Dispatching an actor's events on an element is for the element that
owns it (`UseMachine`).
