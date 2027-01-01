// Calls to the hosting that change who serves a customer's name (keeper's repairs 65). Each is noted in
// the platform database before it is made (`platform_api.hosting_call_begin`, migration 6006), and the
// note is taken back once the hosting answered. While it stands no other workspace gets the name, so a
// call made for one workspace does not meet a name that is another's by then. Without an answer to a
// removal the note stands until it runs out: what was asked may still be carried out. That time is a
// margin, no proof. (A name whose adding got no answer is taken off again, and that answer counts.)
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from './adapters/scrub.ts';

/** A call older than this is no longer under way; its requests to the hosting have long ended. */
export const IN_FLIGHT_MS = 5 * 60_000;
/** The hosting is asked within this time of the note, or the note is made again first. */
export const ASK_WITHIN_MS = 20_000;

/** Milliseconds since this call, by the clock that counts more: one of them may stand still or be set. */
export function stopwatch(): () => number {
  const [steady, wall] = [performance.now(), Date.now()];
  return () => Math.max(performance.now() - steady, Date.now() - wall);
}

/** The hosting was not asked at all: the note of the call could not be made in time. */
export class NotAskedError extends Error {
  constructor(reason: string) {
    super(`domains: ${reason}`);
    this.name = 'NotAskedError';
  }
}

export interface HostingCall {
  /** Runs `request` under the note; its error is the caller's. */
  ask<T>(request: () => Promise<T>): Promise<T>;
  /** The hosting answered, or was never asked: the name is free for others as far as this goes. */
  over(): Promise<void>;
}

/** Notes a call about the name for the tenant; null when the name is another workspace's by now. */
export async function hostingCall(
  tenantId: string,
  hostname: string,
  watch: () => () => number = stopwatch,
): Promise<HostingCall | null> {
  const api = platformApi();
  const id = newId();
  let since = watch();
  const note = () => api.hosting_call_begin(tenantId, hostname, id, IN_FLIGHT_MS / 1000);
  if (!(await note())) return null;
  return {
    async ask(request) {
      if (since() > ASK_WITHIN_MS) {
        since = watch();
        if (!(await note())) throw new NotAskedError('the name is not this workspace’s any more');
        if (since() > ASK_WITHIN_MS) throw new NotAskedError('too late to ask the hosting');
      }
      return request();
    },
    async over() {
      try {
        await api.hosting_call_end(tenantId, id);
      } catch (error) {
        // What the caller did is done; the note runs out by itself.
        console.error('domains: the note of a call to the hosting stays', scrubError(error));
      }
    },
  };
}
