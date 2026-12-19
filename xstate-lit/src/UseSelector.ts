import type { AnyActorRef, EventObject, SnapshotFrom, Subscription } from 'xstate';
import type { ReactiveController, ReactiveControllerHost } from 'lit';

/**
 * What `UseSelector` needs from an actor: `getSnapshot`, `subscribe` and `on`. Any `ActorRef` (the
 * type XState recommends for consumers, such as `ActorRefFrom<typeof machine>`) or `Actor` fits.
 */
export type ObservableActor = Pick<AnyActorRef, 'getSnapshot' | 'subscribe' | 'on'>;

/**
 * The actor to observe: the actor itself, or a function that returns the current one, for an
 * actor that arrives later or changes (a property, a `@lit/context` value). The function may
 * return `undefined` while there is none.
 */
export type ActorSource = ObservableActor | (() => ObservableActor | undefined);

/** The actor a source gives, without `undefined`. */
type ActorOf<TSource extends ActorSource> = TSource extends () => infer TActor
  ? Exclude<TActor, undefined>
  : TSource;

/** `TSelected`, or `TSelected | undefined` when the source is a function that can return none. */
export type SelectedValue<TSource extends ActorSource, TSelected> = TSource extends () => infer TActor
  ? undefined extends TActor
    ? TSelected | undefined
    : TSelected
  : TSelected;

export type UseSelectorOptions<TSource extends ActorSource, TSelected> = {
  /**
   * The actor to observe, or a function `() => actor` when it arrives later or can change
   * (such as a Lit `@property` or a `@lit/context` value).
   */
  actor: TSource;
  /** Extracts the slice of `snapshot` this component renders (exposed as `controller.value`). */
  selector: (snapshot: SnapshotFrom<ActorOf<TSource>>) => TSelected;
  /**
   * Returns `true` when `previous` and `next` are equal (skipping `requestUpdate()`), or `false`
   * when the host should re-render. Note: opposite boolean direction from Lit's `hasChanged`.
   *
   * Defaults to `Object.is`, which works out of the box for primitives and unchanged references.
   * Only needed when `selector` allocates a new array or object on each call (e.g. `.filter()`).
   * If you need two values from the actor, prefer two `UseSelector` instances over `{ a, b }`.
   */
  equalityFn?: (previous: TSelected, next: TSelected) => boolean;
};

/** No value selected yet: the first comparison always requests an update. */
const NONE: unique symbol = Symbol('none');

/**
 * # UseSelector
 *
 * A Lit Reactive Controller that observes an actor owned elsewhere — such as a module-level
 * actor, an actor provided via `@lit/context`, or a child actor passed as a `@property`.
 *
 * Unlike `UseMachine`, it never starts or stops the actor: it subscribes while the host is
 * connected, exposes the selected slice as `value`, and requests an update only when that
 * selected value changes (`Object.is` by default). The selector runs on each `value` read and
 * before each host update: it is not memoized by snapshot, so it may read host properties.
 *
 * ```ts
 * class CartBadge extends LitElement {
 *   count = new UseSelector(this, {
 *     actor: cartActor,
 *     selector: (snapshot) => snapshot.context.items.length,
 *   });
 *
 *   override render() {
 *     return html`${this.count.value}`;
 *   }
 * }
 * ```
 *
 * For an actor that arrives after construction or can be replaced (`@property`, `@lit/context`),
 * pass a function `() => this.actor`: it is read on connect and before each update (`hostUpdate`),
 * and the controller automatically switches subscriptions when the actor changes:
 *
 * ```ts
 * class EditorPane extends LitElement {
 *   @property({ attribute: false }) actor?: ActorRefFrom<typeof editorMachine>;
 *
 *   docTitle = new UseSelector(this, {
 *     actor: () => this.actor,
 *     selector: (snapshot) => snapshot.context.title,
 *   });
 * }
 * ```
 *
 * When a component needs multiple values from the same actor, prefer separate `UseSelector`
 * instances returning primitives over returning a `{ a, b }` wrapper object:
 *
 * ```ts
 * count = new UseSelector(this, { actor: cartActor, selector: (s) => s.context.items.length });
 * isOpen = new UseSelector(this, { actor: cartActor, selector: (s) => s.matches('open') });
 * ```
 *
 * When `selector` allocates a new array/object on each call (such as `.filter(...)`), pass
 * `equalityFn` (`true` = equal, do not re-render):
 *
 * ```ts
 * onSale = new UseSelector(this, {
 *   actor: cartActor,
 *   selector: (s) => s.context.items.filter((item) => item.onSale),
 *   equalityFn: (prev, next) =>
 *     prev.length === next.length && prev.every((item, i) => item === next[i]),
 * });
 * ```
 *
 * To react to events emitted by the actor (`enq.emit`) or `'xstate.rejection'`, use
 * `on(type, handler)`: handlers fire only while connected, for the actor subscribed in the last
 * `hostUpdate`. `value` can read a replacement actor before then. An event the old actor emits in
 * that window is dropped and switches the subscription, and so does a handler that changes the
 * source while an event is delivered; a snapshot-only change of the old actor waits for
 * `hostUpdate`. Events the new actor emitted before the switch are not replayed. To send events, call `actor.send(...)` (or
 * `actor.trigger`) directly.
 */
export class UseSelector<TSource extends ActorSource, TSelected> implements ReactiveController {
  readonly host: ReactiveControllerHost;
  readonly #source: TSource;
  readonly #selector: (snapshot: SnapshotFrom<ActorOf<TSource>>) => TSelected;
  readonly #equalityFn: (a: TSelected, b: TSelected) => boolean;
  /**
   * Handles the events the actor emits (`enq.emit`), like `actor.on(type, handler)`, with `'*'`
   * for every emitted event and `'xstate.rejection'` (on an `Actor`) when a transition refuses an
   * event with `reject(...)` (`'*'` does not receive it, as in `actor.on`). The handlers are kept
   * by the controller: they receive the events of the subscribed actor while the host is
   * connected, also after a reconnection or when a host update switches to a different actor.
   * Returns a subscription to remove the handler.
   */
  readonly on: ActorOf<TSource>['on'];
  readonly #emittedHandlers = new Set<{
    type: string;
    handler: (event: EventObject) => void;
  }>();
  #connected = false;
  /** The actor `#subscription` listens to. */
  #subscribed?: ObservableActor;
  #subscription?: Subscription;
  #emittedSubscription?: Subscription;
  #rejectionSubscription?: Subscription;
  /** The value the host was last asked to render. */
  #selected: TSelected | undefined | typeof NONE = NONE;

  constructor(
    host: ReactiveControllerHost,
    { actor, selector, equalityFn = Object.is }: UseSelectorOptions<TSource, TSelected>,
  ) {
    this.#source = actor;
    this.#selector = selector;
    this.#equalityFn = equalityFn;
    // Typed by the actor's `on`; its emitted events do not resolve while generic
    this.on = ((type: string, handler: (event: EventObject) => void): Subscription => {
      const entry = { type, handler };
      this.#emittedHandlers.add(entry);
      return {
        unsubscribe: () => {
          this.#emittedHandlers.delete(entry);
        },
      };
    }) as ActorOf<TSource>['on'];
    (this.host = host).addController(this);
  }

  /** The current actor: the one given, or the one the function returns now. */
  get actor(): ActorOf<TSource> | undefined {
    const source = this.#source;
    return (typeof source === 'function' ? source() : source) as ActorOf<TSource> | undefined;
  }

  /**
   * The selected value, computed from the current actor's snapshot when read: it is up to date
   * in `render`, in `willUpdate` and after a reconnection. `undefined` while the function
   * returns no actor.
   */
  get value(): SelectedValue<TSource, TSelected> {
    const actor = this.actor;
    return (actor ? this.#selector(actor.getSnapshot()) : undefined) as SelectedValue<
      TSource,
      TSelected
    >;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#subscribe();
  }

  /** Before each update: follows a new actor (a new property or context value). */
  hostUpdate(): void {
    if (!this.#connected) {
      return;
    }
    if (this.actor !== this.#subscribed) {
      this.#subscribe();
    } else {
      // The host is about to render: compare later snapshots with what it reads now, which may
      // depend on host properties that changed without a new snapshot
      this.#selected = this.value as TSelected | undefined;
    }
  }

  /** Stops listening. The actor belongs to someone else: it is never stopped here. */
  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe();
  }

  #subscribe(): void {
    this.#unsubscribe();
    const actor = (this.#subscribed = this.actor);
    // `actor.select()` would only evaluate the selector on `next`, but neither `stop()` nor a
    // terminal error emits there: compare on `error` and `complete` too, so a selector that
    // reads `status` sees `'stopped'`, `'done'` or `'error'`.
    this.#subscription = actor?.subscribe({
      next: this.#compare,
      error: this.#compare,
      complete: this.#compare,
      // The actor's errors are its owner's: they are still reported as unhandled
      passive: true,
    });
    this.#emittedSubscription = actor?.on('*', this.#onEmitted);
    // `'*'` skips the built-in `xstate.rejection` event: listen for it by name
    this.#rejectionSubscription = actor?.on('xstate.rejection', this.#onRejection);
    // The value may have changed while disconnected, or the actor is a different one
    this.#compare();
  }

  #unsubscribe(): void {
    this.#subscription?.unsubscribe();
    this.#subscription = undefined;
    this.#emittedSubscription?.unsubscribe();
    this.#emittedSubscription = undefined;
    this.#rejectionSubscription?.unsubscribe();
    this.#rejectionSubscription = undefined;
    this.#subscribed = undefined;
  }

  /** Delivers an event emitted by the current actor to the matching `on` handlers. */
  #notifyHandlers(event: EventObject, wildcard: boolean): void {
    for (const { type, handler } of this.#emittedHandlers) {
      // A handler may disconnect the host or change the source; an old actor's event is dropped
      if (!this.#connected || this.actor !== this.#subscribed) {
        break;
      }
      if ((wildcard && type === '*') || type === event.type) {
        // One failing handler does not keep the others from receiving the event
        try {
          handler(event);
        } catch (error) {
          setTimeout(() => {
            throw error;
          });
        }
      }
    }
    // Also with no handler, or when the last one changed the source
    if (this.#connected && this.actor !== this.#subscribed) {
      this.#subscribe();
    }
  }

  #onEmitted = (event: EventObject): void => {
    this.#notifyHandlers(event, true);
  };

  #onRejection = (event: EventObject): void => {
    this.#notifyHandlers(event, false);
  };

  /** Requests an update when the selected value is not the one the host was asked to render. */
  #compare = (): void => {
    const previous = this.#selected;
    const next = this.value as TSelected | undefined;
    // `undefined` (no actor) is compared as it is: `equalityFn` only receives selected values
    const same =
      previous !== NONE &&
      (previous === undefined || next === undefined
        ? previous === next
        : this.#equalityFn(previous, next));
    if (!same) {
      this.#selected = next;
      this.host.requestUpdate();
    }
  };
}
