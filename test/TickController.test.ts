import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TickController } from '../src/TickController.js';

const createHost = () => {
  const controllers: TickController[] = [];
  return {
    addController: (c: TickController) => controllers.push(c),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    connect: () => controllers.forEach((c) => c.hostConnected()),
    updated: () => controllers.forEach((c) => c.hostUpdated()),
    disconnect: () => controllers.forEach((c) => c.hostDisconnected()),
  };
};

describe('TickController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('requests updates while the condition is true', () => {
    let on = true;
    const host = createHost();
    const tick = new TickController(host, { interval: 100, while: () => on });

    host.connect();
    host.updated();
    host.updated(); // does not start a second interval
    vi.advanceTimersByTime(300);
    expect(tick.running).toBe(true);
    expect(host.requestUpdate).toHaveBeenCalledTimes(3);

    on = false;
    host.updated();
    vi.advanceTimersByTime(300);
    expect(tick.running).toBe(false);
    expect(host.requestUpdate).toHaveBeenCalledTimes(3);
  });

  it('does not start while the condition is false', () => {
    const host = createHost();
    const tick = new TickController(host, { interval: 100, while: () => false });

    host.connect();
    host.updated();
    vi.advanceTimersByTime(300);

    expect(tick.running).toBe(false);
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });

  it('stops when the host is disconnected', () => {
    const host = createHost();
    const tick = new TickController(host, { interval: 100, while: () => true });

    host.connect();
    host.updated();
    host.disconnect();
    vi.advanceTimersByTime(300);

    expect(tick.running).toBe(false);
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });

  // Lit runs an update requested during `disconnectedCallback`, after the disconnection
  it('does not start on an update that runs while the host is disconnected', () => {
    const host = createHost();
    const tick = new TickController(host, { interval: 100, while: () => true });

    host.updated(); // before the first connection
    host.connect();
    host.disconnect();
    host.updated();
    vi.advanceTimersByTime(300);

    expect(tick.running).toBe(false);
    expect(host.requestUpdate).not.toHaveBeenCalled();

    host.connect();
    host.updated();
    expect(tick.running).toBe(true);
  });
});
