// The loop of looks of the staff worker (T12HS04b): it hangs on no other loop, so an operator who
// turns the ticks off (FLEET_TICKS, LIFECYCLE_TICKS) still has the evidence of this host.
import { startFleetTicks, type TickLoop } from '../fleet/tick.ts';
import { lookAtDatabases, setLookHost, workerHostName } from './look.ts';

/** The pause between two passes; each looks only at what had no look in the last minute. */
export const LOOKS_EVERY_MS = 20_000;

/** Looks at every tenant database at once and then again and again; `stop()` waits for a running pass. */
export function startDatabaseLooks(options: { host?: string; everyMs?: number } = {}): TickLoop {
  setLookHost(options.host ?? workerHostName());
  const first = lookAtDatabases();
  const loop = startFleetTicks({
    tick: () => lookAtDatabases(),
    everyMs: options.everyMs ?? LOOKS_EVERY_MS,
  });
  return {
    async stop() {
      await Promise.all([first, loop.stop()]);
    },
  };
}
