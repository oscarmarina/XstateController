import { afterEach, describe, expect, it, vi } from 'vitest';
import { html, LitElement, type PropertyValues } from 'lit';
import { createActor, setup, types, type ActorRefFrom } from 'xstate';
import { UseSelector } from '../xstate-lit/src/index.js';

const cartMachine = setup({
  schemas: {
    context: types<{ items: string[]; note: string }>(),
    events: {
      add: types<{ item: string }>(),
      note: types<{ note: string }>(),
      fail: types<void>(),
    },
    emitted: {
      added: types<{ item: string }>(),
      noted: types<{ note: string }>(),
    },
    rejections: {
      'item.empty': types<void>(),
    },
  },
}).createMachine({
  context: { items: [], note: '' },
  on: {
    add: ({ context, event, reject }, enq) => {
      if (!event.item) {
        return reject([{ type: 'item.empty' }]);
      }
      enq.emit({ type: 'added', item: event.item });
      return { context: { items: [...context.items, event.item] } };
    },
    note: ({ event }, enq) => {
      enq.emit({ type: 'noted', note: event.note });
      return { context: { note: event.note } };
    },
    fail: () => {
      throw new Error('boom');
    },
  },
});

type CartActor = ActorRefFrom<typeof cartMachine>;

const createCart = () => createActor(cartMachine).start();

const mount = async <T extends LitElement>(el: T): Promise<T> => {
  document.body.append(el);
  await el.updateComplete;
  return el;
};

/** A host that only records the controller: connection is driven by calling its hooks. */
const stubHost = () => ({
  addController: vi.fn(),
  removeController: vi.fn(),
  requestUpdate: vi.fn(),
  updateComplete: Promise.resolve(true),
});

/** Collects errors XState reports as unhandled (thrown from a `setTimeout`). */
const captureUnhandled = () => {
  const errors: unknown[] = [];
  const listener = (event: ErrorEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    errors.push(event.error);
  };
  window.addEventListener('error', listener, { capture: true });
  return {
    errors,
    dispose: () => window.removeEventListener('error', listener, { capture: true }),
  };
};

let cart = createCart();

/** Shows how many items a shared cart has. */
class CartBadge extends LitElement {
  count = new UseSelector(this, {
    actor: cart,
    selector: (snapshot) => snapshot.context.items.length,
  });
  renders = 0;

  override render() {
    this.renders++;
    return html`${this.count.value}`;
  }
}
customElements.define('cart-badge', CartBadge);

/** Shows the note of the cart it receives as a property. */
class CartNote extends LitElement {
  static override properties = { actor: { attribute: false } };
  actor?: CartActor;
  note = new UseSelector(this, {
    actor: () => this.actor,
    selector: (snapshot) => snapshot.context.note,
  });
  renders = 0;
  /** `note.value` as `willUpdate` sees it. */
  seenInWillUpdate: (string | undefined)[] = [];

  override willUpdate(changed: PropertyValues<this>) {
    if (changed.has('actor')) {
      this.seenInWillUpdate.push(this.note.value);
    }
  }

  override render() {
    this.renders++;
    return html`${this.note.value ?? 'no cart'}`;
  }
}
customElements.define('cart-note', CartNote);

afterEach(() => {
  document.body.replaceChildren();
});

describe('UseSelector', () => {
  describe('an actor given directly', () => {
    afterEach(() => {
      cart = createCart();
    });

    it('re-renders only when the selected value changes', async () => {
      const el = await mount(new CartBadge());
      const renders = el.renders;
      expect(el.shadowRoot?.textContent).toBe('0');

      cart.send({ type: 'note', note: 'not rendered' });
      await el.updateComplete;
      expect(el.renders).toBe(renders);

      cart.send({ type: 'add', item: 'a' });
      await el.updateComplete;
      expect(el.renders).toBe(renders + 1);
      expect(el.shadowRoot?.textContent).toBe('1');
    });

    it('does not stop the actor when the host is disconnected', async () => {
      const el = await mount(new CartBadge());

      el.remove();

      expect(cart.getSnapshot().status).toBe('active');
    });

    it('shows a change made while disconnected when connected again', async () => {
      const el = await mount(new CartBadge());
      el.remove();
      const renders = el.renders;

      cart.send({ type: 'add', item: 'a' });
      expect(el.renders).toBe(renders);

      await mount(el);
      expect(el.renders).toBe(renders + 1);
      expect(el.shadowRoot?.textContent).toBe('1');
    });

    it('does not re-render on reconnection when nothing changed', async () => {
      const el = await mount(new CartBadge());
      const renders = el.renders;

      el.remove();
      await mount(el);

      expect(el.renders).toBe(renders);
    });

    it('stops listening when the host is disconnected', () => {
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor: cart,
        selector: (snapshot) => snapshot.context.items.length,
      });
      controller.hostConnected();
      controller.hostDisconnected();
      // An update that runs after the disconnection does not subscribe again
      controller.hostUpdate();
      host.requestUpdate.mockClear();

      cart.send({ type: 'add', item: 'a' });

      expect(host.requestUpdate).not.toHaveBeenCalled();
      expect(controller.value).toBe(1);
    });

    it('compares with `equalityFn`', () => {
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor: cart,
        // A new array on each call: `Object.is` would see a change on every snapshot
        selector: (snapshot) => snapshot.context.items.map((item) => item.toUpperCase()),
        equalityFn: (a, b) => a.length === b.length && a.every((item, i) => item === b[i]),
      });
      controller.hostConnected();
      host.requestUpdate.mockClear();

      cart.send({ type: 'note', note: 'x' });
      expect(host.requestUpdate).not.toHaveBeenCalled();

      cart.send({ type: 'add', item: 'a' });
      expect(host.requestUpdate).toHaveBeenCalledOnce();
      expect(controller.value).toEqual(['A']);
    });
  });

  describe('an actor from a function', () => {
    it('is `undefined` while there is no actor', async () => {
      const el = await mount(new CartNote());

      expect(el.note.actor).toBeUndefined();
      expect(el.note.value).toBeUndefined();
      expect(el.shadowRoot?.textContent).toBe('no cart');
    });

    it('follows the actor the function returns, in the same update', async () => {
      const first = createCart();
      const second = createCart();
      first.send({ type: 'note', note: 'first' });
      second.send({ type: 'note', note: 'second' });
      const el = await mount(new CartNote());
      const renders = el.renders;

      el.actor = first;
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('first');
      // Subscribing to the new actor does not request a second update
      expect(el.renders).toBe(renders + 1);

      el.actor = second;
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('second');

      // The previous actor is no longer observed
      const before = el.renders;
      first.send({ type: 'note', note: 'ignored' });
      await el.updateComplete;
      expect(el.renders).toBe(before);

      second.send({ type: 'note', note: 'updated' });
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('updated');
    });

    it('is up to date in `willUpdate`, before the controller follows the new actor', async () => {
      const first = createCart();
      first.send({ type: 'note', note: 'first' });
      const el = await mount(new CartNote());

      el.actor = first;
      await el.updateComplete;

      expect(el.seenInWillUpdate).toEqual(['first']);
    });

    it('subscribes to an actor set while disconnected when connected', async () => {
      const el = new CartNote();
      const actor = createCart();
      actor.send({ type: 'note', note: 'set before' });
      el.actor = actor;

      await mount(el);
      expect(el.shadowRoot?.textContent).toBe('set before');

      actor.send({ type: 'note', note: 'observed' });
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('observed');
    });
  });

  describe('emitted events: `on`', () => {
    it('handles emitted events by type or with `*`, until unsubscribed', () => {
      const actor = createCart();
      const controller = new UseSelector(stubHost(), {
        actor,
        selector: (snapshot) => snapshot.context.items.length,
      });
      // Before the host connects: the handlers are kept by the controller
      const added: string[] = [];
      const all: string[] = [];
      const subscription = controller.on('added', (event) => added.push(event.item));
      controller.on('*', (event) => all.push(event.type));
      controller.hostConnected();

      actor.send({ type: 'add', item: 'a' });
      actor.send({ type: 'note', note: 'n' });
      subscription.unsubscribe();
      actor.send({ type: 'add', item: 'b' });

      expect(added).toEqual(['a']);
      expect(all).toEqual(['added', 'noted', 'added']);
    });

    it('receives nothing while the host is disconnected, and again once connected', async () => {
      const el = await mount(new CartBadge());
      const added: string[] = [];
      el.count.on('added', (event) => added.push(event.item));

      el.remove();
      cart.send({ type: 'add', item: 'while away' });
      await mount(el);
      cart.send({ type: 'add', item: 'back' });

      expect(added).toEqual(['back']);
      cart = createCart();
    });

    it('does not duplicate emitted event handlers after repeated reconnections', () => {
      const actor = createCart();
      const controller = new UseSelector(stubHost(), {
        actor,
        selector: (snapshot) => snapshot.context.items.length,
      });
      const added: string[] = [];
      controller.on('added', (event) => added.push(event.item));

      controller.hostConnected();
      controller.hostDisconnected();
      controller.hostConnected();
      controller.hostDisconnected();
      controller.hostConnected();
      actor.send({ type: 'add', item: 'once' });

      expect(added).toEqual(['once']);
    });

    it('follows the actor the function returns', async () => {
      const first = createCart();
      const second = createCart();
      const el = await mount(new CartNote());
      const notes: string[] = [];
      el.note.on('noted', (event) => notes.push(event.note));

      el.actor = first;
      await el.updateComplete;
      first.send({ type: 'note', note: 'first' });
      el.actor = second;
      await el.updateComplete;
      first.send({ type: 'note', note: 'ignored' });
      second.send({ type: 'note', note: 'second' });

      expect(notes).toEqual(['first', 'second']);
    });

    it('one failing handler does not keep the others from the event', () => {
      vi.useFakeTimers();
      const actor = createCart();
      const controller = new UseSelector(stubHost(), {
        actor,
        selector: (snapshot) => snapshot.context.items.length,
      });
      const received: string[] = [];
      controller.on('added', () => {
        throw new Error('handler');
      });
      controller.on('added', (event) => received.push(event.item));
      controller.hostConnected();

      actor.send({ type: 'add', item: 'x' });

      expect(received).toEqual(['x']);
      expect(() => vi.runAllTimers()).toThrow('handler');
      vi.useRealTimers();
    });

    it('handles `xstate.rejection` without delivering it to `*`, and follows reconnections and new actors', async () => {
      const first = createCart();
      const second = createCart();
      let current = first;
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor: () => current,
        selector: (snapshot) => snapshot.context.items.length,
      });
      const reasons: string[] = [];
      const wildcard: string[] = [];
      const sub = controller.on('xstate.rejection', ({ rejections }) => {
        reasons.push(rejections[0].reasons[0].type);
      });
      controller.on('*', (event) => wildcard.push(event.type));
      controller.hostConnected();

      first.send({ type: 'add', item: '' });
      expect(reasons).toEqual(['item.empty']);
      expect(wildcard).toEqual([]);

      // Nothing received while disconnected
      controller.hostDisconnected();
      first.send({ type: 'add', item: '' });
      expect(reasons).toEqual(['item.empty']);

      // Reconnects and follows a new actor returned by the function
      controller.hostConnected();
      current = second;
      controller.hostUpdate();
      first.send({ type: 'add', item: '' });
      second.send({ type: 'add', item: '' });
      expect(reasons).toEqual(['item.empty', 'item.empty']);

      sub.unsubscribe();
      second.send({ type: 'add', item: '' });
      expect(reasons).toHaveLength(2);
    });
  });

  describe('an actor that finishes', () => {
    it('sees the stopped snapshot', () => {
      const actor = createCart();
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor,
        selector: (snapshot) => snapshot.status,
      });
      controller.hostConnected();
      host.requestUpdate.mockClear();

      actor.stop();

      expect(controller.value).toBe('stopped');
      expect(host.requestUpdate).toHaveBeenCalledOnce();
    });

    it('sees the error snapshot, and the error is still reported as unhandled', async () => {
      const unhandled = captureUnhandled();
      const actor = createCart();
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor,
        selector: (snapshot) => snapshot.status,
      });
      controller.hostConnected();
      host.requestUpdate.mockClear();

      actor.send({ type: 'fail' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      unhandled.dispose();

      expect(controller.value).toBe('error');
      expect(host.requestUpdate).toHaveBeenCalledOnce();
      expect(unhandled.errors).toEqual([expect.objectContaining({ message: 'boom' })]);
    });
  });

  describe('value reads and `on` scoping', () => {
    it('evaluates `selector` on read and compares later snapshots with what the host rendered', async () => {
      const pricesMachine = setup({
        schemas: {
          context: types<Record<string, number>>(),
          events: { set: types<{ symbol: string; price: number }>() },
        },
      }).createMachine({
        context: { AAPL: 100, MSFT: 200 },
        on: {
          set: ({ context, event }) => ({ context: { ...context, [event.symbol]: event.price } }),
        },
      });
      const feed = createActor(pricesMachine).start();
      let selectorCalls = 0;

      class TickerProbe extends LitElement {
        static override properties = { symbol: {}, unrelated: {}, show: {} };
        symbol = 'AAPL';
        unrelated = 'a';
        show = true;
        renders = 0;
        price = new UseSelector(this, {
          actor: feed,
          selector: (snapshot) => {
            selectorCalls++;
            return snapshot.context[this.symbol];
          },
        });
        override render() {
          this.renders++;
          return html`${this.show ? this.price.value : 'hidden'}`;
        }
      }
      customElements.define('probe-ticker', TickerProbe);

      const el = await mount(new TickerProbe());
      expect(el.shadowRoot?.textContent).toBe('100');
      // Connect, the update before rendering, and the render's read
      expect(selectorCalls).toBe(3);

      // An unrelated host update: one evaluation before rendering, one in the render
      el.unrelated = 'b';
      await el.updateComplete;
      expect(selectorCalls).toBe(5);

      // A snapshot that leaves the selected price unchanged: one comparison, no render
      feed.send({ type: 'set', symbol: 'NVDA', price: 500 });
      await el.updateComplete;
      expect(selectorCalls).toBe(6);
      expect(el.renders).toBe(2);

      // Switching the closed-over property to MSFT (price 200) renders 200
      el.symbol = 'MSFT';
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('200');
      expect(el.renders).toBe(3);

      // An unrelated NVDA tick afterwards does not render: the comparison already uses 200
      feed.send({ type: 'set', symbol: 'NVDA', price: 501 });
      await el.updateComplete;
      expect(el.renders).toBe(3);

      // Now MSFT changes from 200 -> 100 (same number AAPL used to have): DOM must update to 100
      feed.send({ type: 'set', symbol: 'MSFT', price: 100 });
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('100');
      expect(el.renders).toBe(4);

      // A render that does not read `.value`; an unchanged price still does not render
      el.show = false;
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('hidden');
      feed.send({ type: 'set', symbol: 'MSFT', price: 100 });
      await el.updateComplete;
      expect(el.renders).toBe(5);
    });

    it('compares later snapshots with a selection read in `willUpdate`', async () => {
      const pricesMachine = setup({
        schemas: {
          context: types<Record<string, number>>(),
          events: { set: types<{ symbol: string; price: number }>() },
        },
      }).createMachine({
        context: { AAPL: 100, MSFT: 200 },
        on: {
          set: ({ context, event }) => ({ context: { ...context, [event.symbol]: event.price } }),
        },
      });
      const feed = createActor(pricesMachine).start();

      class DerivedTicker extends LitElement {
        static override properties = { symbol: {} };
        symbol = 'AAPL';
        shown = 0;
        price = new UseSelector(this, {
          actor: feed,
          selector: (snapshot) => snapshot.context[this.symbol],
        });
        override willUpdate() {
          this.shown = this.price.value;
        }
        override render() {
          return html`${this.shown}`;
        }
      }
      customElements.define('derived-ticker', DerivedTicker);

      const el = await mount(new DerivedTicker());
      el.symbol = 'MSFT';
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('200');

      // MSFT takes the price AAPL had when the host last compared: it must still render
      feed.send({ type: 'set', symbol: 'MSFT', price: 100 });
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('100');
    });

    it('reads the new actor before `on` switches, drops stale events, and does not replay early events', async () => {
      const first = createCart();
      const second = createCart();
      const el = await mount(new CartNote());
      el.actor = first;
      await el.updateComplete;

      const noted: string[] = [];
      const rejected: string[] = [];
      el.note.on('noted', (ev) => noted.push(ev.note));
      // Also listen to rejection via `actor` typed cast test-style on concrete CartActor
      el.note.on('xstate.rejection' as never, ((ev: { event: { type: string } }) =>
        rejected.push(ev.event.type)) as never);

      // The value getter reads the new source immediately, but its `on` subscription has not
      // switched yet. Events from the new actor in this window are not buffered or replayed.
      el.actor = second;
      second.send({ type: 'note', note: 'before-subscription' });
      expect(el.note.value).toBe('before-subscription');
      expect(noted).toEqual([]);

      // An old-actor notification notices the source change, switches subscriptions and drops
      // that stale event. Further events from the new actor are then delivered synchronously.
      first.send({ type: 'note', note: 'stale-note' });
      first.send({ type: 'add', item: '' });
      second.send({ type: 'note', note: 'from-second-right-away' });
      await el.updateComplete;

      expect(noted).toEqual(['from-second-right-away']);
      expect(rejected).toEqual([]);
      expect(el.shadowRoot?.textContent).toBe('from-second-right-away');

      // An event emitted by the old actor (`added`) also switches before the host update
      const third = createCart();
      el.actor = third;
      second.send({ type: 'add', item: 'stale-item' });
      third.send({ type: 'note', note: 'from-third' });
      await el.updateComplete;
      expect(noted).toEqual(['from-second-right-away', 'from-third']);

      // A rejection from the old actor is dropped as well
      const fourth = createCart();
      el.actor = fourth;
      third.send({ type: 'add', item: '' });
      await el.updateComplete;
      expect(rejected).toEqual([]);

      // An old actor that stops without emitting: the host update switches to the new one
      const fifth = createCart();
      fifth.send({ type: 'note', note: 'from-fifth' });
      el.actor = fifth;
      fourth.stop();
      await el.updateComplete;
      expect(el.shadowRoot?.textContent).toBe('from-fifth');
    });

    it('can only switch a suppressed update after the old actor notifies', async () => {
      class SuppressedCartNote extends CartNote {
        allowUpdate = true;

        override shouldUpdate(changed: PropertyValues<this>): boolean {
          return this.allowUpdate && super.shouldUpdate(changed);
        }
      }
      customElements.define('suppressed-cart-note', SuppressedCartNote);

      const first = createCart();
      const second = createCart();
      const el = new SuppressedCartNote();
      el.actor = first;
      await mount(el);

      const noted: string[] = [];
      el.note.on('noted', (event) => noted.push(event.note));

      // Lit suppresses hostUpdate, so value is fresh but the listener is still on `first`.
      el.allowUpdate = false;
      el.actor = second;
      await el.updateComplete;
      expect(el.note.value).toBe('');
      second.send({ type: 'note', note: 'before-old-notification' });
      expect(noted).toEqual([]);

      // An event from `first` detects the new source, drops the stale event and resubscribes.
      first.send({ type: 'note', note: 'stale' });
      second.send({ type: 'note', note: 'after-old-notification' });
      expect(noted).toEqual(['after-old-notification']);
    });

    it('switches when the only handler changes the actor while an event is delivered', () => {
      const first = createCart();
      const second = createCart();
      let current: CartActor = first;
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor: () => current,
        selector: (snapshot) => snapshot.context.note,
      });
      const noted: string[] = [];
      controller.on('noted', (event) => {
        noted.push(event.note);
        current = second;
      });
      controller.hostConnected();

      // No `hostUpdate` runs: the switch can only come from the delivery itself
      first.send({ type: 'note', note: 'swap' });
      second.send({ type: 'note', note: 'from-second' });
      expect(noted).toEqual(['swap', 'from-second']);
    });

    it('switches on an old-actor event with no handler registered', () => {
      const first = createCart();
      const second = createCart();
      let current: CartActor = first;
      const host = stubHost();
      const controller = new UseSelector(host, {
        actor: () => current,
        selector: (snapshot) => snapshot.context.note,
      });
      controller.hostConnected();

      current = second;
      first.send({ type: 'note', note: 'stale' });
      host.requestUpdate.mockClear();
      // Subscribed to `second` now: its snapshots request an update without `hostUpdate`
      second.send({ type: 'note', note: 'from-second' });
      expect(host.requestUpdate).toHaveBeenCalledTimes(1);
      expect(controller.value).toBe('from-second');
    });

    it('handles re-entrant disconnect, actor swap, unsubscribe and new listeners while delivering an event', async () => {
      const first = createCart();
      const second = createCart();
      const el = await mount(new CartNote());
      el.actor = first;
      await el.updateComplete;

      // 1. Disconnecting inside handler1 prevents handler2 and future-registered handler3 from firing
      const log: string[] = [];
      const s1 = el.note.on('noted', (ev) => {
        log.push(`h1:${ev.note}`);
        el.remove();
        el.note.on('noted', (ev3) => log.push(`h3:${ev3.note}`));
      });
      const s2 = el.note.on('noted', (ev) => {
        log.push(`h2:${ev.note}`);
      });

      first.send({ type: 'note', note: 'disconnect-mid' });
      expect(log).toEqual(['h1:disconnect-mid']);
      s1.unsubscribe();
      s2.unsubscribe();

      // 2. Switching actor inside handler1 switches subscription and stops delivering `first`'s event
      await mount(el);
      const swapLog: string[] = [];
      const swap1 = el.note.on('noted', (ev) => {
        swapLog.push(`swap-h1:${ev.note}`);
        el.actor = second;
      });
      const swap2 = el.note.on('noted', (ev) => {
        swapLog.push(`swap-h2:${ev.note}`);
      });
      first.send({ type: 'note', note: 'swap-mid' });
      second.send({ type: 'note', note: 'after-swap' });
      await el.updateComplete;
      expect(swapLog).toEqual(['swap-h1:swap-mid', 'swap-h1:after-swap', 'swap-h2:after-swap']);
      swap1.unsubscribe();
      swap2.unsubscribe();

      // 3. Handler1 unsubscribing handler2 skips handler2 on the in-flight event
      const third = createCart();
      el.actor = third;
      await el.updateComplete;
      const unsubLog: string[] = [];
      let subB: { unsubscribe(): void } | undefined;
      el.note.on('noted', (ev) => {
        unsubLog.push(`u1:${ev.note}`);
        subB?.unsubscribe();
      });
      subB = el.note.on('noted', (ev) => {
        unsubLog.push(`u2:${ev.note}`);
      });
      third.send({ type: 'note', note: 'only-u1' });
      expect(unsubLog).toEqual(['u1:only-u1']);
    });
  });
});

// Type-level checks: `npm run typecheck`
export const typeChecks = (host: CartNote, ref: CartActor, maybe: () => CartActor | undefined) => {
  // An `ActorRef`, the type XState recommends for consumers, is accepted
  const fixed = new UseSelector(host, {
    actor: ref,
    selector: (snapshot) => snapshot.context.items.length,
  });
  const count: number = fixed.value;

  const fromFunction = new UseSelector(host, {
    actor: maybe,
    selector: (snapshot) => snapshot.context.note,
  });
  // @ts-expect-error the function can return no actor
  const note: string = fromFunction.value;
  const maybeNote: string | undefined = fromFunction.value;

  fixed.on('added', (event) => event.item.toUpperCase());
  // @ts-expect-error unknown emitted event
  fixed.on('nope', () => {});
  // A function source: the events of the actor it returns
  fromFunction.on('noted', (event) => event.note.toUpperCase());

  const always = new UseSelector(host, {
    actor: () => ref,
    selector: (snapshot) => snapshot.context.note,
  });
  const alwaysNote: string = always.value;

  new UseSelector(host, {
    actor: ref,
    // @ts-expect-error unknown context field
    selector: (snapshot) => snapshot.context.nope,
  });

  new UseSelector(host, {
    actor: ref,
    // @ts-expect-error `equalityFn` compares numbers, the selector returns `string[]`
    selector: (snapshot) => snapshot.context.items,
    equalityFn: (a: number, b: number) => a === b,
  });

  // On an `Actor` (`createActor`), `on('xstate.rejection', ...)` is typed from `schemas.rejections`
  const concrete = new UseSelector(host, {
    actor: createCart(),
    selector: (snapshot) => snapshot.context.items.length,
  });
  concrete.on('xstate.rejection', ({ rejections }) => {
    const reason: 'item.empty' = rejections[0].reasons[0].type;
    void reason;
  });

  return [count, note, maybeNote, alwaysNote];
};
