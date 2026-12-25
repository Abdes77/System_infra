// KWS9 (./kws9.mjs), part (e): the load, with the door in the same process as on the host. Started
// by ./kws9-load.ts with an IPC channel: `node --import tsx tools/kpi/sites/kws9-flood.ts <json>`
// with `{ file, minutes, sites, rule, quiet }`; says `{ ready: true }`, waits for `{ start }`, the
// first sign-in in milliseconds since 1970, and sends 203 a second from the file
// (./kws9-tickets.ts) by the plan through the real `openDoor`: with its real table in the turns
// with load and, without a pause, in the unbroken ten minutes. A sending that is late is sent late;
// none is left out.
//
// In the turns without load the door gets sendings too, with a table that always says yes and is
// none: no statement reaches the database. On the host this process runs on another machine and
// shares only the database with the sign-in; here it takes time from the same processor, however
// the cores are divided, and that alone made the sign-in 3 % slower. So its own work is the same in
// both states, and what is left between them is what its statements do. In the idle turns, a
// few, nothing is sent: they show how much that own work is.
// `quiet`: so all the time, for a trial in which both states are the same.
import { readFileSync } from 'node:fs';
import {
  type DoorDeps,
  type DoorRule,
  DoorUnavailable,
  openDoor,
  type SiteRef,
} from '../../../packages/server/src/sites/door/index.ts';
import { env, sending } from '../../../packages/server/test/sites/door/support.ts';
import { loadPlan, senderAt, sendingsOf } from './kws9-load-plan.mjs';

/** What became of the load, unbroken and in turns; `passed`: let through, the ticket used up. */
export interface FloodResult {
  sent: number;
  passed: number;
  /** Let through, but not trusted: a sum that did not count, or a site over its limit. */
  suspect: number;
  /** The code of each answer that was not `ok`. */
  refused: Record<string, number>;
  /** The table gave no answer in time. */
  unavailable: number;
  latestMs: number;
  /** Sent in the turns without load. */
  spare: number;
  /** Of the turns, sent when the turn was over or its uncounted beginning past: they blur both. */
  strayed: number;
  /** The unbroken load alone. */
  long: {
    sent: number;
    addresses: number;
    sites: number;
    /** From the first sending to the answer of the last, and never less than the plan has. */
    seconds: number;
  };
  doorMs: number[];
  cpuSeconds: number;
}

/** More than this under way and the next one waits, late: the door turns away who queues behind 100. */
const AT_ONCE = 64;

const { file, minutes, sites, rule, quiet } = JSON.parse(process.argv[2] ?? '{}') as {
  file: string;
  minutes: number;
  sites: SiteRef[];
  rule: DoorRule;
  quiet: boolean;
};
const plan = loadPlan(minutes);
// One buffer outside the heap: 427,000 texts in it would keep the garbage collector busy.
const bodies = readFileSync(file);
/** Where each line begins, and where one more would. */
const begins = [0];
for (let end = bodies.indexOf(10); end >= 0; end = bodies.indexOf(10, end + 1))
  begins.push(end + 1);
const deps = { env, rules: [rule] };
/** The same door without its table. */
const without: DoorDeps = {
  ...deps,
  count: async () => ({ allowed: true, count: 1, retryAfter: null }),
  use: async () => true,
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function run(start: number): Promise<FloodResult> {
  if (begins.length - 1 !== plan.sendings) {
    throw new Error(`the file has ${begins.length - 1} sendings, not ${plan.sendings}`);
  }
  const all = sendingsOf(plan) as { due: number; load: boolean; long: boolean; line: number }[];
  const dues = quiet ? all.map((one) => ({ ...one, load: false })) : all;
  const seen = { addresses: new Set<string>(), sites: new Set<string>() };
  const result: FloodResult = {
    sent: 0,
    passed: 0,
    suspect: 0,
    refused: {},
    unavailable: 0,
    latestMs: 0,
    spare: 0,
    strayed: 0,
    long: { sent: 0, addresses: 0, sites: 0, seconds: 0 },
    doorMs: [],
    cpuSeconds: 0,
  };
  let failed: unknown;
  let under = 0;
  let free = (): void => {};
  let longEnd = 0;
  const send = async ({ line, load, long }: (typeof dues)[number]): Promise<void> => {
    const { address, site: at } = senderAt(plan, line);
    const site = sites[at] as SiteRef;
    const body = bodies.toString('latin1', begins[line], (begins[line + 1] as number) - 1);
    const began = performance.now();
    try {
      const request = sending(site, { body, ip: address });
      const answer = await openDoor(request, site, rule, load ? deps : without);
      if (!answer.ok) result.refused[answer.code] = (result.refused[answer.code] ?? 0) + 1;
      else if (load) {
        result.passed += 1;
        if (answer.suspect) result.suspect += 1;
      }
      if (answer.ok && long) {
        seen.addresses.add(address);
        seen.sites.add(site.siteId);
      }
    } catch (error) {
      if (!(error instanceof DoorUnavailable)) throw error;
      result.unavailable += 1;
    } finally {
      if (long) longEnd = Math.max(longEnd, Date.now());
      if (load) result.doorMs.push(performance.now() - began);
      under -= 1;
      free();
    }
  };
  const cpu = process.cpuUsage();
  for (const one of dues) {
    const due = start + one.due;
    for (let left = due - Date.now(); left > 0; left = due - Date.now()) await wait(left);
    while (under >= AT_ONCE) {
      await new Promise<void>((go) => {
        free = go;
      });
    }
    if (failed) throw failed;
    const lateMs = Date.now() - due;
    result.latestMs = Math.max(result.latestMs, lateMs);
    if (one.long) result.long.sent += 1;
    else if (lateMs > plan.settle * 1000) result.strayed += 1;
    if (one.load) result.sent += 1;
    else result.spare += 1;
    under += 1;
    send(one).catch((error) => {
      failed ??= error;
    });
  }
  while (under > 0) await wait(5);
  if (failed) throw failed;
  const used = process.cpuUsage(cpu);
  return {
    ...result,
    long: {
      sent: result.long.sent,
      addresses: seen.addresses.size,
      sites: seen.sites.size,
      seconds: Math.max(plan.long.to - plan.long.from, (longEnd - start) / 1000 - plan.long.from),
    },
    cpuSeconds: (used.user + used.system) / 1e6,
  };
}

process.once('message', (message) => {
  const { start } = message as { start: number };
  run(start).then(
    (result) => process.send?.({ result }, () => process.exit(0)),
    (error) => {
      console.error(`kws9-flood: ${error instanceof Error ? error.stack : error}`);
      process.exit(1);
    },
  );
});
process.once('disconnect', () => process.exit(1));
process.send?.({ ready: true });
