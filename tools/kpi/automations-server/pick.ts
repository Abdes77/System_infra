// KSI 5, part pick: how long a run waits for its version. One process of the client role, like a
// worker, with the pools of the product (four connections to the platform, so of eight runs at once
// four wait for one). The time ends where `withVersion` calls the run.
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import {
  putTotals,
  registerAutomation,
  resetAutomationMemoryForTests,
  withVersion,
} from '../../../packages/server/src/automations/index.ts';
import { PICK_KEYS, parallel, pickDefinitions, serve, textOf } from './child.ts';
import type { Based } from './seed.ts';

interface Request {
  tenants: string[];
  putTenants: string[];
  based: Based[];
  versions: number;
  picks: number;
  warmUp: number;
  atOnce: number;
  cold: number;
  puts: number;
  putUnits: number;
}
interface Pick {
  tenantId: string;
  key: string;
}
const one = <T>(of: readonly T[]): T => of[Math.floor(Math.random() * of.length)] as T;

async function measure(r: Request) {
  for (const def of pickDefinitions()) registerAutomation(def, { results: async () => [] });
  const based = new Set(r.based.map((b) => `${b.tenantId} ${b.key}`));
  const isBased = ({ tenantId, key }: Pick) =>
    based.has(`${tenantId} `) || based.has(`${tenantId} ${key}`);
  let wrong = 0;
  let texts = 0;
  const pick = async (p: Pick, times: number[]): Promise<void> => {
    const { signal } = new AbortController();
    const start = performance.now();
    await withVersion({ ...p, unit: 'unit', signal }, async (v) => {
      times.push(performance.now() - start);
      const number = isBased(p) ? 0 : r.versions;
      if (number === 0) texts += 1;
      const { prompt } = v.content;
      if (v.number !== number || !String(prompt).startsWith(textOf(number))) wrong += 1;
    });
  };
  const some = (count: number): Pick[] =>
    Array.from({ length: count }, () => ({ tenantId: one(r.tenants), key: one(PICK_KEYS) }));

  await parallel(some(r.warmUp), r.atOnce, (p) => pick(p, []));
  texts = 0;
  const picks: number[] = [];
  await parallel(some(r.picks), r.atOnce, (p) => pick(p, picks));
  const basedPicks = texts;

  // Cold: the process has forgotten everything, and the runs that begin together are of different
  // automations, so none finds a content another one has fetched. Tenants without a switch.
  const cold: number[] = [];
  const free = r.tenants.filter((id) => !r.based.some((b) => b.tenantId === id));
  for (let done = 0; done < r.cold; done += r.atOnce) {
    resetAutomationMemoryForTests();
    const from = Math.floor(Math.random() * PICK_KEYS.length);
    await Promise.all(
      Array.from({ length: r.atOnce }, (_, i) => {
        const key = PICK_KEYS[(from + i) % PICK_KEYS.length] as string;
        return pick({ tenantId: one(free), key }, cold);
      }),
    );
  }

  const day = new Date().toISOString().slice(0, 10);
  const puts: number[] = [];
  const key = PICK_KEYS[0] as string;
  // Those at work at once are of different tenants.
  const order = Array.from({ length: r.puts }, (_, i) => r.putTenants[i % r.putTenants.length]);
  await parallel(order as string[], r.atOnce, async (tenantId) => {
    const start = performance.now();
    await putTotals(getTenantDb(tenantId), key, day);
    puts.push(performance.now() - start);
  });
  // `putTotals` never throws: the rows say whether it did its work.
  const [there] = await withConn('migrator', 'platform', (c) =>
    c.query<{ n: number }>(
      `select count(*)::int as n from platform.automation_totals
        where key = $1 and day = $2::text::date and units = $3::int`,
      [key, day, r.putUnits],
    ),
  );
  return { picks, cold, puts, wrong, based: basedPicks, putRight: there?.n ?? 0 };
}

serve(measure);
