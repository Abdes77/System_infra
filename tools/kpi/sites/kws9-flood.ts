// KWS9 (./kws9.mjs), part (e): the load, with the door in the same process as on the host. Started
// by ./kws9-load.ts with an IPC channel: `node --import tsx tools/kpi/sites/kws9-flood.ts <json>`
// with `{ file, minutes, sites, rule }`; says `{ ready: true }`, waits for `{ start }` (milliseconds
// since 1970) and sends every line of the file (./kws9-tickets.ts) at an even rate through the real
// `openDoor` and its real table. A sending that is late is sent late; none is left out.
import { readFileSync } from 'node:fs';
import {
  type DoorRule,
  DoorUnavailable,
  openDoor,
  type SiteRef,
} from '../../../packages/server/src/sites/door/index.ts';
import { env, sending } from '../../../packages/server/test/sites/door/support.ts';
import { loadPlan, senderAt } from './kws9-load-plan.mjs';

/** What became of the load; `passed` were let through, each with its ticket used up. */
export interface FloodResult {
  sent: number;
  passed: number;
  /** Let through, but not trusted: a sum that did not count, or a site over its limit. */
  suspect: number;
  /** The code of each answer that was not `ok`. */
  refused: Record<string, number>;
  /** The table gave no answer in time. */
  unavailable: number;
  addresses: number;
  sites: number;
  /** From the first sending to the answer of the last, and never less than the plan has. */
  seconds: number;
  latestMs: number;
  doorMs: number[];
  cpuSeconds: number;
}

/** More than this under way and the next one waits, late: the door turns away who queues behind 100. */
const AT_ONCE = 64;

const { file, minutes, sites, rule } = JSON.parse(process.argv[2] ?? '{}') as {
  file: string;
  minutes: number;
  sites: SiteRef[];
  rule: DoorRule;
};
const plan = loadPlan(minutes);
// One buffer outside the heap: 122,000 texts in it would keep the garbage collector busy.
const bodies = readFileSync(file);
const deps = { env, rules: [rule] };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function run(start: number): Promise<FloodResult> {
  const step = (plan.loadSeconds * 1000) / plan.sendings;
  const seen = { addresses: new Set<string>(), sites: new Set<string>() };
  const result: FloodResult = {
    sent: 0,
    passed: 0,
    suspect: 0,
    refused: {},
    unavailable: 0,
    addresses: 0,
    sites: 0,
    seconds: 0,
    latestMs: 0,
    doorMs: [],
    cpuSeconds: 0,
  };
  let failed: unknown;
  let under = 0;
  let free = (): void => {};
  const send = async (i: number, body: string): Promise<void> => {
    const { address, site: at } = senderAt(plan, i);
    const site = sites[at] as SiteRef;
    const began = performance.now();
    try {
      const answer = await openDoor(sending(site, { body, ip: address }), site, rule, deps);
      if (answer.ok) {
        result.passed += 1;
        if (answer.suspect) result.suspect += 1;
        seen.addresses.add(address);
        seen.sites.add(site.siteId);
      } else result.refused[answer.code] = (result.refused[answer.code] ?? 0) + 1;
    } catch (error) {
      if (!(error instanceof DoorUnavailable)) throw error;
      result.unavailable += 1;
    } finally {
      result.doorMs.push(performance.now() - began);
      under -= 1;
      free();
    }
  };
  const cpu = process.cpuUsage();
  let from = 0;
  for (let i = 0; i < plan.sendings; i += 1) {
    const due = start + i * step;
    for (let left = due - Date.now(); left > 0; left = due - Date.now()) await wait(left);
    while (under >= AT_ONCE) {
      await new Promise<void>((go) => {
        free = go;
      });
    }
    if (failed) throw failed;
    result.latestMs = Math.max(result.latestMs, Date.now() - due);
    const end = bodies.indexOf(10, from);
    if (end < 0) throw new Error(`the file has ${i} sendings, not ${plan.sendings}`);
    under += 1;
    result.sent += 1;
    send(i, bodies.toString('latin1', from, end)).catch((error) => {
      failed ??= error;
    });
    from = end + 1;
  }
  while (under > 0) await wait(5);
  if (failed) throw failed;
  const used = process.cpuUsage(cpu);
  return {
    ...result,
    addresses: seen.addresses.size,
    sites: seen.sites.size,
    seconds: Math.max(plan.loadSeconds, (Date.now() - start) / 1000),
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
