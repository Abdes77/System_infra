// `isolation.run` as a staff task (T12HS09a): a host takes it when it reaches one of the databases; the
// answer names every one and says which it did not reach, and the stored row, which alerts read, holds
// those that were looked at. The probe is the real one.
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { setIsolationCheckForTests } from '../../src/fleet/isolation.ts';
import { procedures } from '../../src/procedures/index.ts';
import { lines, makeTasks, type Tasks, WORLD_MS } from '../staff-tasks/tasks.ts';

const CASE_MS = 60_000;
let t: Tasks;
let owner = '';
let run: () => ReturnType<ReturnType<Tasks['app']>>;

beforeAll(async () => {
  t = await makeTasks('B');
  owner = await t.staff();
  const call = t.app({ router: procedures });
  run = () => call(owner, 'isolation.run', undefined as never);
}, WORLD_MS);
beforeEach(async () => {
  lines();
  await t.clear();
  setIsolationCheckForTests(null);
});
afterAll(async () => {
  setIsolationCheckForTests(null);
  await t?.drop();
}, WORLD_MS);

interface Check {
  id: string;
  ok: boolean;
  databases: { id: string; relations: number; error?: string }[];
}
const stored = async (id: string): Promise<Check[]> =>
  (await t.sql(
    'select id::text as id, ok, databases from platform.isolation_checks where id = $1::uuid',
    [id],
  )) as never;
const said = (databases: Check['databases']) => databases.map(({ id, error }) => [id, error]);

it(
  'a host that reaches every database checks them all, and the request says so in its audit row',
  async () => {
    t.be(true);
    const res = await run();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const check = res.data as unknown as Check;
    expect(said(check.databases)).toEqual([
      ['b', undefined],
      ['main', undefined],
    ]);
    expect(check.databases.every((d) => d.relations > 0)).toBe(true);
    expect(await stored(check.id)).toMatchObject([{ ok: check.ok, databases: check.databases }]);
    expect(await t.audits(`isolation_check:${check.id}`)).toMatchObject([
      { action: 'isolation.run', staff: owner },
    ]);
    const [task = ''] = await t.taskIds();
    expect(await t.audits(`task:${task}`)).toMatchObject([
      { detail: { kind: 'isolation.run', tenantId: null } },
      { detail: { state: 'done' } },
    ]);
  },
  CASE_MS,
);

it(
  'one it does not reach is named as that, the answer is not ok, and neither row nor alert has it',
  async () => {
    t.be(false);
    const res = await run();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const check = res.data as unknown as Check;
    expect(check.ok).toBe(false);
    expect(said(check.databases)).toEqual([
      ['b', 'unreached'],
      ['main', undefined],
    ]);
    const [row] = await stored(check.id);
    expect(row?.databases.map((d) => d.id)).toEqual(['main']);
    expect(await t.sql(`select key from platform.alerts where key = 'isolation_defect:b'`)).toEqual(
      [],
    );
  },
  CASE_MS,
);

it(
  'no host reaches any of them: refused, and nothing is looked at',
  async () => {
    setIsolationCheckForTests({ databaseIds: ['b'] });
    t.be(false);
    const before = await t.sql('select id from platform.isolation_checks');
    expect(await run()).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'background_off' } },
    });
    expect(await t.taskIds()).toEqual([]);
    expect(await t.sql('select id from platform.isolation_checks')).toEqual(before);
  },
  CASE_MS,
);
