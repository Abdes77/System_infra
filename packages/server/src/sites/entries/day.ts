// The day's limit of a workspace's forms (track TWS8, autobuild/SPEC.md Q45.808): `sites.entries_day`
// says how many entries a UTC day takes from people who were not asked anything. Above it nobody is
// refused: the door asks every sending for a sum, and one without is stored as suspect. The
// administrators hear of it once, by the job `sites.entries.tell`.
//
// Only what was stored is counted, in the table of the door, so a refused sending uses up nobody's
// day. That a day is over is remembered by each process for itself, so a few more than the number
// may pass: it is no exact one. Nothing here can change the answer of a sender: whatever fails is
// logged with its kind alone and counts as "not over".
import { siteLimitsOf } from '@erp/config';
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { type TtlCache, ttlCache } from '../../middleware/cache.ts';
import { countDoor, type DoorDeps } from '../door/index.ts';
import { kindOf } from '../door/table.ts';
import { SITES_TELL_JOB } from './store.ts';

/** How long a process works with the limits it read. */
export const DAY_LIMIT_TTL_MS = 20_000;
/** The most workspaces of which a process remembers something. */
const KEPT = 10_000;
const DAY_SECONDS = 86_400;

/** The day of a workspace that is over, and whether its administrators were told of it from here. */
interface Over {
  day: string;
  telling: 'open' | 'running' | 'done';
}
const over = new Map<string, Over>();
const newLimits = (): TtlCache<number> => ttlCache(DAY_LIMIT_TTL_MS, () => Date.now(), KEPT);
let limits = newLimits();
/** The limits being read now: whoever asks meanwhile waits for that reading. */
const reading = new Map<string, Promise<number>>();

/** Forgets everything, as in a process that has just started. For the tests. */
export function forgetDays(): void {
  over.clear();
  limits = newLimits();
  reading.clear();
}

const dayOf = (deps: DoorDeps): string =>
  new Date(deps.now?.() ?? Date.now()).toISOString().slice(0, 10);

function maxOf(tenantId: string): Promise<number> {
  const kept = limits.get(tenantId);
  if (kept !== undefined) return Promise.resolve(kept);
  const running = reading.get(tenantId);
  if (running !== undefined) return running;
  const made = platformApi()
    .tenant_runtime(tenantId)
    .then((runtime) => {
      const max = siteLimitsOf(runtime?.limits ?? {}).entriesDay;
      limits.set(tenantId, max);
      return max;
    })
    .finally(() => reading.delete(tenantId));
  reading.set(tenantId, made);
  return made;
}

/** What this process knows of the workspace's `day`; undefined: that it is not over. */
function overOn(tenantId: string, day: string): Over | undefined {
  const known = over.get(tenantId);
  if (known === undefined || known.day === day) return known;
  over.delete(tenantId);
  return undefined;
}

function remember(tenantId: string, day: string): Over {
  const known = overOn(tenantId, day);
  if (known !== undefined) return known;
  const made: Over = { day, telling: 'open' };
  over.set(tenantId, made);
  for (const oldest of over.keys()) {
    if (over.size <= KEPT) break;
    over.delete(oldest);
  }
  return made;
}

const failed = (tenantId: string, step: string, error: unknown): void =>
  console.error('sites.form.day', { tenantId, step, kind: kindOf(error) });

/** Whether the workspace's day is over, as far as this process knows. */
export async function dayIsOver(tenantId: string, deps: DoorDeps = {}): Promise<boolean> {
  const day = dayOf(deps);
  if (overOn(tenantId, day) !== undefined) return true;
  try {
    return (await maxOf(tenantId)) <= 0;
  } catch (error) {
    failed(tenantId, 'limits', error);
    return false;
  }
}

/** Counts one entry that was stored, and has the administrators told by the first one over. */
export async function countStored(tenantId: string, deps: DoorDeps = {}): Promise<void> {
  const day = dayOf(deps);
  let known = overOn(tenantId, day);
  if (known === undefined) {
    try {
      const max = await maxOf(tenantId);
      // No counter takes a limit of none: the first one is over it already.
      const within =
        max > 0 &&
        (await countDoor(`form-day:${tenantId}:${day}`, { window: DAY_SECONDS, max }, deps))
          .allowed;
      if (within) return;
    } catch (error) {
      failed(tenantId, 'count', error);
      return;
    }
    known = remember(tenantId, day);
  }
  if (known.telling !== 'open') return;
  known.telling = 'running';
  try {
    await queueTelling(tenantId, day);
    known.telling = 'done';
  } catch (error) {
    // The next one does it.
    known.telling = 'open';
    failed(tenantId, 'tell', error);
  }
}

/** The topic is written as text: the process of the websites does not load the jobs. */
async function queueTelling(tenantId: string, day: string): Promise<void> {
  await commitChange<void>(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'site.form.day_over',
    object: { kind: 'tenant', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({ day }),
    events: () => [{ topic: `job.${SITES_TELL_JOB}`, payload: { over: day } }],
  });
}
