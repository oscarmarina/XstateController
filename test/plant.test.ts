import { afterEach, describe, expect, it, vi } from 'vitest';
import { createActor } from 'xstate';
import '../src/define/feed-plant.js';
import { batchMachine, PHASE_MS } from '../src/plant/batchMachine.js';
import { plantMachine, type Sensors } from '../src/plant/plantMachine.js';
import { plant } from '../src/plant/plant.js';
import { nextReading, startSensorFeed } from '../src/plant/sensorFeed.js';

const NORMAL: Sensors = { conditionerTemp: 80, millLoad: 70 };
const HOT: Sensors = { conditionerTemp: 90, millLoad: 70 };

const reading = (sensors: Sensors) => ({ type: 'sensors.reading' as const, ...sensors });

const query = <T extends Element = HTMLButtonElement>(el: Element, selector: string): T => {
  const node = el.shadowRoot?.querySelector<T>(selector);
  if (!node) {
    throw new Error(`No "${selector}" in <${el.localName}>`);
  }
  return node;
};

const mount = async () => {
  const el = document.createElement('feed-plant');
  document.body.append(el);
  await el.updateComplete;
  const parts = {
    badge: query<HTMLElementTagNameMap['alarm-badge']>(el, 'alarm-badge'),
    sensors: query<HTMLElementTagNameMap['sensor-panel']>(el, 'sensor-panel'),
    alarms: query<HTMLElementTagNameMap['alarm-list']>(el, 'alarm-list'),
  };
  await Promise.all(Object.values(parts).map((part) => part.updateComplete));
  return { el, ...parts };
};

/** Waits for every element of the screen to finish updating. */
const settled = async (el: HTMLElementTagNameMap['feed-plant']) => {
  await el.updateComplete;
  const children = [...(el.shadowRoot?.querySelectorAll('*') ?? [])].filter(
    (node): node is HTMLElement & { updateComplete: Promise<boolean> } => 'updateComplete' in node,
  );
  await Promise.all(children.map((child) => child.updateComplete));
};

const cards = (el: Element) => [
  ...(el.shadowRoot?.querySelectorAll<HTMLElementTagNameMap['batch-card']>('batch-card') ?? []),
];

describe('batchMachine', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const startBatch = () => {
    vi.useFakeTimers();
    const batch = createActor(batchMachine, { input: { id: 1, formula: 'Layer mash' } }).start();
    batch.send({ type: 'start' });
    vi.advanceTimersByTime(PHASE_MS * 4);
    return batch;
  };

  it('waits for the operator, then runs the automatic phases up to the inspection', () => {
    vi.useFakeTimers();
    const batch = createActor(batchMachine, { input: { id: 1, formula: 'Layer mash' } }).start();
    expect(batch.getSnapshot().value).toBe('waiting');

    batch.send({ type: 'start' });
    const phases = [batch.getSnapshot().value];
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(PHASE_MS);
      phases.push(batch.getSnapshot().value);
    }

    expect(phases).toEqual(['dosing', 'mixing', 'pelleting', 'cooling', 'inspection']);
  });

  it('is bagged and done once released', () => {
    const batch = startBatch();

    batch.send({ type: 'release' });
    expect(batch.getSnapshot().value).toBe('bagging');
    vi.advanceTimersByTime(PHASE_MS);

    expect(batch.getSnapshot()).toMatchObject({ value: 'done', status: 'done' });
  });

  it('goes back to mixing when a held batch is reworked, or ends when it is discarded', () => {
    const batch = startBatch();

    batch.send({ type: 'hold' });
    expect(batch.getSnapshot().value).toBe('held');
    batch.send({ type: 'rework' });
    expect(batch.getSnapshot().value).toBe('mixing');

    vi.advanceTimersByTime(PHASE_MS * 3);
    batch.send({ type: 'hold' });
    batch.send({ type: 'discard' });
    expect(batch.getSnapshot()).toMatchObject({ value: 'discarded', status: 'done' });
  });
});

describe('plantMachine', () => {
  const createPlant = () => createActor(plantMachine).start();

  it('spawns a batch actor per batch', () => {
    const actor = createPlant();

    actor.send({ type: 'batch.create', formula: 'Dairy cattle' });
    actor.send({ type: 'batch.create', formula: 'Layer mash' });

    const { batches } = actor.getSnapshot().context;
    expect(batches.map((batch) => batch.getSnapshot().context)).toEqual([
      { id: 1, formula: 'Dairy cattle' },
      { id: 2, formula: 'Layer mash' },
    ]);
    expect(Object.keys(actor.getSnapshot().children)).toEqual(['batch-1', 'batch-2']);
  });

  it('keeps `batches` and `alarms` when a reading changes nothing but the sensors', () => {
    const actor = createPlant();
    actor.send({ type: 'batch.create', formula: 'Dairy cattle' });
    const before = actor.getSnapshot().context;

    actor.send(reading({ conditionerTemp: 83.4, millLoad: 71 }));

    const after = actor.getSnapshot().context;
    expect(after.sensors).toEqual({ conditionerTemp: 83.4, millLoad: 71 });
    expect(after.batches).toBe(before.batches);
    expect(after.alarms).toBe(before.alarms);
  });

  it('raises an alarm once while its condition is active', () => {
    const actor = createPlant();

    actor.send(reading(HOT));
    actor.send(reading({ conditionerTemp: 91, millLoad: 95 }));

    expect(actor.getSnapshot().context.alarms).toEqual([
      expect.objectContaining({ id: 1, code: 'conditioner.temp', acknowledged: false }),
      expect.objectContaining({ id: 2, code: 'mill.load', acknowledged: false }),
    ]);

    actor.send({ type: 'alarm.acknowledge', id: 2 });
    expect(actor.getSnapshot().context.alarms.map((alarm) => alarm.acknowledged)).toEqual([
      false,
      true,
    ]);
  });

  it('keeps an acknowledged alarm until its condition returns to normal', () => {
    const actor = createPlant();
    actor.send(reading(HOT));

    actor.send({ type: 'alarm.acknowledge', id: 1 });
    expect(actor.getSnapshot().context.alarms).toEqual([
      expect.objectContaining({ id: 1, acknowledged: true }),
    ]);

    actor.send(reading(NORMAL));
    expect(actor.getSnapshot().context.alarms).toEqual([]);
  });

  it('keeps an alarm that returns to normal until it is acknowledged', () => {
    const actor = createPlant();
    actor.send(reading(HOT));

    actor.send(reading(NORMAL));
    expect(actor.getSnapshot().context.alarms).toHaveLength(1);

    actor.send({ type: 'alarm.acknowledge', id: 1 });
    expect(actor.getSnapshot().context.alarms).toEqual([]);
  });

  it('silences an active alarm without changing the alarm or sensors', () => {
    const actor = createPlant();
    actor.send(reading(HOT));
    const before = actor.getSnapshot().context;

    actor.send({ type: 'alarm.silence', id: 1 });

    const after = actor.getSnapshot().context;
    expect(after.silencedAlarmIds).toEqual([1]);
    expect(after.alarms).toBe(before.alarms);
    expect(after.sensors).toBe(before.sensors);
  });

  it('does not duplicate a silenced alarm id or replace the id array', () => {
    const actor = createPlant();
    actor.send(reading(HOT));
    actor.send({ type: 'alarm.silence', id: 1 });
    const before = actor.getSnapshot().context;

    actor.send({ type: 'alarm.silence', id: 1 });

    expect(actor.getSnapshot().context).toEqual(before);
    expect(actor.getSnapshot().context.silencedAlarmIds).toBe(before.silencedAlarmIds);
  });

  it('does not change context when asked to silence an unknown alarm', () => {
    const actor = createPlant();
    const before = actor.getSnapshot().context;

    actor.send({ type: 'alarm.silence', id: 42 });

    expect(actor.getSnapshot().context).toEqual(before);
    expect(actor.getSnapshot().context.silencedAlarmIds).toBe(before.silencedAlarmIds);
  });

  it('removes a silenced alarm id and emits cleared when the alarm is acknowledged after normalizing', () => {
    const actor = createPlant();
    const events: string[] = [];
    actor.on('*', (event) => events.push(event.type));
    actor.send(reading(HOT));
    actor.send({ type: 'alarm.silence', id: 1 });
    actor.send(reading(NORMAL));
    actor.send({ type: 'alarm.acknowledge', id: 1 });

    expect(actor.getSnapshot().context.alarms).toEqual([]);
    expect(actor.getSnapshot().context.silencedAlarmIds).toEqual([]);
    expect(events).toEqual(['alarm.raised', 'alarm.cleared']);
  });

  it('does not acknowledge or clear an alarm when silencing it', () => {
    const actor = createPlant();
    const events: string[] = [];
    actor.on('*', (event) => events.push(event.type));
    actor.send(reading(HOT));

    actor.send({ type: 'alarm.silence', id: 1 });

    expect(actor.getSnapshot().context.alarms).toEqual([
      expect.objectContaining({ id: 1, acknowledged: false }),
    ]);
    expect(actor.getSnapshot().context.silencedAlarmIds).toEqual([1]);
    expect(events).toEqual(['alarm.raised']);
  });

  it('unsilences an alarm without changing its lifecycle', () => {
    const actor = createPlant();
    actor.send(reading(HOT));
    actor.send({ type: 'alarm.silence', id: 1 });
    const before = actor.getSnapshot().context;

    actor.send({ type: 'alarm.unsilence', id: 1 });

    expect(actor.getSnapshot().context.silencedAlarmIds).toEqual([]);
    expect(actor.getSnapshot().context.alarms).toBe(before.alarms);
    expect(actor.getSnapshot().context.alarms[0].acknowledged).toBe(false);
  });

  it('emits `alarm.raised` and `alarm.cleared` when alarms come and go', () => {
    const actor = createPlant();
    const events: string[] = [];
    actor.on('*', (event) => events.push(`${event.type} ${event.alarm.code}`));

    actor.send(reading(HOT));
    actor.send(reading({ conditionerTemp: 91, millLoad: 70 }));
    actor.send({ type: 'alarm.acknowledge', id: 1 });
    actor.send(reading({ conditionerTemp: 80, millLoad: 95 }));
    actor.send({ type: 'alarm.acknowledge', id: 2 });
    actor.send(reading(NORMAL));
    actor.send({ type: 'alarm.acknowledge', id: 2 });

    expect(events).toEqual([
      'alarm.raised conditioner.temp',
      // Acknowledged while still hot: it stays; back to normal, it goes away
      'alarm.raised mill.load',
      'alarm.cleared conditioner.temp',
      'alarm.cleared mill.load',
    ]);
  });

  it('stops and removes only the finished batches', () => {
    vi.useFakeTimers();
    const actor = createPlant();
    actor.send({ type: 'batch.create', formula: 'Dairy cattle' });
    actor.send({ type: 'batch.create', formula: 'Layer mash' });
    const [finished, running] = actor.getSnapshot().context.batches;
    finished.send({ type: 'start' });
    vi.advanceTimersByTime(PHASE_MS * 4);
    finished.send({ type: 'hold' });
    finished.send({ type: 'discard' });
    vi.useRealTimers();

    actor.send({ type: 'batch.clearFinished' });

    expect(actor.getSnapshot().context.batches).toEqual([running]);
    expect(Object.keys(actor.getSnapshot().children)).toEqual(['batch-2']);
  });
});

describe('sensorFeed', () => {
  it('drifts towards the normal values', () => {
    // `random` 0.5: no noise, only the pull towards 82 °C and 80 %
    expect(nextReading({ conditionerTemp: 92, millLoad: 60 }, () => 0.5)).toEqual({
      conditionerTemp: 91.5,
      millLoad: 61,
    });
  });

  it('sends a reading on every interval until it is stopped', () => {
    vi.useFakeTimers();
    const actor = createActor(plantMachine).start();
    const stop = startSensorFeed(actor, { interval: 500, random: () => 0.5 });

    vi.advanceTimersByTime(1000);
    const sensors = actor.getSnapshot().context.sensors;
    stop();
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();

    expect(sensors).toEqual(nextReading(nextReading(NORMAL, () => 0.5), () => 0.5));
    expect(actor.getSnapshot().context.sensors).toBe(sensors);
  });

  it('reads every half second with `Math.random` by default', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const actor = createActor(plantMachine).start();
    const stop = startSensorFeed(actor);

    vi.advanceTimersByTime(499);
    expect(actor.getSnapshot().context.sensors).toEqual(NORMAL);
    vi.advanceTimersByTime(1);
    stop();
    vi.useRealTimers();
    vi.restoreAllMocks();

    expect(actor.getSnapshot().context.sensors).toEqual(nextReading(NORMAL, () => 0.5));
  });
});

describe('feed-plant', () => {
  afterEach(() => {
    // The plant is global: leave it without alarms for the next test
    plant.send(reading(NORMAL));
    for (const alarm of plant.getSnapshot().context.alarms) {
      plant.send({ type: 'alarm.acknowledge', id: alarm.id });
    }
    document.body.replaceChildren();
  });

  it('re-renders only the sensor panel on a reading', async () => {
    plant.send({ type: 'batch.create', formula: 'Broiler starter' });
    const { el, badge, sensors, alarms } = await mount();
    await settled(el);
    const [card] = cards(el);
    const before = [el, badge, sensors, alarms, card].map((part) => part.renders);

    for (const temp of [81, 82, 83]) {
      plant.send(reading({ conditionerTemp: temp, millLoad: 70 }));
      await settled(el);
    }

    expect([el, badge, sensors, alarms, card].map((part) => part.renders)).toEqual([
      before[0],
      before[1],
      before[2] + 3,
      before[3],
      before[4],
    ]);
    expect(query(sensors, '[data-sensor="conditionerTemp"]').textContent).toBe('83.0');
  });

  it('re-renders the badge and the list when an alarm is raised and acknowledged', async () => {
    const { el, badge, sensors, alarms } = await mount();
    expect(query(badge, 'output').textContent).toBe('0');
    const renders = badge.renders;

    plant.send(reading(HOT));
    await settled(el);
    expect(query(badge, 'output').textContent).toBe('1');
    expect(query(alarms, 'li').textContent).toContain('Conditioner above 88 °C');

    // Still hot: the alarm is the same one, the badge does not render again
    plant.send(reading({ conditionerTemp: 91, millLoad: 70 }));
    await settled(el);
    expect(badge.renders).toBe(renders + 1);

    query(alarms, 'li button').click();
    await settled(el);
    expect(query(badge, 'output').textContent).toBe('0');
    expect(query(sensors, 'li.alarm').textContent).toContain('Conditioner temperature');
    expect(query(alarms, 'li em').textContent).toBe('Acknowledged; still active');

    plant.send(reading(NORMAL));
    await settled(el);
    expect(query(alarms, '.empty').textContent).toContain('No active alarms.');

    plant.send(reading({ conditionerTemp: 80, millLoad: 95 }));
    await settled(el);
    expect(query(sensors, 'li.alarm').textContent).toContain('Pellet mill load');
    expect(query(badge, 'output').textContent).toBe('1');
  });

  it('shows silence for an active alarm and hides acknowledge after it is silenced', async () => {
    const { el, alarms } = await mount();
    plant.send(reading(HOT));
    await settled(el);

    const activeAlarm = plant.getSnapshot().context.alarms.at(-1)!;
    const alarm = query(alarms, 'li');
    expect([...alarm.querySelectorAll('button')].map((button) => button.textContent?.trim())).toEqual([
      'Acknowledge',
      'Silence',
    ]);

    [...alarm.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Silence')!.click();
    await settled(el);

    expect(query(alarms, 'li em').textContent).toBe('Silenced · pending acknowledgement');
    expect([...alarm.querySelectorAll('button')].map((button) => button.textContent?.trim())).toEqual([
      'Unsilence',
    ]);
    expect(plant.getSnapshot().context.alarms).toEqual([
      expect.objectContaining({ id: activeAlarm.id, acknowledged: false }),
    ]);

    query(alarms, 'button').click();
    await settled(el);
    expect([...alarm.querySelectorAll('button')].map((button) => button.textContent?.trim())).toEqual([
      'Acknowledge',
      'Silence',
    ]);
  });

  it('logs the alarms raised and cleared while it is connected, from the emitted events', async () => {
    const { el, alarms } = await mount();
    const log = () =>
      [...(alarms.shadowRoot?.querySelectorAll('.log li') ?? [])].map((li) =>
        li.textContent?.replace(/^.* · /, ''),
      );
    expect(alarms.shadowRoot?.querySelector('.log')).toBeNull();

    plant.send(reading(HOT));
    await settled(el);
    query(alarms, 'li button').click();
    plant.send(reading(NORMAL));
    await settled(el);
    expect(log()).toEqual([
      'Cleared: Conditioner above 88 °C',
      'Raised: Conditioner above 88 °C',
    ]);

    // Moved out of the page: what happens meanwhile is not received
    alarms.remove();
    plant.send(reading(HOT));
    el.shadowRoot?.querySelector('.overview')?.append(alarms);
    plant.send({ type: 'alarm.acknowledge', id: plant.getSnapshot().context.alarms[0].id });
    plant.send(reading(NORMAL));
    await settled(el);
    expect(log()).toEqual([
      'Cleared: Conditioner above 88 °C',
      'Cleared: Conditioner above 88 °C',
      'Raised: Conditioner above 88 °C',
    ]);
  });

  it('keeps the latest five entries in the log', async () => {
    const { el, alarms } = await mount();
    for (let i = 0; i < 3; i++) {
      plant.send(reading(HOT));
      plant.send({ type: 'alarm.acknowledge', id: plant.getSnapshot().context.alarms[0].id });
      plant.send(reading(NORMAL));
    }
    await settled(el);

    expect(alarms.shadowRoot?.querySelectorAll('.log li')).toHaveLength(5);
  });

  it('creates a batch with the chosen formula and gives its card the batch actor', async () => {
    const { el } = await mount();
    const count = cards(el).length;

    query<HTMLSelectElement>(el, 'select').value = 'Layer mash';
    query(el, 'form button:not([type])').click();
    await settled(el);

    const card = cards(el).at(-1)!;
    expect(cards(el)).toHaveLength(count + 1);
    expect(card.actor).toBe(plant.getSnapshot().context.batches.at(-1));
    expect(query(card, '.formula').textContent).toContain('Layer mash');
  });

  it('a card shows only the actions its batch accepts, and re-renders alone', async () => {
    vi.useFakeTimers();
    plant.send({ type: 'batch.create', formula: 'Medicated piglet' });
    const { el } = await mount();
    await settled(el);
    const card = cards(el).at(-1)!;
    const actions = () =>
      [...(card.shadowRoot?.querySelectorAll('button') ?? [])].map((b) => b.dataset.action);
    expect(actions()).toEqual(['start']);
    const listRenders = el.renders;

    query(card, '[data-action="start"]').click();
    await settled(el);
    expect(query(card, '.phase').textContent).toBe('Dosing');
    expect(actions()).toEqual([]);

    vi.advanceTimersByTime(PHASE_MS * 4);
    await settled(el);
    expect(actions()).toEqual(['release', 'hold']);

    query(card, '[data-action="hold"]').click();
    await settled(el);
    query(card, '[data-action="discard"]').click();
    await settled(el);
    expect(query(card, '.phase').textContent).toBe('Discarded');
    expect(el.renders).toBe(listRenders);
    vi.useRealTimers();

    query(el, 'form button[type="button"]').click();
    await settled(el);
    expect(cards(el)).not.toContain(card);
  });

  it('a card without a batch renders nothing', async () => {
    const card = document.createElement('batch-card');
    document.body.append(card);
    await card.updateComplete;

    expect(card.shadowRoot?.children).toHaveLength(0);
  });
});
