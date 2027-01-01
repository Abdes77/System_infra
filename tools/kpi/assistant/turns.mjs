// What KAS6, KAS8 and KAS10 share: a database of their own with one workspace, the bundle of
// `turns-child.ts`, and the end of it all, also when the run is stopped.
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../lib.mjs';
import {
  bundleChild,
  Child,
  databaseEnv,
  dropDatabase,
  makeDatabase,
  stopAll,
} from './database.mjs';

export const TURNS_CHILD = 'tools/kpi/assistant/turns-child.ts';

/** More than any run asks: the limits of a day and a minute are not what is measured. */
const LIMITS = {
  'assistant.user_day': 100_000,
  'assistant.tenant_day': 100_000,
  'rate.user': 100_000,
  'rate.tenant': 100_000,
};

/** The smallest of the numbers that at least `share` of them do not pass. */
export function quantile(numbers, share) {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? null;
}
export const p95 = (numbers) => quantile(numbers, 0.95);
/** To two places, upwards: a time over its limit never reads as the limit. */
export const up = (ms) => Math.ceil(ms * 100) / 100;

/** A process that works on the database `name`. */
export const childOn = (name, { bundle, world }) =>
  new Child(bundle, databaseEnv(name), { do: 'use', world });

/**
 * `name`, made by `make` and with one workspace in it; `faults` as `bundleChild` takes them. What `also`
 * makes in the workspace, with the process that made it, is given beside it.
 */
export async function makeTurnsBase(
  name,
  folder,
  { deals = [], faults, make = makeDatabase, also = async () => ({}) } = {},
) {
  await make(name);
  const bundle = join(folder, `${name}.mjs`);
  await bundleChild(TURNS_CHILD, bundle, faults);
  const child = new Child(bundle, databaseEnv(name));
  try {
    const made = await child.ask({ do: 'seed', deals, limits: LIMITS });
    await child.ask({ do: 'use', world: made.world });
    return { name, bundle, ...made, ...(await also(child)) };
  } finally {
    await child.stop();
  }
}

/**
 * Takes one reading in a folder of its own; `work` gets it, a log line and the seconds so far. Whatever
 * happens, the processes and the databases of the run are gone afterwards.
 */
export async function inOwnRun(id, databases, work) {
  const started = Date.now();
  const seconds = () => Math.round((Date.now() - started) / 1000);
  const log = (line) => console.log(`${id}: ${line} (${seconds()} s)`);
  const folder = join(repoRoot, '.tmp', 'kpi-assistant', id.toLowerCase());
  mkdirSync(folder, { recursive: true });
  const end = () => {
    void stopAll().finally(() => process.exit(1));
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, end);
  try {
    return await work({ folder, log, seconds });
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, end);
    await stopAll();
    for (const name of databases) dropDatabase(name);
    rmSync(folder, { recursive: true, force: true });
  }
}
