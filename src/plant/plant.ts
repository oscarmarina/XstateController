import { createActor } from 'xstate';
import { plantMachine } from './plantMachine.js';

/**
 * The plant actor, shared by the whole application. It lives as long as the page: no element
 * owns it, so no element starts or stops it. They observe it with `UseSelector`.
 */
export const plant = createActor(plantMachine).start();
