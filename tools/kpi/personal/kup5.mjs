// KUP5: what a user's arrangement costs when the app is drawn (docs/design/part-47.md section 12):
// `applyPersonalNav` and `applyPersonalPage` over the largest page a workspace may have and a menu
// of 200 items, laid by layout-child.ts in a process of its own, without a database.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { p95 } from '../jobs.mjs';
import { repoRoot } from '../lib.mjs';
import { tenth } from './shared.mjs';

export const id = 'KUP5';
export const target =
  'a page of 2,000 blocks and a menu of 200 items, an order in every container: laid together in ≤ 10 ms at p95';

const MAX_MS = 10;
const ROUNDS = 300;
/** Of the page and of the menu as the role has them, and the fewest of each left in a result. */
const BASE = { blocks: 2_000, items: 200 };
const LEAST = { blocks: 1_900, items: 190 };

/** The reading of what layout-child.ts printed; throws when that was not the whole work. */
export function kup5Reading({ ms, base, least, lists, asExpected, bytes, mayStore }) {
  if (ms.length < ROUNDS) throw new Error(`${ms.length} rounds, fewer than ${ROUNDS}`);
  if (base.blocks < BASE.blocks || base.items < BASE.items) {
    throw new Error(`a page of ${base.blocks} blocks and a menu of ${base.items} items`);
  }
  // A hidden holder spares the function all below it.
  if (least.blocks < LEAST.blocks) {
    throw new Error(`${least.blocks} blocks in the result, fewer than ${LEAST.blocks}`);
  }
  if (least.items < LEAST.items) {
    throw new Error(`${least.items} items of the menu in the result, fewer than ${LEAST.items}`);
  }
  if (lists.all === 0 || lists.changed < lists.all) {
    throw new Error(`the layer changed ${lists.changed} of ${lists.all} containers`);
  }
  if (!asExpected) throw new Error('the result is not the page and the menu the layer asks for');
  const value = Math.round(p95(ms) * 100) / 100;
  const detail =
    `p95 ${value} ms, slowest ${tenth(Math.max(...ms))} ms over ${ms.length} rounds: a page of ` +
    `${base.blocks} blocks, ${least.blocks} of them in the result, and a menu of ${base.items} ` +
    `items, ${least.items} in the result, all ${lists.all} containers ordered anew by a layer of ` +
    `${bytes} bytes (a user may store ${mayStore})`;
  return { value, pass: p95(ms) <= MAX_MS, detail };
}

export async function measure() {
  const child = join('tools', 'kpi', 'personal', 'layout-child.ts');
  // 100 rounds to warm, then half as many again as must be. It is ended when it hangs.
  const args = ['--import', 'tsx', child, '100', String(ROUNDS * 1.5)];
  const run = spawnSync(process.execPath, args, {
    ...{ cwd: repoRoot, encoding: 'utf8', timeout: 120_000, killSignal: 'SIGKILL' },
    ...{ stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024 },
  });
  if (run.status !== 0) {
    throw new Error(`layout-child.ts ended with ${run.error?.message ?? run.signal ?? run.status}`);
  }
  return kup5Reading(JSON.parse(run.stdout));
}
