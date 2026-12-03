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
  /** The actor to observe, or a function that returns the current one. */
  actor: TSource;
  /** The part of the snapshot the host renders. */
  selector: (snapshot: SnapshotFrom<ActorOf<TSource>>) => TSelected;
  /**
   * Whether two selected values are the same, so the host does not re-render. `Object.is` by
   * default: a selector that builds a new object or array on each call needs its own.
   */
  equalityFn?: (a: TSelected, b: TSelected) => boolean;
};

/** No value selected yet: the first comparison always requests an update. */
const NONE: unique symbol = Symbol('none');

/**
 * # UseSelector
 *
 * A Lit Reactive Controller that observes an actor it does not own, such as an actor shared by
 * the application (a module, `@lit/context`) or a child actor passed as a property. It never
 * starts or stops the actor: it subscribes while the host is connected and requests an update
 * only when the selected value changes.
 *
 * ```ts
 * class CartBadge extends LitElement {
 *   count = new UseSelector(this, {
 *     actor: cartActor,
 *     selector: (snapshot) => snapshot.context.items.length,
 *   });
 *
 *   render() {
 *     return html`${this.count.value}`;
 *   }
 * }
 * ```
 *
 * For an actor that arrives later or changes, pass a function: it is read when the host
 * connects and before each update, and the controller follows the actor it returns.
 *
 * ```ts
 * class EditorPane extends LitElement {
 *   @property({ attribute: false }) actor?: ActorRefFrom<typeof editorMachine>;
 *
 *   title = new UseSelector(this, {
 *     actor: () => this.actor,
 *     selector: (snapshot) => snapshot.context.title,
 *   });
 * }
 * ```
 *
 * To react to the events the actor emits (`enq.emit`), use `on(type, handler)`: the handlers
 * follow the current actor and only receive events while the host is connected.
 *
 * ```ts
 * constructor() {
 *   super();
 *   this.count.on('item.added', (event) => this.#announce(event.item));
 * }
 * ```
 *
 * To send events, use the actor itself (`actor.send(...)`): the controller only observes.
 */
export class UseSelector<TSource extends ActorSource, TSelected> implements ReactiveController {
  readonly host: ReactiveControllerHost;
  readonly #source: TSource;
  readonly #selector: (snapshot: SnapshotFrom<ActorOf<TSource>>) => TSelected;
  readonly #equalityFn: (a: TSelected, b: TSelected) => boolean;
  /**
   * Handles the events the actor emits (`enq.emit`), like `actor.on(type, handler)`, with `'*'`
   * for every event. The handlers are kept by the controller: they receive the events of the
   * current actor while the host is connected, also after a reconnection or when the function
   * returns a different actor. Returns a subscription to remove the handler.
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
    if (this.#connected && this.actor !== this.#subscribed) {
      this.#subscribe();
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
    // The value may have changed while disconnected, or the actor is a different one
    this.#compare();
  }

  #unsubscribe(): void {
    this.#subscription?.unsubscribe();
    this.#subscription = undefined;
    this.#emittedSubscription?.unsubscribe();
    this.#emittedSubscription = undefined;
    this.#subscribed = undefined;
  }

  /** Delivers an event emitted by the current actor to the `on` handlers. */
  #onEmitted = (event: EventObject): void => {
    for (const { type, handler } of this.#emittedHandlers) {
      if (type === '*' || type === event.type) {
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
