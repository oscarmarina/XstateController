# @xstate/lit

Reactive Controllers for using [XState v6](https://github.com/statelyai/xstate) with [Lit](https://lit.dev).

## Choosing a controller

This package provides two controllers depending on **who owns the actor**:

- **[`UseMachine`](#usemachine)** — the component **owns** the machine. The controller creates the actor, starts it when the element connects to the DOM, stops it when the element disconnects, and re-renders the element on every new snapshot.
- **[`UseSelector`](#observing-an-actor-you-do-not-own-useselector)** — the component **observes** an existing actor owned somewhere else (a module export, `@lit/context`, or a child actor passed as a property). It never starts or stops the actor, and re-renders the element only when the selected piece of state changes.

---

## Quick Start

```bash
npm i xstate @xstate/lit
```

**Via CDN**

```html
<script src="https://unpkg.com/@xstate/lit/dist/xstate-lit.min.js"></script>
```

(Exposes the global `XStatelit`.)

---

## `UseMachine`

### Basic usage with XState v6

In XState v6, types are declared with `schemas` ([Standard Schema](https://standardschema.dev)). `types<T>()` from `xstate` is type-only (zero runtime cost); you can also pass Zod, Valibot, ArkType, etc. for runtime validation. Note that v6 requires object targets (`{ target: 'disabled' }` rather than the v5 string shorthand `'disabled'`).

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
  // Re-renders the element on every snapshot change
  counterController = new UseMachine(this, { machine: counterMachine });

  override render() {
    const { can, trigger, snapshot } = this.counterController;
    return html`
      <span>Count: ${snapshot.context.counter}</span>
      <button ?disabled=${!can.INC()} @click=${() => trigger.INC()}>+</button>
      <button ?disabled=${!can.DEC()} @click=${() => trigger.DEC()}>-</button>
      <button @click=${() => trigger.TOGGLE()}>
        ${snapshot.matches('enabled') ? 'Disable' : 'Enable'}
      </button>
    `;
  }
}
```

`createMachine(...)` without `setup(...)` is still available in XState v6 and works with `controller.send({ type: 'TOGGLE' })`; `setup({ schemas })` unlocks typed `trigger`, `can`, `check`, `on` and `EmittedEventMap`.

`snapshot`, `actor`, `send`, `trigger`, `can` and `check` are ready as soon as `new UseMachine(...)` runs, even before the element connects to the DOM (see [Machines whose input comes from a property](#machines-whose-input-comes-from-a-property) when initial values come from Lit attributes/properties).

---

### Sending and inspecting events: `trigger`, `can` and `check`

All three are generated from `schemas.events` with the exact same method names and payloads (e.g. `INC()`, `RENAME({ label })`), and all three are **stable proxies**: you can destructure or store them safely because they always talk to the controller's *current* actor, even after the element disconnects and reconnects (which creates a new actor).

| Helper | What it does | Runs transitions or effects? |
| --- | --- | --- |
| `trigger.X(payload)` | Sends `{ type: 'X', ...payload }` to the current actor | Yes |
| `can.X(payload)` | Returns `true` if a transition would accept the event right now (`snapshot.can`) | No |
| `check.X(payload)` | Explains *why* an event would or wouldn't be taken (`snapshot.check`) | No |

#### Asking *before* sending: `can` and `check`

`can.INC()` returns `false` when no transition handles the event in the current state, when a transition function ignores it (`return undefined`) or refuses it (`return reject([...])`), or when the actor is no longer active (`'stopped'`, `'done'`, `'error'`). Use it to drive disabled states in templates; the machine itself remains responsible for refusing invalid events.

When the UI also needs to explain *why* a control is disabled, declare typed rejection reasons in `schemas.rejections` (xstate `6.0.0-beta.6`), refuse the transition with `reject([...])`, and inspect it with `check`:

```ts
const counterSetup = setup({
  schemas: {
    context: types<{ counter: number }>(),
    events: { INC: types<void>() },
    rejections: { 'counter.max': types<{ limit: number }>() },
  },
  guards: {
    canIncrement: ({ context }) => context.counter < 10,
  },
});

// Inside `on`:
INC: ({ context, guards, reject }) =>
  guards.canIncrement({ context })
    ? { context: { counter: context.counter + 1 } }
    : reject([{ type: 'counter.max', limit: 10 }]),
```

```ts
const result = controller.check.INC();
// { status: 'accepted' }                                      -> transition would run (`can` is `true`)
// { status: 'unhandled' }                                     -> nothing handles it, or actor finished
// { status: 'rejected' | 'partial', rejections: [{ source, reasons }] }
//   ('partial' means one parallel region rejected while another accepted)

if (result.status === 'rejected') {
  const [reason] = result.rejections[0].reasons; // { type: 'counter.max'; limit: number }
}
```

#### Reacting *after* sending: `onUnhandledEvent` and `onRejection` / `'xstate.rejection'`

- **Unhandled events** (`status: 'unhandled'`): ignored by XState with a development warning. Pass `onUnhandledEvent` in `options` to handle them yourself and replace the warning (xstate `6.0.0-beta.8`):
  ```ts
  new UseMachine(this, {
    machine: counterMachine,
    options: { onUnhandledEvent: (event, snapshot) => console.info('ignored', event.type) },
  });
  ```
- **Rejected events** (`reject([...])`): pass `onRejection` in `options` or subscribe with `controller.on('xstate.rejection', ...)` (xstate `6.0.0-beta.13`). Both receive the rejected event and the same typed `{ source, reasons }` groups as `check`. Neither `'*'` listeners nor `dispatchEmitted` receive `'xstate.rejection'`:
  ```ts
  controller.on('xstate.rejection', ({ event, rejections }) => {
    console.info(event.type, rejections[0].reasons);
  });
  ```

#### UI rules (`reject`) vs bug assertions (`invariants` / `ensures`)

Neither `can` nor `check` evaluates machine `invariants` or transition `ensures` (xstate `6.0.0-beta.9`, experimental). Those are assertions against programming bugs: an event that violates one still reports `'accepted'`, and sending it puts the actor into `'error'` with a `ContractViolationError` (`onError` receives it, and reconnecting creates a fresh actor). Express rules meant for the UI with `reject([...])`, which `can` and `check` do see.

#### Reserved JavaScript property names

Event names that collide with properties JavaScript inspects automatically (`then`, `toJSON`, and `Object.prototype` keys such as `toString` or `valueOf`) are omitted from `trigger`, `can` and `check` so that `await`, `JSON.stringify` or string coercion never sends an event by accident. Send events with those names using `controller.send({ type: '...' })`.

---

### Disconnect and reconnect: `'restart'` vs `'restore'`

Lit elements disconnect and reconnect more often than it seems: moving a node in the DOM, reordering a `repeat(...)` list, or reparenting an element all trigger `disconnectedCallback` followed by `connectedCallback`.

The controller stops its actor on disconnect. Because XState actors cannot restart once stopped, the controller always creates a **new actor** on reconnect. `reconnect` chooses where that new actor begins:

| `reconnect` | When the element reconnects, the new actor starts from |
| --- | --- |
| `'restart'` *(default)* | The machine's initial state |
| `'restore'` | The snapshot persisted right before disconnecting (`restoreActor` from `xstate/persist`) |

```ts
counter = new UseMachine(this, {
  machine: counterMachine,
  reconnect: 'restore',
});
```

With `'restore'`, the controller calls `actor.getPersistedSnapshot()` before stopping and passes it to `restoreActor(machine, snapshot, options)`:

- **Preserves**: `context`, current state value, spawned children, and **pending timer deadlines** (e.g. a `3000ms` `after` timer paused after 1s and reconnected 1s later fires 1s after reconnecting; if it expired while disconnected, it fires immediately).
- **Re-runs invoked work in flight**: an active `createAsyncLogic` request is aborted on disconnect (`AbortSignal`) and started again by the restored actor on reconnect; a callback actor (`createCallbackLogic`) runs its cleanup and starts again. A request that had already finished is not repeated.
- **Reuses `options`** (`inspect`, `onUnhandledEvent`, `onRejection`, ...), except `input` (since `context` is restored from the snapshot rather than initialized from `input`).
- **Restarts cleanly when appropriate**: if the actor had already finished (`'done'` or `'error'`), or if `controller.machine` was reassigned while disconnected, it starts fresh from the initial state. `onSnapshot` receives the `'stopped'` snapshot on disconnect and the restored snapshot on reconnect.

#### Choosing `'restart'` or `'restore'`

The default, `'restart'`, loses the state every time the element moves. That includes moves you do not write yourself: when `repeat(...)` reorders a list it moves the existing elements, and each moved element disconnects and reconnects, so its machine starts over from the initial state while the rows that did not move keep theirs. Nothing errors; the row simply forgets.

| The element... | Use |
| --- | --- |
| Is rendered by `repeat(...)`, a sortable or filterable list, drag and drop, or is moved between containers | `'restore'` |
| Holds state the user built up (a form in progress, a selection, a wizard step, a running timer) | `'restore'` |
| Is created once and stays in place, or its state is cheap to rebuild | `'restart'` |
| Should start clean every time it appears (a dialog that is removed and added again) | `'restart'` |
| Starts async work from the component itself, outside the machine | Either; with `'restart'`, capture `controller.actor.trigger` before `await` (see [below](#controllertrigger-vs-controlleractortrigger)) |

`'restore'` is not free: the snapshot is persisted on every disconnect and the restored actor re-runs the work in flight, so read the limits below before choosing it for elements that move often.

#### What `'restore'` cannot keep

The restored actor is a new actor built from a serialized snapshot, not the old one resumed:

- **Children spawned from inline logic cannot be persisted.** `enq.spawn(childMachine, ...)` with the logic object makes `getPersistedSnapshot()` throw `E41`; register the logic in `setup({ actors })` and spawn it by key (see the next section). Invoking inline logic (`invoke: { src: logic }`) is not affected.
- **Invoked work in flight runs again.** An async request still running when the element disconnects is aborted and started again, and a callback actor runs its cleanup and starts again, so the side effects they perform (a request, a subscription, a log entry) happen twice. Make them idempotent, or keep the result in `context` and skip the work when it is already there. A request that had finished before the disconnect is not repeated.
- **`ActorRef`s in `context` do not come back live.** They restore as serialized addresses; keep identifiers in `context` and resolve the children from `snapshot.children`.
- **The actor identity changes.** `controller.actor`, and every child ref, is a new object after reconnecting. Code that kept a ref (a property passed to another element, an inspector, a `Map`) must read it again; `trigger`, `can`, `check` and `on` already follow the new actor, and consumers that use `UseSelector` with `actor: () => ...` switch on their next update.
- **Effects are not replayed.** `entry` actions do not run again on restore, and `exit` actions do not run on disconnect, so nothing is emitted by the move itself.

#### Restoring dynamically spawned children

For the XState `6.0.0-beta.13` restore path used by this project, register a child machine in
`setup({ actors })` and spawn it by that registered key. Spawning an inline machine logic object
(`enq.spawn(orderMachine, ...)`) makes the parent's persisted snapshot fail with `E41`; the named
source is required for restoration:

```ts
import { setup, types } from 'xstate';
import { orderMachine, type OrderInput } from './orderMachine.js';

const deskMachine = setup({
  schemas: {
    context: types<{ orderIds: string[] }>(),
    events: { 'order.submit': types<{ id: string; order: OrderInput }>() },
  },
  actors: { order: orderMachine },
}).createMachine({
  context: { orderIds: [] },
  on: {
    'order.submit': ({ context, event }, enq) => {
      enq.spawn('order', { id: event.id, input: event.order });
      return { context: { ...context, orderIds: [...context.orderIds, event.id] } };
    },
  },
});
```

Keep stable child identifiers (and other serializable data) in `context`, not `ActorRef`s. In
this XState version, refs saved in context restore as serialized addresses rather than live
actors. Resolve live children from the restored `snapshot.children` map using those identifiers,
then narrow dynamic refs with a structural type guard before passing them to consumers.

---

### Emitted events: `on` and `dispatchEmitted`

Machines emit one-off notifications with `enq.emit(...)` (e.g. *"counter changed"*, *"form submitted"*). Declaring them in `schemas.emitted` keeps the component's public events typed and testable inside the machine without needing a DOM:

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

#### Dispatching DOM `CustomEvent`s (`dispatchEmitted`)

Set `dispatchEmitted: true` (or pass `{ bubbles, composed }`) to re-dispatch every emitted event on the host element as a `CustomEvent`:
- The emitted `type` becomes the DOM event name; the remaining properties become `event.detail`.
- `true` defaults to `{ composed: true }` (crosses Shadow DOM boundaries, **does not bubble** — listen directly on the element, use `{ capture: true }` on an ancestor, or pass `dispatchEmitted: { bubbles: true, composed: true }` if you want bubbling).
- Merge `EmittedEventMap<typeof machine>` into `HTMLElementEventMap` to type `addEventListener`:

```ts
export class CounterElement extends LitElement {
  counter = new UseMachine(this, { machine: counterMachine, dispatchEmitted: true });
}

declare global {
  interface HTMLElementEventMap extends EmittedEventMap<typeof counterMachine> {}
}

el.addEventListener('counterchange', (ev) => ev.detail.counter); // `number`
```

#### Listening in code (`controller.on`)

Use `controller.on(type, handler)` (or `'*'` for all emitted events, or `'xstate.rejection'` for refused transitions). It matches `actor.on` and returns `{ unsubscribe }`, with one key advantage: XState clears `actor.on` listeners when an actor stops, whereas `controller.on` listeners are owned by the controller and **keep working across reconnections**.

#### Delivery timing and guarantees

Listeners (both `dispatchEmitted` and `controller.on`) run **synchronously** inside the `trigger` / `send` call that caused the transition:

- **Snapshot is updated, DOM is not yet**: `controller.snapshot` already holds the new state, while Lit's re-render is still pending (`await el.updateComplete` if you need to read the updated DOM).
- **No spurious events on DOM moves**: disconnecting does not run `exit` actions, and restoring with `reconnect: 'restore'` does not re-run `entry` actions, so moving an element in the DOM emits nothing. `can.X()` and `check.X()` never emit either.
- **Re-entrant `trigger` calls are queued**: calling `controller.trigger.Y()` inside a listener queues `Y` until the current transition finishes, delivering emitted events in order.
- **Error isolation**: if a listener throws, the error is reported asynchronously as uncaught; remaining listeners still run and the actor stays active.

> **Rule of thumb**: emit events for things that *happened once*; render current state from `controller.snapshot`.

---

### `controller.trigger` vs `controller.actor.trigger`

**For templates and UI event handlers, always use `controller.trigger`.**

`controller.actor.trigger` only matters in one specific case: **async work started in the component (outside the machine) when `reconnect: 'restart'` is used**.

| | Targets | If the element disconnects & reconnects meanwhile |
| --- | --- | --- |
| `controller.trigger` | Whichever actor is current when called | Sends to the **new** actor |
| `controller.actor.trigger` | The specific actor instance that existed when read | Targets the **stopped** actor — the event is safely dropped (dev warning) |

- With **`reconnect: 'restore'`**, the new actor continues the same session, so a late response is still welcome — use `controller.trigger`.
- With **`reconnect: 'restart'`**, the new actor started a clean session, so a late response from the previous session would corrupt it. Capture `const session = this.controller.actor.trigger` *before* `await`:

```ts
export class SearchBox extends LitElement {
  search = new UseMachine(this, { machine: searchMachine, reconnect: 'restart' });

  async #onInput(ev: InputEvent) {
    const query = (ev.target as HTMLInputElement).value;
    this.search.trigger.typed({ query });

    // Capture the trigger bound to THIS actor session before awaiting
    const session = this.search.actor.trigger;
    const items = await fetchSuggestions(query);

    // ✅ Safely dropped if the element disconnected and restarted while fetching
    session.results({ items });
  }
}
```

> **Tip**: moving the async request *into* the machine (via `invoke` + `createAsyncLogic`) eliminates this decision altogether — stopping the actor automatically aborts its `AbortSignal`.

---

### Options and required `input`

`options` forwards `createActor` options (`input`, `inspect`, `onUnhandledEvent`, `onRejection`, ...). Just like `createActor`, TypeScript requires `options.input` whenever the machine's `schemas.input` does not accept `undefined`:

```ts
const userMachine = setup({
  schemas: {
    input: types<{ userId: string }>(),
    context: types<{ userId: string }>(),
  },
}).createMachine({
  context: ({ input }) => ({ userId: input.userId }),
});

// ❌ Type error: `options.input` is required
new UseMachine(this, { machine: userMachine });

// ✅ OK
new UseMachine(this, {
  machine: userMachine,
  options: { input: { userId: '123' } },
});
```

`controller.options` carries the exact same type, so reassigning it later still enforces `input` (used whenever a fresh actor is created on `'restart'` reconnect).

---

### Machines whose `input` comes from a Lit property

`new UseMachine(...)` creates its initial actor immediately inside its constructor. If you instantiate `UseMachine` in a class field, it runs **before** Lit applies HTML attributes or initial properties (`<user-card user-id="42">`), so `this.userId` would still hold its default `''`.

Instead, create the controller lazily on the first `willUpdate`. `willUpdate` runs right before the first render with all initial properties already applied, and because the element is already connected, the actor starts immediately with no extra render:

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
      // 1. First update: create & start the actor with initial properties ready
      this.controller = new UseMachine(this, { machine: userMachine, options });
    } else if (changed.has('userId')) {
      // 2. Later updates: `input` only runs at actor creation, so notify the running
      //    actor via an event and keep `options` updated for future `'restart'` reconnects
      this.controller.trigger['user.changed']({ userId: this.userId });
      this.controller.options = options;
    }
  }

  override render() {
    return html`${this.controller?.snapshot.context.userId}`;
  }
}
```

Why `willUpdate` with `if / else if` works best:
- **Keep the `else`**: on the first update `changed.has('userId')` is also `true` when `userId` came from an attribute, and the newly created actor already received it via `input`.
- **Single render**: sending `'user.changed'` inside `willUpdate` updates the snapshot *before* `render()` runs, costing zero extra renders.
- **Why not `firstUpdated`?** `firstUpdated` runs *after* the first render, forcing an empty render followed immediately by a second render.

---

## Observing an actor you do not own: `UseSelector`

`UseMachine` owns its actor and stops it when the component leaves the DOM. That would be wrong for a **shared actor** (like an app-wide shopping cart or plant store) or a **child actor** spawned by a parent machine: unmounting a badge or a card must not stop the actor.

`UseSelector` only **observes**:
- It never starts or stops the actor.
- It subscribes when the host connects and unsubscribes when the host disconnects.
- Its `selector: (snapshot) => ...` does **two things**:
  1. **Extracts the exact value** this component needs, exposed as `controller.value`.
  2. **Prevents unnecessary re-renders**: whenever the actor emits a new snapshot, `UseSelector` re-runs `selector(snapshot)` and compares the result with the previous one (`Object.is` by default). If the selected value did not change, the component **does not re-render**.

```ts
import { UseSelector } from '@xstate/lit';

class CartBadge extends LitElement {
  count = new UseSelector(this, {
    actor: cartActor,
    selector: (snapshot) => snapshot.context.items.length,
  });

  override render() {
    // Editing `context.note` or `context.coupon` on `cartActor` causes 0 re-renders here;
    // adding or removing an item changes `items.length` and re-renders the badge.
    return html`${this.count.value}`;
  }
}
```

### Passing the actor: direct reference vs function (properties and `@lit/context`)

How you pass `actor` depends on **when** the actor is available:

1. **Module-level / already-created actor** — pass it directly (`actor: cartActor`).
2. **Lit `@property` or `@lit/context`** — pass a **function** (`actor: () => this.actor`).

Why a function? In both cases, `this.actor` is still `undefined` when the element's constructor runs (a property is set after construction; `@lit/context` delivers its value via a DOM event when the element connects) and may be replaced with a different actor later. `UseSelector` evaluates the function on connect and before every update (`hostUpdate`), automatically switching subscriptions when the actor arrives or changes. While the function returns `undefined`, `controller.value` is also `undefined`:

```ts
// Case A: child actor passed as a property (`<editor-pane .actor=${child}>`)
class EditorPane extends LitElement {
  @property({ attribute: false }) actor?: ActorRefFrom<typeof editorMachine>;

  docTitle = new UseSelector(this, {
    actor: () => this.actor,
    selector: (snapshot) => snapshot.context.title,
  });

  override render() {
    return html`${this.docTitle.value ?? 'No document'}`;
  }
}
```

```ts
// Case B: shared actor provided by an ancestor via `@lit/context`
import { consume } from '@lit/context';

class CartBadge extends LitElement {
  @consume({ context: cartContext, subscribe: true })
  private cartActor?: ActorRefFrom<typeof cartMachine>;

  private count = new UseSelector(this, {
    actor: () => this.cartActor,
    selector: (snapshot) => snapshot.context.items.length,
  });

  override render() {
    return html`${this.count.value ?? 0}`;
  }
}
```

### Selecting multiple values and `equalityFn`

By default, `UseSelector` compares the previous and next selected values with `Object.is` (same primitive value, or same object/array reference in memory):

- **Primitives (`number`, `string`, `boolean`)** — e.g. `s.context.items.length` or `s.matches('open')`: works automatically, **no `equalityFn` needed**.
- **Existing objects or arrays straight from `context`** — e.g. `s => s.context.alarms` (without `.filter` or `.map`): works automatically as long as the machine keeps the same reference when unchanged, **no `equalityFn` needed**.

#### Prefer multiple `UseSelector`s over building a `{ a, b }` wrapper object

If a component needs two or more values from the same actor, **prefer separate `UseSelector` instances** rather than returning `{ count, isOpen }` from a single selector:

```ts
// ✅ Recommended: each selector returns a primitive — fast, zero allocations, no `equalityFn`
count = new UseSelector(this, { actor: cartActor, selector: (s) => s.context.items.length });
isOpen = new UseSelector(this, { actor: cartActor, selector: (s) => s.matches('open') });
```

*(Returning `s => ({ count: s.context.items.length, isOpen: s.matches('open') })` creates a brand-new object on every snapshot; because `{ count: 2 } !== { count: 2 }` in JavaScript, `Object.is` would re-render on every snapshot unless you also wrote a custom `equalityFn`.)*

#### When you *do* need `equalityFn`: derived arrays or objects (`.filter`, `.map`)

When a selector computes a **new array or object** on every call — such as filtering items on sale — `['bread'] !== ['bread']` in JavaScript because they are two different array instances in memory. Without `equalityFn`, the component would re-render on every snapshot of `cartActor`.

Pass `equalityFn(prev, next)` to compare the contents instead:
- Return **`true`** when `prev` and `next` should be treated as **equal** (**skip** re-render).
- Return **`false`** when they **differ** (**request** a re-render).

> **Note for Lit users**: `equalityFn` has the **opposite boolean direction** of Lit's `@property({ hasChanged })`. `hasChanged` asks *"did it change?"* (`true` = update); `equalityFn` (matching XState's `actor.select`) asks *"are they equal?"* (`true` = do **not** update).

```ts
onSale = new UseSelector(this, {
  actor: cartActor,
  // `.filter(...)` allocates a new array every time `cartActor` transitions
  selector: (s) => s.context.items.filter((item) => item.onSale),
  // `true` = same items in the same order -> do NOT re-render
  equalityFn: (prev, next) =>
    prev.length === next.length && prev.every((item, i) => item === next[i]),
});
```

### Other `UseSelector` details

- **Works with any `ActorRef`**: accepts `ActorRefFrom<typeof machine>` (the type XState recommends for consumers) as well as `Actor`; it only uses `getSnapshot`, `subscribe` and `on`.
- **Always up to date on read and reconnect**: every `controller.value` read runs `selector` against the current actor snapshot, so it is fresh in `render`, in `willUpdate`, and after reconnecting. The value is not memoized by snapshot, so a selector may read host properties: before each host update the controller evaluates it once more, and later snapshots are compared with that result. An expensive derivation therefore runs on each snapshot, before each update and on each read.
- **Actor reads and event subscriptions have different timing**: `value` reads a replacement actor immediately, while `on(...)` switches its underlying subscription in `hostUpdate`. An event the old actor emits during that window (including `xstate.rejection`) is dropped and switches the subscription, with or without `on` handlers; a handler that changes the source while an event is delivered also switches it. A notification from the old actor that is only a snapshot does not: the switch then waits for `hostUpdate`, and until then snapshots of the new actor are not observed. Events emitted by the new actor before the switch are not buffered or replayed. Since Lit skips controller `hostUpdate` when `shouldUpdate()` returns `false`, do not rely on that lifecycle to promptly switch subscriptions when updates are suppressed.
- **Tracks actor completion and errors**: unlike XState's `actor.select()` (which only runs on `next`), `UseSelector` also re-evaluates on `complete` and `error`, so a selector reading `snapshot.status` sees `'stopped'`, `'done'` and `'error'`. Subscriptions are `passive: true`, leaving unhandled-error reporting to the actor's owner.
- **Read-only**: `UseSelector` only observes. Send events through the actor itself (`actor.send(...)` or `actor.trigger.X()`).

### Emitted events on observed actors: `on`

`controller.on(type, handler)` listens to events emitted by the observed actor (`enq.emit`), `'xstate.rejection'` (typed when observing an `Actor`), or `'*'` for all emitted events. Useful for transient notifications that are not kept in `context`, such as logging an alarm when it clears:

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

How `UseSelector.on` differs from calling `actor.on` directly:
- **Owned by the controller**: register handlers once (even in `constructor` before connecting); they survive reconnections and automatically follow the new actor when `actor: () => ...` changes.
- **Active only while connected**: events emitted while the element is disconnected are not replayed later — keep state that must survive disconnection inside the actor's `context`.
- **Error isolation**: a throwing handler is reported as an uncaught error without blocking sibling handlers.
- **No `dispatchEmitted`**: multiple elements often observe the same shared actor, so auto-dispatching DOM events on every observer would duplicate events. DOM event dispatching belongs on the element that owns the actor (`UseMachine`).
