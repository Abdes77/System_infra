// What the PostgreSQL driver of this process tells of its own connections, on the diagnostics channels
// it documents (`postgres`, README, "Tracing"): the errors the server answered, whoever caught them
// afterwards, and how long each transaction held its connection. Another process, or another file that
// ran before, is not in it.
import { subscribe, unsubscribe } from 'node:diagnostics_channel';

export interface DriverWatch {
  /** Each statement or transaction the server ended with the SQLSTATE asked for. */
  met: string[];
  /** The milliseconds of each transaction that is over, its waits for locks included. */
  held: number[];
  stop: () => void;
}

/** Watches every connection of the process for the SQLSTATE `code`, until `stop`. */
export function watchDriver(code: string): DriverWatch {
  const met: string[] = [];
  const held: number[] = [];
  const failed = (message: unknown): void => {
    const { error, query } = message as { error?: { code?: unknown }; query?: string };
    if (error?.code === code) met.push(query ?? 'a transaction');
  };
  const since = new Map<number, number>();
  const pool = (message: unknown): void => {
    const { event, connection, kind } = message as {
      event: string;
      connection: number;
      kind?: string;
    };
    if (kind !== 'transaction') return;
    if (event === 'lease') since.set(connection, performance.now());
    const from = since.get(connection);
    if (event === 'release' && from !== undefined) {
      held.push(performance.now() - from);
      since.delete(connection);
    }
  };
  const listeners = [
    ['tracing:postgres:query:error', failed],
    ['tracing:postgres:transaction:error', failed],
    ['postgres:pool', pool],
  ] as const;
  for (const [channel, listener] of listeners) subscribe(channel, listener);
  return {
    met,
    held,
    stop: () => {
      for (const [channel, listener] of listeners) unsubscribe(channel, listener);
    },
  };
}
