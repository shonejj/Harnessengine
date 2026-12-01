/**
 * In-process pub/sub for live run events. Swap for Postgres LISTEN/NOTIFY or
 * Redis when running more than one app instance.
 */
import { EventEmitter } from 'node:events';

export interface BusMessage {
  id: number;
  runId: string;
  seq: number;
  type: string;
  payload: unknown;
  createdAt: string;
}

const g = globalThis as unknown as { __heBus?: EventEmitter };
export const bus = g.__heBus ?? (g.__heBus = new EventEmitter().setMaxListeners(1000));

export const publish = (projectId: string, msg: BusMessage) => bus.emit(projectId, msg);

export function subscribe(projectId: string, fn: (msg: BusMessage) => void) {
  bus.on(projectId, fn);
  return () => bus.off(projectId, fn);
}
