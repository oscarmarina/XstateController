import { setup, types, type ActorRefFrom } from 'xstate';
import { batchMachine } from './batchMachine.js';

export type BatchActor = ActorRefFrom<typeof batchMachine>;

export type Sensors = {
  /** Steam conditioner temperature, in °C. */
  conditionerTemp: number;
  /** Pellet mill motor load, in %. */
  millLoad: number;
};

export type AlarmCode = 'conditioner.temp' | 'mill.load';

export type Alarm = {
  id: number;
  code: AlarmCode;
  message: string;
  acknowledged: boolean;
};

/** Over these values the plant raises an alarm. */
export const LIMITS = { conditionerTemp: 88, millLoad: 90 } as const;

const ALARMS: Record<AlarmCode, { message: string; active: (sensors: Sensors) => boolean }> = {
  'conditioner.temp': {
    message: `Conditioner above ${LIMITS.conditionerTemp} °C`,
    active: (sensors) => sensors.conditionerTemp > LIMITS.conditionerTemp,
  },
  'mill.load': {
    message: `Pellet mill load above ${LIMITS.millLoad} %`,
    active: (sensors) => sensors.millLoad > LIMITS.millLoad,
  },
};

const FINISHED = ['done', 'discarded'];

/** The alarms in `next` that are not in `previous`, and the ones that went away. */
const alarmChanges = (previous: Alarm[], next: Alarm[]) => ({
  raised: next.filter((alarm) => !previous.some((p) => p.id === alarm.id)),
  cleared: previous.filter((alarm) => !next.some((n) => n.id === alarm.id)),
});

/**
 * An alarm stays while its condition is active, and also after it returns to normal until the
 * operator acknowledges it.
 */
const updateAlarms = (alarms: Alarm[], sensors: Sensors, nextId: number) => {
  let next = alarms.filter((alarm) => !alarm.acknowledged || ALARMS[alarm.code].active(sensors));
  let id = nextId;
  for (const code of Object.keys(ALARMS) as AlarmCode[]) {
    if (ALARMS[code].active(sensors) && !next.some((alarm) => alarm.code === code)) {
      next = [...next, { id: id++, code, message: ALARMS[code].message, acknowledged: false }];
    }
  }
  // The same array when nothing changed: observers that select `alarms` do not re-render
  const changed = next.length !== alarms.length || next.some((alarm, i) => alarm !== alarms[i]);
  return { alarms: changed ? next : alarms, nextAlarmId: id };
};

/**
 * The plant: one actor for the whole application. It spawns a batch actor per production
 * batch, keeps the alarms and receives the sensor readings, several times per second.
 */
export const plantMachine = setup({
  schemas: {
    context: types<{
      batches: BatchActor[];
      alarms: Alarm[];
      silencedAlarmIds: number[];
      sensors: Sensors;
      nextBatchId: number;
      nextAlarmId: number;
    }>(),
    events: {
      'batch.create': types<{ formula: string }>(),
      'batch.clearFinished': types<void>(),
      'sensors.reading': types<Sensors>(),
      'alarm.acknowledge': types<{ id: number }>(),
      'alarm.silence': types<{ id: number }>(),
      'alarm.unsilence': types<{ id: number }>(),
    },
    // Things that happen once: the current alarms are in `context`, their history is not
    emitted: {
      'alarm.raised': types<{ alarm: Alarm }>(),
      'alarm.cleared': types<{ alarm: Alarm }>(),
    },
  },
}).createMachine({
  context: {
    batches: [],
    alarms: [],
    silencedAlarmIds: [],
    sensors: { conditionerTemp: 80, millLoad: 70 },
    nextBatchId: 1,
    nextAlarmId: 1,
  },
  on: {
    'batch.create': ({ context, event }, enq) => {
      const batch = enq.spawn(batchMachine, {
        id: `batch-${context.nextBatchId}`,
        input: { id: context.nextBatchId, formula: event.formula },
      });
      return {
        context: { batches: [...context.batches, batch], nextBatchId: context.nextBatchId + 1 },
      };
    },
    'batch.clearFinished': ({ context }, enq) => {
      const finished = context.batches.filter((batch) =>
        FINISHED.includes(batch.getSnapshot().value as string),
      );
      for (const batch of finished) {
        enq.stop(batch);
      }
      return {
        context: { batches: context.batches.filter((batch) => !finished.includes(batch)) },
      };
    },
    // A new `sensors` object on each reading, but `alarms` and `batches` keep their identity
    'sensors.reading': ({ context, event }, enq) => {
      const sensors = { conditionerTemp: event.conditionerTemp, millLoad: event.millLoad };
      const updated = updateAlarms(context.alarms, sensors, context.nextAlarmId);
      const { raised, cleared } = alarmChanges(context.alarms, updated.alarms);
      for (const alarm of raised) {
        enq.emit({ type: 'alarm.raised', alarm });
      }
      for (const alarm of cleared) {
        enq.emit({ type: 'alarm.cleared', alarm });
      }
      const clearedIds = new Set(cleared.map((alarm) => alarm.id));
      const silencedAlarmIds = clearedIds.size
        ? context.silencedAlarmIds.filter((id) => !clearedIds.has(id))
        : context.silencedAlarmIds;
      return { context: { sensors, ...updated, silencedAlarmIds } };
    },
    'alarm.acknowledge': ({ context, event }, enq) => {
      const alarms = context.alarms
        .map((alarm) => (alarm.id === event.id ? { ...alarm, acknowledged: true } : alarm))
        // Back to normal and acknowledged: it goes away
        .filter((alarm) => !alarm.acknowledged || ALARMS[alarm.code].active(context.sensors));
      const cleared = alarmChanges(context.alarms, alarms).cleared;
      for (const alarm of cleared) {
        enq.emit({ type: 'alarm.cleared', alarm });
      }
      const clearedIds = new Set(cleared.map((alarm) => alarm.id));
      const silencedAlarmIds = clearedIds.size
        ? context.silencedAlarmIds.filter((id) => !clearedIds.has(id))
        : context.silencedAlarmIds;
      return { context: { alarms, silencedAlarmIds } };
    },
    'alarm.silence': ({ context, event }) => {
      if (
        !context.alarms.some((alarm) => alarm.id === event.id) ||
        context.silencedAlarmIds.includes(event.id)
      ) {
        return { context };
      }
      return { context: { silencedAlarmIds: [...context.silencedAlarmIds, event.id] } };
    },
    'alarm.unsilence': ({ context, event }) => {
      if (
        !context.alarms.some((alarm) => alarm.id === event.id) ||
        !context.silencedAlarmIds.includes(event.id)
      ) {
        return { context };
      }
      return {
        context: { silencedAlarmIds: context.silencedAlarmIds.filter((id) => id !== event.id) },
      };
    },
  },
});

export type PlantActor = ActorRefFrom<typeof plantMachine>;
