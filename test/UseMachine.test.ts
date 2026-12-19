import { afterEach, describe, expect, it, vi } from 'vitest';
import { html, LitElement, render } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import {
  createAsyncLogic,
  createCallbackLogic,
  createMachine,
  setup,
  types,
  type SnapshotFrom,
} from 'xstate';
import { UseMachine, type EmittedEventMap } from '../xstate-lit/src/index.js';

const toggleMachine = setup({
  schemas: {
    context: types<{ count: number; label: string }>(),
    events: {
      INC: types<void>(),
      TOGGLE: types<void>(),
      RENAME: types<{ label: string }>(),
    },
    emitted: {
      renamed: types<{ label: string }>(),
      incremented: types<{ count: number }>(),
    },
    rejections: {
      'count.max': types<{ max: number }>(),
    },
  },
}).createMachine({
  context: { count: 0, label: '' },
  initial: 'off',
  states: {
    off: {
      on: {
        TOGGLE: { target: 'on' },
      },
    },
    on: {
      on: {
        INC: ({ context, reject }, enq) => {
          if (context.count >= 2) {
            return reject([{ type: 'count.max', max: 2 }]);
          }
          enq.emit({ type: 'incremented', count: context.count + 1 });
          return { context: { count: context.count + 1 } };
        },
        RENAME: ({ event }, enq) => {
          enq.emit({ type: 'renamed', label: event.label });
          return { context: { label: event.label } };
        },
        TOGGLE: { target: 'off' },
      },
    },
  },
});

const boomMachine = createMachine({
  initial: 'idle',
  states: {
    idle: {
      on: {
        go: () => {
          throw new Error('boom');
        },
      },
    },
  },
});

type ToggleSnapshot = SnapshotFrom<typeof toggleMachine>;

class TestHost extends LitElement {
  statuses: string[] = [];
  renders = 0;
  controller = new UseMachine(this, {
    machine: toggleMachine,
    onSnapshot: (snapshot: ToggleSnapshot) => this.statuses.push(snapshot.status),
  });

  override render() {
    this.renders++;
    return html`${this.controller.snapshot.context.count}`;
  }
}
customElements.define('test-host', TestHost);

/** A host that only records the controller: connection is driven by calling its hooks. */
const stubHost = () => ({
  addController: vi.fn(),
  removeController: vi.fn(),
  requestUpdate: vi.fn(),
  updateComplete: Promise.resolve(true),
});

const mount = async <T extends HTMLElement>(el: T): Promise<T> => {
  document.body.append(el);
  await (el as unknown as LitElement).updateComplete;
  return el;
};

/** Waits past the macrotask XState uses to report unhandled errors. */
const nextMacrotask = () => new Promise((resolve) => setTimeout(resolve, 20));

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

afterEach(() => {
  document.body.replaceChildren();
});

describe('UseMachine', () => {
  it('exposes the actor before the host is connected', () => {
    const host = new TestHost();

    expect(host.controller.snapshot.status).toBe('active');
    expect(host.controller.snapshot.value).toBe('off');
    expect(host.controller.actor).toBe(host.controller.actorRef);
    expect(host.statuses).toEqual([]);
  });

  it('starts the actor on connect and re-renders on every snapshot', async () => {
    const host = await mount(new TestHost());
    const renders = host.renders;

    host.controller.trigger.TOGGLE();
    host.controller.trigger.INC();
    await host.updateComplete;

    expect(host.statuses).toEqual(['active', 'active', 'active']);
    expect(host.renders).toBe(renders + 1);
    expect(host.shadowRoot?.textContent).toBe('1');
  });

  it('sends events with payload through `trigger` and `send`', async () => {
    const host = await mount(new TestHost());

    host.controller.trigger.TOGGLE();
    host.controller.trigger.RENAME({ label: 'a' });
    expect(host.controller.snapshot.context.label).toBe('a');

    host.controller.send({ type: 'RENAME', label: 'b' });
    expect(host.controller.snapshot.context.label).toBe('b');
  });

  it('`can` follows the machine: states, inline guards and the actor status', async () => {
    const host = await mount(new TestHost());
    const { can, trigger } = host.controller;

    expect(can.INC()).toBe(false);
    expect(can.TOGGLE()).toBe(true);

    trigger.TOGGLE();
    expect(can.INC()).toBe(true);
    expect(can.RENAME({ label: 'x' })).toBe(true);

    trigger.INC();
    trigger.INC();
    expect(can.INC()).toBe(false);

    host.remove();
    expect(can.TOGGLE()).toBe(false);
  });

  it('`check` gives the status and the typed `reject` reasons, without running the transition', async () => {
    const host = await mount(new TestHost());
    const { check, trigger } = host.controller;

    expect(check.INC()).toEqual({ status: 'unhandled' });
    expect(check.TOGGLE()).toEqual({ status: 'accepted' });

    trigger.TOGGLE();
    trigger.INC();
    trigger.INC();
    const emitted = vi.fn();
    host.controller.on('*', emitted);

    expect(check.INC()).toEqual({
      status: 'rejected',
      rejections: [{ source: 'on', reasons: [{ type: 'count.max', max: 2 }] }],
    });
    expect(host.controller.can.INC()).toBe(false);
    expect(check.RENAME({ label: 'x' })).toEqual({ status: 'accepted' });
    // Neither runs the transition: no emitted events, no context change
    expect(emitted).not.toHaveBeenCalled();
    expect(host.controller.snapshot.context).toEqual({ count: 2, label: '' });

    host.remove();
    expect(check.TOGGLE()).toEqual({ status: 'unhandled' });
    await mount(host);
    expect(check.TOGGLE()).toEqual({ status: 'accepted' });
    expect(host.controller.check).toBe(check);
  });

  // Before xstate@6.0.0-beta.4, `snapshot.can()` threw for a transition that spawns a registered
  // actor by name
  it('`can` answers for transitions that spawn a registered actor', async () => {
    const spawnMachine = setup({
      schemas: { events: { START: types<void>() } },
      actors: { worker: createMachine({}) },
    }).createMachine({
      initial: 'idle',
      states: {
        idle: {
          on: {
            START: (_, enq) => {
              enq.spawn('worker');
              return { target: 'running' };
            },
          },
        },
        running: {},
      },
    });
    const host = stubHost();
    const controller = new UseMachine(host, { machine: spawnMachine });
    controller.hostConnected();

    expect(controller.can.START()).toBe(true);
    // `can` does not run the transition
    expect(Object.keys(controller.snapshot.children)).toEqual([]);

    controller.trigger.START();
    expect(controller.snapshot.value).toBe('running');
    expect(Object.keys(controller.snapshot.children)).toHaveLength(1);
    expect(controller.can.START()).toBe(false);
  });

  it('ignores an event when `can` is false, and XState warns in development builds', async () => {
    const host = await mount(new TestHost());
    const { can, trigger } = host.controller;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(can.INC()).toBe(false);
    trigger.INC();

    expect(host.controller.snapshot.value).toBe('off');
    expect(host.controller.snapshot.context.count).toBe(0);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('received event "INC" in state "off" with no matching transition'),
    );
    warn.mockRestore();
  });

  // Since xstate@6.0.0-beta.8 the callback replaces the development warning
  // xstate@6.0.0-beta.9 (experimental): invariants and `ensures` are assertions against bugs,
  // not rules for the UI. `can` and `check` do not evaluate them: refuse events with `reject`
  it('`can` and `check` do not evaluate invariants or `ensures`: a violation errors the actor', () => {
    const contractMachine = setup({
      schemas: {
        context: types<{ n: number }>(),
        events: { dec: types<void>(), double: types<void>() },
      },
    }).createMachine({
      id: 'contract',
      context: { n: 0 },
      invariants: { nonNegative: ({ snapshot }) => snapshot.context.n >= 0 },
      on: {
        dec: ({ context }) => ({ context: { n: context.n - 1 } }),
        double: ({ context }) => ({
          context: { n: context.n * 2 + 1 },
          ensures: { doubles: ({ before, after }) => after.context.n === before.context.n * 2 },
        }),
      },
    });
    const onError = vi.fn();
    const controller = new UseMachine(stubHost(), { machine: contractMachine, onError });
    controller.hostConnected();

    expect(controller.can.dec()).toBe(true);
    expect(controller.check.dec()).toEqual({ status: 'accepted' });
    expect(controller.can.double()).toBe(true);

    controller.trigger.dec();
    expect(controller.snapshot.status).toBe('error');
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'ContractViolationError',
        kind: 'invariant',
        assertion: 'nonNegative',
      }),
    );
    expect(controller.can.double()).toBe(false);

    // A new actor on reconnection; an `ensures` violation errors it the same way
    controller.hostDisconnected();
    controller.hostConnected();
    expect(controller.snapshot.status).toBe('active');
    controller.trigger.double();
    expect(onError).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'ensures', assertion: 'doubles' }),
    );
  });

  it('reports an ignored event to `options.onUnhandledEvent`, also after a reconnection', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onUnhandledEvent = vi.fn();
    const controller = new UseMachine(stubHost(), {
      machine: toggleMachine,
      options: { onUnhandledEvent },
    });
    controller.hostConnected();

    controller.trigger.INC();
    // A new actor, created with the same options
    controller.hostDisconnected();
    controller.hostConnected();
    controller.trigger.INC();

    expect(onUnhandledEvent.mock.calls.map(([event, snapshot]) => [event, snapshot.value])).toEqual([
      [{ type: 'INC' }, 'off'],
      [{ type: 'INC' }, 'off'],
    ]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it.each(['trigger', 'can', 'check'] as const)(
    '`%s` is not a thenable and ignores symbol keys',
    async (key) => {
      const proxy = new TestHost().controller[key];

      expect((proxy as Record<string, unknown>).then).toBeUndefined();
      expect((proxy as Record<symbol, unknown>)[Symbol.toPrimitive]).toBeUndefined();
      await expect(Promise.resolve(proxy)).resolves.toBe(proxy);
    },
  );

  it.each(['trigger', 'can', 'check'] as const)(
    '`%s` sends no event when JavaScript serializes or converts it',
    async (key) => {
      const seen: string[] = [];
      const anyEventMachine = createMachine({
        on: {
          '*': ({ event }) => {
            seen.push(event.type);
            return {};
          },
        },
      });
      const host = stubHost();
      const controller = new UseMachine(host, { machine: anyEventMachine });
      controller.hostConnected();
      const proxy = controller[key] as Record<string, unknown>;

      expect(proxy.toJSON).toBeUndefined();
      for (const name of Object.getOwnPropertyNames(Object.prototype)) {
        expect(proxy[name]).toBe(Reflect.get({}, name));
      }
      expect(JSON.stringify({ proxy })).toBe('{"proxy":{}}');
      expect(String(proxy)).toBe('[object Object]');
      expect(seen).toEqual([]);
    },
  );

  it('keeps `trigger` and `can` usable across reconnections (stable proxies)', async () => {
    const host = await mount(new TestHost());
    const { trigger, can } = host.controller;
    const firstActor = host.controller.actor;

    trigger.TOGGLE();
    trigger.INC();
    expect(host.controller.snapshot.context.count).toBe(1);

    host.remove();
    expect(can.TOGGLE()).toBe(false);

    await mount(host);
    expect(host.controller.actor).not.toBe(firstActor);
    expect(can.TOGGLE()).toBe(true);

    // The kept proxies reach the new actor; XState's `actor.trigger` would reach the stopped one
    trigger.TOGGLE();
    trigger.INC();
    expect(host.controller.snapshot.context.count).toBe(1);
    expect(firstActor.getSnapshot().context.count).toBe(1);
    expect(host.controller.trigger).toBe(trigger);
  });

  it('notifies the stopped snapshot on disconnect without rendering the leaving host', async () => {
    const host = await mount(new TestHost());
    const renders = host.renders;

    host.remove();
    await host.updateComplete;

    expect(host.statuses.at(-1)).toBe('stopped');
    expect(host.renders).toBe(renders);
  });

  it('renders the stopped snapshot when stopped while connected', async () => {
    const host = await mount(new TestHost());
    const renders = host.renders;

    host.controller.stopService();
    await host.updateComplete;

    expect(host.statuses.at(-1)).toBe('stopped');
    expect(host.renders).toBe(renders + 1);
  });

  it('notifies the stopped snapshot on disconnect and creates a new actor on reconnect', async () => {
    const host = await mount(new TestHost());
    host.controller.trigger.TOGGLE();
    const firstActor = host.controller.actor;

    host.remove();
    expect(host.statuses.at(-1)).toBe('stopped');
    expect(firstActor.getSnapshot().status).toBe('stopped');

    await mount(host);
    expect(host.controller.actor).not.toBe(firstActor);
    expect(host.controller.snapshot.value).toBe('off');
    expect(host.statuses.at(-1)).toBe('active');

    host.controller.trigger.TOGGLE();
    expect(host.controller.snapshot.value).toBe('on');
  });

  it('`actor.trigger` read before an `await` drops a response that arrives after a reconnection', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = await mount(new TestHost());
    host.controller.trigger.TOGGLE();

    // A request starts in the first session
    const session = host.controller.actor.trigger;
    let respond!: (label: string) => void;
    const response = new Promise<string>((resolve) => (respond = resolve));
    const pending = response.then((label) => session.RENAME({ label }));

    // The element is moved in the DOM while the request is pending
    host.remove();
    await mount(host);
    host.controller.trigger.TOGGLE();

    respond('stale');
    await pending;

    expect(host.controller.snapshot.context.label).toBe('');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not delivered (stopped)'));

    // `controller.trigger` would have delivered it to the new session
    host.controller.trigger.RENAME({ label: 'stale' });
    expect(host.controller.snapshot.context.label).toBe('stale');
    warn.mockRestore();
  });

  it('does not subscribe twice when started again while connected', async () => {
    const host = await mount(new TestHost());
    const { subscription } = host.controller;

    host.controller.startService();

    expect(host.controller.subscription).toBe(subscription);
  });

  it('can connect after `stopService` was called before the first connection', () => {
    const host = stubHost();
    const controller = new UseMachine(host, { machine: toggleMachine });
    const actor = controller.actor;

    controller.stopService();
    controller.hostConnected();

    expect(controller.actor).toBe(actor);
    expect(controller.snapshot.status).toBe('active');
    controller.trigger.TOGGLE();
    expect(controller.snapshot.value).toBe('on');
  });

  const finalMachine = createMachine({
    initial: 'idle',
    states: { idle: { on: { go: { target: 'finished' } } }, finished: { type: 'final' } },
  });

  it.each([
    ['done', finalMachine],
    ['error', boomMachine],
  ] as const)('starts a new actor when started again after `%s`', (status, machine) => {
    const host = stubHost();
    const controller = new UseMachine(host, { machine, onError: () => {} });
    controller.hostConnected();
    controller.send({ type: 'go' });
    expect(controller.snapshot.status).toBe(status);
    const finished = controller.actor;

    controller.startService();

    expect(controller.actor).not.toBe(finished);
    expect(controller.snapshot.status).toBe('active');
    expect(controller.snapshot.value).toBe('idle');
  });

  describe("reconnect: 'restore'", () => {
    const timerMachine = createMachine({
      initial: 'waiting',
      states: {
        waiting: { after: { 1000: { target: 'ready' } } },
        ready: {},
      },
    });

    /** A minimal host: connect and disconnect are driven by the test. */
    const createHost = () => {
      const controllers: { hostConnected?: () => void; hostDisconnected?: () => void }[] = [];
      const host = {
        addController: (c: (typeof controllers)[number]) => controllers.push(c),
        removeController: vi.fn(),
        requestUpdate: vi.fn(),
        updateComplete: Promise.resolve(true),
        connect:() => controllers.forEach((c) => c.hostConnected?.()),
        disconnect: () => controllers.forEach((c) => c.hostDisconnected?.()),
      };
      return host;
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it('resumes the state the actor had when the host was disconnected', async () => {
      const statuses: string[] = [];
      const host = createHost();
      const controller = new UseMachine(host, {
        machine: toggleMachine,
        reconnect: 'restore',
        onSnapshot: (snapshot) => statuses.push(snapshot.status),
      });

      host.connect();
      controller.trigger.TOGGLE();
      controller.trigger.INC();
      controller.trigger.RENAME({ label: 'kept' });
      const firstActor = controller.actor;

      host.disconnect();
      host.connect();

      expect(controller.actor).not.toBe(firstActor);
      expect(controller.snapshot.value).toBe('on');
      expect(controller.snapshot.context).toEqual({ count: 1, label: 'kept' });
      expect(statuses.slice(-2)).toEqual(['stopped', 'active']);

      controller.trigger.INC();
      expect(controller.snapshot.context.count).toBe(2);
    });

    it('keeps the deadline of pending timers while disconnected', () => {
      vi.useFakeTimers();
      const host = createHost();
      const controller = new UseMachine(host, { machine: timerMachine, reconnect: 'restore' });

      host.connect();
      vi.advanceTimersByTime(300);
      host.disconnect();
      vi.advanceTimersByTime(200);
      host.connect();

      vi.advanceTimersByTime(499);
      expect(controller.snapshot.value).toBe('waiting');
      vi.advanceTimersByTime(1);
      expect(controller.snapshot.value).toBe('ready');
    });

    it('fires a timer that expired while disconnected', () => {
      vi.useFakeTimers();
      const host = createHost();
      const controller = new UseMachine(host, { machine: timerMachine, reconnect: 'restore' });

      host.connect();
      host.disconnect();
      vi.advanceTimersByTime(1500);
      host.connect();
      vi.advanceTimersByTime(0);

      expect(controller.snapshot.value).toBe('ready');
    });

    it('restores with the `createActor` options, except `input`', () => {
      const inputMachine = setup({
        schemas: {
          input: types<{ id: string }>(),
          context: types<{ id: string; renamed: boolean }>(),
          events: { RENAME: types<void>() },
        },
      }).createMachine({
        context: ({ input }) => ({ id: input.id, renamed: false }),
        on: { RENAME: () => ({ context: { renamed: true } }) },
      });
      const inspect = vi.fn();
      const host = createHost();
      const controller = new UseMachine(host, {
        machine: inputMachine,
        reconnect: 'restore',
        options: { input: { id: 'a' }, inspect },
      });

      host.connect();
      controller.trigger.RENAME();
      host.disconnect();
      controller.options = { input: { id: 'b' }, inspect };
      inspect.mockClear();
      host.connect();

      // Resumed, not initialized again from the new `input`
      expect(controller.snapshot.context).toEqual({ id: 'a', renamed: true });
      expect(inspect).toHaveBeenCalled();
    });

    it('restarts an actor that had finished with an error', () => {
      const host = createHost();
      const controller = new UseMachine(host, {
        machine: boomMachine,
        reconnect: 'restore',
        onError: () => {},
      });

      host.connect();
      controller.send({ type: 'go' });
      expect(controller.snapshot.status).toBe('error');

      host.disconnect();
      host.connect();
      expect(controller.snapshot.status).toBe('active');
    });

    it('restarts when `machine` was reassigned while disconnected', () => {
      const host = createHost();
      const controller = new UseMachine(host, { machine: toggleMachine, reconnect: 'restore' });

      host.connect();
      controller.trigger.TOGGLE();
      host.disconnect();
      controller.machine = toggleMachine.provide({});
      host.connect();

      expect(controller.snapshot.value).toBe('off');
    });

    it('runs invoked work again on restore, unless it had finished', async () => {
      const log: string[] = [];
      const machine = setup({
        actors: {
          load: createAsyncLogic({
            run: async ({ input, signal }: { input: string; signal: AbortSignal }) => {
              log.push(`run ${input}`);
              signal.addEventListener('abort', () => log.push(`abort ${input}`));
              await new Promise((resolve) => setTimeout(resolve, input === 'slow' ? 50 : 0));
            },
          }),
          listen: createCallbackLogic(() => {
            log.push('listen');
            return () => log.push('unlisten');
          }),
        },
      }).createMachine({
        invoke: { src: 'listen' },
        type: 'parallel',
        states: {
          quick: {
            initial: 'loading',
            states: {
              loading: { invoke: { src: 'load', input: 'quick', onDone: { target: 'loaded' } } },
              loaded: {},
            },
          },
          slow: {
            initial: 'loading',
            states: {
              loading: { invoke: { src: 'load', input: 'slow', onDone: { target: 'loaded' } } },
              loaded: {},
            },
          },
        },
      });
      const host = createHost();
      const controller = new UseMachine(host, { machine, reconnect: 'restore' });

      host.connect();
      await new Promise((resolve) => setTimeout(resolve, 10));
      host.disconnect();
      expect(log).toEqual(['listen', 'run quick', 'run slow', 'unlisten', 'abort slow']);

      log.length = 0;
      host.connect();
      // The finished request is not repeated; the one in flight and the callback start again
      expect(log).toEqual(['listen', 'run slow']);
      expect(controller.snapshot.value).toEqual({ quick: 'loaded', slow: 'loading' });
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(controller.snapshot.value).toEqual({ quick: 'loaded', slow: 'loaded' });
      host.disconnect();
    });

    it('keeps the state of rows that `repeat` moves only with `restore`', async () => {
      class RestartRow extends LitElement {
        controller = new UseMachine(this, { machine: toggleMachine });
      }
      class RestoreRow extends LitElement {
        controller = new UseMachine(this, { machine: toggleMachine, reconnect: 'restore' });
      }
      customElements.define('restart-row', RestartRow);
      customElements.define('restore-row', RestoreRow);
      const container = document.body.appendChild(document.createElement('div'));
      const list = (ids: string[]) =>
        html`${repeat(
          ids,
          (id) => id,
          (id) => html`<restart-row data-id=${id}></restart-row><restore-row data-id=${id}></restore-row>`,
        )}`;
      const rows = <T extends Element>(tag: string) =>
        [...container.querySelectorAll(tag)].map((row) => row as unknown as T);

      render(list(['a', 'b', 'c']), container);
      const restartRows = rows<RestartRow>('restart-row');
      const restoreRows = rows<RestoreRow>('restore-row');
      for (const row of [...restartRows, ...restoreRows]) {
        row.controller.trigger.TOGGLE();
      }
      const actors = restartRows.map((row) => row.controller.actor);

      // Reordering moves the same elements, which disconnects and reconnects the moved ones
      render(list(['c', 'a', 'b']), container);
      expect(rows<RestartRow>('restart-row').map((row) => row.dataset.id)).toEqual(['c', 'a', 'b']);
      expect(new Set(rows('restart-row'))).toEqual(new Set(restartRows));

      const moved = restartRows.filter((row, index) => row.controller.actor !== actors[index]);
      expect(moved.length).toBeGreaterThan(0);
      for (const row of moved) {
        expect(row.controller.snapshot.value).toBe('off');
      }
      for (const row of restoreRows) {
        expect(row.controller.snapshot.value).toBe('on');
      }
    });

    it('restarts by default', () => {
      const host = createHost();
      const controller = new UseMachine(host, { machine: toggleMachine });

      host.connect();
      controller.trigger.TOGGLE();
      host.disconnect();
      host.connect();

      expect(controller.reconnect).toBe('restart');
      expect(controller.snapshot.value).toBe('off');
    });
  });

  describe('emitted events', () => {
    it('`on` handles emitted events by type or with `*`, until unsubscribed', async () => {
      const host = await mount(new TestHost());
      const renamed: string[] = [];
      const all: string[] = [];
      const subscription = host.controller.on('renamed', (event) => renamed.push(event.label));
      host.controller.on('*', (event) => all.push(event.type));

      host.controller.trigger.TOGGLE();
      host.controller.trigger.INC();
      host.controller.trigger.RENAME({ label: 'a' });
      subscription.unsubscribe();
      host.controller.trigger.RENAME({ label: 'b' });

      expect(renamed).toEqual(['a']);
      expect(all).toEqual(['incremented', 'renamed', 'renamed']);
    });

    it('`on` keeps handling events after a reconnection, unlike `actor.on`', async () => {
      const host = await mount(new TestHost());
      const fromController: string[] = [];
      const fromActor: string[] = [];
      host.controller.on('renamed', (event) => fromController.push(event.label));
      host.controller.actor.on('renamed', (event) => fromActor.push(event.label));

      host.remove();
      await mount(host);
      host.controller.trigger.TOGGLE();
      host.controller.trigger.RENAME({ label: 'after' });

      expect(fromController).toEqual(['after']);
      expect(fromActor).toEqual([]);
    });

    it('`on("xstate.rejection", ...)` receives rejections across reconnections, not `*` or `dispatchEmitted`', async () => {
      class RejectionHost extends LitElement {
        controller = new UseMachine(this, {
          machine: toggleMachine,
          reconnect: 'restore',
          dispatchEmitted: true,
        });
      }
      customElements.define('rejection-host', RejectionHost);
      const host = await mount(new RejectionHost());
      const rejections: { eventType: string; max: number }[] = [];
      const wildcard: string[] = [];
      const domRejection = vi.fn();
      const sub = host.controller.on('xstate.rejection', ({ event, rejections: groups }) => {
        rejections.push({ eventType: event.type, max: groups[0].reasons[0].max });
      });
      host.controller.on('*', (event) => wildcard.push(event.type));
      host.addEventListener('xstate.rejection', domRejection);

      host.controller.trigger.TOGGLE();
      host.controller.trigger.INC();
      host.controller.trigger.INC();
      // `can` and `check` evaluate without emitting `xstate.rejection`
      expect(host.controller.can.INC()).toBe(false);
      expect(host.controller.check.INC().status).toBe('rejected');
      expect(rejections).toEqual([]);

      host.controller.trigger.INC();
      expect(rejections).toEqual([{ eventType: 'INC', max: 2 }]);
      expect(wildcard).toEqual(['incremented', 'incremented']);
      expect(domRejection).not.toHaveBeenCalled();

      // Keeps receiving rejections from the new actor created on reconnect
      host.remove();
      await mount(host);
      host.controller.trigger.INC();
      expect(rejections).toEqual([
        { eventType: 'INC', max: 2 },
        { eventType: 'INC', max: 2 },
      ]);

      sub.unsubscribe();
      host.controller.trigger.INC();
      expect(rejections).toHaveLength(2);
    });

    it('passes `options.onRejection` to fresh and restored actors on reconnect', async () => {
      const seen: number[] = [];
      class OnRejectionHost extends LitElement {
        controller = new UseMachine(this, {
          machine: toggleMachine,
          reconnect: 'restore',
          options: {
            onRejection: (_event, rejections) => {
              seen.push(rejections[0].reasons[0].max);
            },
          },
        });
      }
      customElements.define('on-rejection-host', OnRejectionHost);
      const host = await mount(new OnRejectionHost());

      host.controller.trigger.TOGGLE();
      host.controller.trigger.INC();
      host.controller.trigger.INC();
      host.controller.trigger.INC();
      expect(seen).toEqual([2]);

      host.remove();
      await mount(host);
      host.controller.trigger.INC();
      expect(seen).toEqual([2, 2]);
    });

    it('one failing `on` handler does not keep the others from the event', async () => {
      vi.useFakeTimers();
      const host = await mount(new TestHost());
      const received: string[] = [];
      host.controller.on('renamed', () => {
        throw new Error('handler');
      });
      host.controller.on('renamed', (event) => received.push(event.label));

      host.controller.trigger.TOGGLE();
      host.controller.trigger.RENAME({ label: 'x' });

      expect(received).toEqual(['x']);
      expect(() => vi.runAllTimers()).toThrow('handler');
      vi.useRealTimers();
    });

    it('does not dispatch DOM events by default', async () => {
      const host = await mount(new TestHost());
      const listener = vi.fn();
      host.addEventListener('renamed', listener);

      host.controller.trigger.TOGGLE();
      host.controller.trigger.RENAME({ label: 'x' });

      expect(listener).not.toHaveBeenCalled();
    });

    describe('dispatchEmitted', () => {
      class EmittingHost extends LitElement {
        static init: boolean | { bubbles?: boolean; composed?: boolean } = true;
        controller = new UseMachine(this, {
          machine: toggleMachine,
          dispatchEmitted: EmittingHost.init,
        });
      }
      customElements.define('emitting-host', EmittingHost);

      it('dispatches each emitted event on the host, with the payload as `detail`', async () => {
        EmittingHost.init = true;
        const host = await mount(new EmittingHost());
        const events: CustomEvent<{ label: string }>[] = [];
        host.addEventListener('renamed', (ev) => events.push(ev as CustomEvent));

        host.controller.trigger.TOGGLE();
        host.controller.trigger.RENAME({ label: 'a' });

        expect(events).toHaveLength(1);
        expect(events[0]).toBeInstanceOf(CustomEvent);
        expect(events[0]).toMatchObject({
          type: 'renamed',
          detail: { label: 'a' },
          bubbles: false,
          composed: true,
        });
      });

      it('uses the given `EventInit`', async () => {
        EmittingHost.init = { bubbles: true };
        const host = await mount(new EmittingHost());
        const events: Event[] = [];
        host.addEventListener('renamed', (ev) => events.push(ev));

        host.controller.trigger.TOGGLE();
        host.controller.trigger.RENAME({ label: 'a' });

        expect(events[0]).toMatchObject({ bubbles: true, composed: false });
      });

      it('queues a `trigger` called from a listener, and dispatches its events in order', async () => {
        EmittingHost.init = true;
        const host = await mount(new EmittingHost());
        const log: string[] = [];
        host.addEventListener('renamed', (ev) => {
          const { label } = (ev as CustomEvent<{ label: string }>).detail;
          log.push(`${label} (snapshot: ${host.controller.snapshot.context.label})`);
          if (label === 'a') {
            host.controller.trigger.RENAME({ label: 'b' });
            log.push(`after trigger (snapshot: ${host.controller.snapshot.context.label})`);
          }
        });

        host.controller.trigger.TOGGLE();
        host.controller.trigger.RENAME({ label: 'a' });

        expect(log).toEqual([
          'a (snapshot: a)',
          'after trigger (snapshot: a)',
          'b (snapshot: b)',
        ]);
      });

      it('a listener that throws does not stop the other listeners or the actor', async () => {
        EmittingHost.init = true;
        const unhandled = captureUnhandled();
        const host = await mount(new EmittingHost());
        const received = vi.fn();
        host.addEventListener('renamed', () => {
          throw new Error('listener');
        });
        host.addEventListener('renamed', received);

        host.controller.trigger.TOGGLE();
        host.controller.trigger.RENAME({ label: 'a' });
        unhandled.dispose();

        expect(received).toHaveBeenCalledOnce();
        expect(unhandled.errors).toEqual([expect.objectContaining({ message: 'listener' })]);
        expect(host.controller.snapshot.status).toBe('active');
      });

      it('requires a host that is an `EventTarget`', () => {
        const host = {
          addController: vi.fn(),
          removeController: vi.fn(),
          requestUpdate: vi.fn(),
          updateComplete: Promise.resolve(true),
        };

        expect(
          () => new UseMachine(host, { machine: toggleMachine, dispatchEmitted: true }),
        ).toThrow(TypeError);
      });
    });
  });

  // The initial entry runs inside `start()`: a listener that removes the element from there
  // disconnects the host before `startService` returns
  it('stops the actor when the host is disconnected while it starts', async () => {
    vi.useFakeTimers();
    const readyMachine = setup({
      schemas: { emitted: { ready: types<{}>() } },
    }).createMachine({
      initial: 'waiting',
      states: {
        waiting: {
          entry: (_, enq) => enq.emit({ type: 'ready' }),
          after: { 100: { target: 'late' } },
        },
        late: {},
      },
    });
    class ReadyHost extends LitElement {
      controller = new UseMachine(this, { machine: readyMachine, dispatchEmitted: true });
      override render() {
        return html``;
      }
    }
    customElements.define('ready-host', ReadyHost);
    const host = new ReadyHost();
    host.addEventListener('ready', () => host.remove(), { once: true });

    document.body.append(host);
    await host.updateComplete;
    vi.advanceTimersByTime(200);

    expect(host.isConnected).toBe(false);
    expect(host.controller.snapshot.status).toBe('stopped');
    expect(host.controller.snapshot.value).toBe('waiting');
    expect(host.controller.subscription).toBeUndefined();

    document.body.append(host);
    expect(host.controller.snapshot.status).toBe('active');
    vi.advanceTimersByTime(100);
    expect(host.controller.snapshot.value).toBe('late');
    vi.useRealTimers();
  });

  describe('errors', () => {
    const createErrorHost = (onError?: (error: unknown) => void) => {
      const statuses: string[] = [];
      const host = document.createElement('div') as unknown as LitElement;
      const controllers: { hostConnected?: () => void; hostDisconnected?: () => void }[] = [];
      Object.assign(host, {
        addController: (c: (typeof controllers)[number]) => controllers.push(c),
        requestUpdate: vi.fn(),
      });
      const controller = new UseMachine(host, {
        machine: boomMachine,
        onSnapshot: (snapshot) => statuses.push(snapshot.status),
        onError,
      });
      controllers.forEach((c) => c.hostConnected?.());
      return { controller, statuses, host };
    };

    it('sends the error snapshot to `onSnapshot` and the error to `onError`', async () => {
      const unhandled = captureUnhandled();
      const onError = vi.fn();
      const { controller, statuses, host } = createErrorHost(onError);

      controller.send({ type: 'go' });
      await nextMacrotask();
      unhandled.dispose();

      expect(statuses).toEqual(['active', 'error']);
      expect(controller.can.go()).toBe(false);
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }));
      expect(host.requestUpdate).toHaveBeenCalledTimes(2);
      expect(unhandled.errors).toEqual([]);
    });

    it('lets XState report the error as unhandled without `onError`', async () => {
      const unhandled = captureUnhandled();
      const { controller, statuses } = createErrorHost();

      controller.send({ type: 'go' });
      await nextMacrotask();
      unhandled.dispose();

      expect(statuses).toEqual(['active', 'error']);
      expect(unhandled.errors).toEqual([expect.objectContaining({ message: 'boom' })]);
    });

    it('does not report the error when another subscriber handles it', async () => {
      const unhandled = captureUnhandled();
      const { controller } = createErrorHost();
      const external = vi.fn();
      controller.actor.subscribe({ error: external });

      controller.send({ type: 'go' });
      await nextMacrotask();
      unhandled.dispose();

      expect(external).toHaveBeenCalledOnce();
      expect(unhandled.errors).toEqual([]);
    });
  });
});

// Type-level checks: `npm run typecheck`
export const typeChecks = (host: TestHost) => {
  const { trigger, can, check } = host.controller;
  // @ts-expect-error `RENAME` requires a payload
  trigger.RENAME();
  // @ts-expect-error `label` must be a string
  trigger.RENAME({ label: 1 });
  // @ts-expect-error unknown event
  trigger.NOPE();
  // @ts-expect-error `RENAME` requires a payload
  can.RENAME();
  // @ts-expect-error unknown event
  can.NOPE();
  // @ts-expect-error `INC` has no payload
  can.INC({ label: 'x' });
  // @ts-expect-error `RENAME` requires a payload
  check.RENAME();
  // @ts-expect-error unknown event
  check.NOPE();
  const result = check.INC();
  if (result.status === 'rejected') {
    const [reason] = result.rejections[0].reasons;
    const max: number = reason.max;
    // @ts-expect-error unknown rejection type
    void (reason.type === 'nope');
    void max;
  }

  host.controller.on('renamed', (event) => event.label.toUpperCase());
  host.controller.on('xstate.rejection', ({ event, rejections }) => {
    const max: number = rejections[0].reasons[0].max;
    if (event.type === 'RENAME') {
      const label: string = event.label;
      void label;
    }
    void max;
  });
  new UseMachine(host, {
    machine: toggleMachine,
    options: {
      onRejection: (_event, rejections) => {
        const max: number = rejections[0].reasons[0].max;
        void max;
      },
    },
  });
  // @ts-expect-error unknown emitted event
  host.controller.on('nope', () => {});

  // @ts-expect-error renamed to `onSnapshot`
  new UseMachine(host, { machine: toggleMachine, callback: () => {} });

  // A machine that requires input: `options.input` is required, as in `createActor`
  const inputMachine = setup({ schemas: { input: types<{ id: string }>() } }).createMachine({});
  const withInput = new UseMachine(host, { machine: inputMachine, options: { input: { id: 'a' } } });
  // @ts-expect-error `input` is required
  new UseMachine(host, { machine: inputMachine });
  // @ts-expect-error `input` is required
  new UseMachine(host, { machine: inputMachine, options: {} });
  // @ts-expect-error `undefined` is not the input (xstate@6.0.0-beta.8)
  new UseMachine(host, { machine: inputMachine, options: { input: undefined } });
  // The actor is created again on reconnect: `input` stays required when `options` is replaced
  withInput.options = { input: { id: 'b' } };
  // @ts-expect-error `input` is required
  withInput.options = undefined;
  // @ts-expect-error `input` is required
  withInput.options = {};
  // @ts-expect-error `undefined` is not the input (xstate@6.0.0-beta.8)
  withInput.options = { input: undefined };

  // A machine whose input accepts `undefined`: `options` can be omitted, and `undefined` passed
  const optionalInputMachine = setup({
    schemas: { input: types<{ id: string } | undefined>() },
  }).createMachine({});
  const optional = new UseMachine(host, { machine: optionalInputMachine });
  new UseMachine(host, { machine: optionalInputMachine, options: { input: { id: 'a' } } });
  new UseMachine(host, { machine: optionalInputMachine, options: { input: undefined } });
  optional.options = undefined;
  optional.options = { input: undefined };

  // A machine that declares no input: `options` can be omitted
  const noInput = new UseMachine(host, { machine: toggleMachine });
  noInput.options = undefined;

  // Events named like the keys JavaScript reads on its own are not on the proxies: `send` them
  const reservedMachine = setup({
    schemas: { events: { toJSON: types<void>(), then: types<void>(), GO: types<void>() } },
  }).createMachine({});
  const reserved = new UseMachine(host, { machine: reservedMachine });
  reserved.trigger.GO();
  // @ts-expect-error not an event on the proxy
  reserved.trigger.toJSON();
  // @ts-expect-error not an event on the proxy
  reserved.can.then();
  reserved.send({ type: 'toJSON' });

  const map = {} as EmittedEventMap<typeof toggleMachine>;
  const label: string = map.renamed.detail.label;
  // @ts-expect-error the `type` is the DOM event name, not part of `detail`
  void map.renamed.detail.type;
  return label;
};
