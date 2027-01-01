// An old audit month of a tenant database that only the registry knows, from the tick to the drop
// (tracks T11F and TS6B): the environment names no URL of it for any role, so the hourly part, the
// copy and `pnpm db:parts` reach it through its sealed credentials alone. The look for the files in
// the ops store holds there as for `main`: a file that is lost keeps the month in the database. On
// two scratch databases, `main` (also the platform database) and `reg`, with the real copy, the real
// store of a folder and the command's own `main`.
import { setDbRole, withTickReach } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main } from '../../../../tools/db/parts.mjs';
import { maintainDatedPartsOn } from '../../../db/src/dated-parts.ts';
import { loadDbEnv } from '../../../db/src/env.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { setCredential } from '../../../db/src/registry-write.ts';
import { idAt } from '../../../db/test/dated/parts-support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { onlyDatabaseEnv } from '../../../db/test/lifecycle/support.ts';
import { newRing, register } from '../../../db/test/migrate/databases.ts';
import { archiveRuns, archiveSlice } from '../../src/lifecycle/archive.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { newTenant, registered, retainedLines, stubStores } from './delete-support.ts';

const dbs = scratchDatabases('erp_arch_reg_');
const RING = newRing();
/** The month: ended over 13 months ago, the oldest one both databases have. */
const K = -15;

let first: ScratchDb;
let second: ScratchDb;
let here: string;
let there: string;
let minute = 0;

const monthStart = (k: number): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
};
const NAME = monthStart(K).toISOString().slice(0, 7);
const PART = `tenant_time.audit_log_v2_y${NAME.replace('-', 'm')}`;
const keyOf = (tenantId: string, n = 1) =>
  `retained/${tenantId}/audit/${NAME}-archive${n > 1 ? `-${n}` : ''}.jsonl.gz`;
const line = (text: string) => `database reg: archive ${PART}: ${text}`;

/** The month's rows of `tenantId` in `db`; null once the part is gone. */
const rowsOf = (db: ScratchDb, tenantId: string) =>
  db.psql(`select to_regclass('${PART}') is null`) === 't'
    ? null
    : JSON.parse(
        db.psql(
          `set timezone = 'UTC'; select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]')
             from ${PART} p where tenant_id = '${tenantId}'`,
        ),
      );
const stateOf = (databaseId: string) =>
  first.psql(
    `select state || ' ' || coalesce(error_code, '-') from platform.archive_runs
      where database_id = '${databaseId}' and part = '${PART}'`,
  );
// Two minutes on per slice, and never into the next month: by its clock one part more would be due
// to the tick, and `too_recent` to the drop, which asks the database's clock.
const START = Math.min(Date.now(), monthStart(1).getTime() - 6 * 3_600_000);
const tick = () => {
  minute += 2;
  return {
    now: new Date(START + minute * 60_000),
    left: () => 100_000,
    cursorPrefix: 'archreg',
  };
};
/** Slices of the copy until no run is open. */
async function copyAll(): Promise<void> {
  const open = () =>
    first.psql(`select count(*) from platform.archive_runs where state in ('queued', 'running')`);
  for (let i = 0; i < 40 && open() !== '0'; i++)
    await withTickReach(() => archiveSlice.run(tick()));
  expect([open(), stateOf('reg')]).toEqual(['0', 'copied -']);
}
/** `pnpm db:parts` with the variables of the process; its lines about that month of `reg`. */
async function dbParts(argv: string[] = []): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
  const code = await main(argv, io, { ...first.env, DATABASE_SECRET_KEYS: RING.text });
  return { code, lines: lines.filter((l) => l.includes(`database reg: archive ${PART}:`)) };
}

beforeAll(async () => {
  [first, second] = [await dbs.createMigrated(), await dbs.createMigrated()];
  for (const [key, value] of Object.entries(onlyDatabaseEnv(first.env))) vi.stubEnv(key, value);
  vi.stubEnv('DATABASE_SECRET_KEYS', RING.text);
  stubStores();
  resetRegistryCaches();
  // A copy of the template, which holds the id of `main`: as a release leaves it, it has its own.
  // So has the record of its reach (T12H): a database that says it is another one is not opened.
  second.psql(`update hosting.settings set value = 'reg' where key = 'database_id';
    update staff_reach.record set database_id = 'reg'`);
  const owner = first.connect('migrator');
  const urlOf = (role: 'admin' | 'migrator') =>
    loadDbEnv(role, second.env).tenantUrls.main as string;
  await register(owner, 'reg', { url: urlOf('migrator'), keys: RING.keys });
  await setCredential(owner, { id: 'reg', role: 'admin' }, urlOf('admin'), RING.keys);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  here = (await newTenant('arh', 'active')).tenantId;
  there = (await newTenant('art', 'active')).tenantId;
  first.psql(`update platform.databases set accepts_new = true where id = 'reg';
    update platform.tenants set database_id = 'reg' where id = '${there}'`);
  resetRegistryCaches();
  // From here on the staff worker, which never had the workspace in `main`.
  setDbRole('admin');
  for (const [db, tenantId, count] of [
    [first, here, 2],
    [second, there, 3],
  ] as const) {
    const mig = db.connect('migrator');
    await maintainDatedPartsOn(mig, { from: monthStart(K) });
    await mig.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await tx.unsafe(
        `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id, detail)
         select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text, '{}'
           from generate_series(1, $3::int) g`,
        [tenantId, new Date(monthStart(K).getTime() + 86_400_000).toISOString(), count],
      );
    });
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  setDbRole('client');
  vi.unstubAllEnvs();
  await closeConnections();
  resetRegistryCaches();
});

describe('an archived month of a database only the registry knows', () => {
  it('is copied from there, stays while a file of it is lost, and leaves after a retry', async () => {
    const before = rowsOf(second, there);
    expect(before).toHaveLength(3);
    await withTickReach(() => archiveRuns(tick()));
    expect([stateOf('reg'), stateOf('main')]).toEqual(['queued -', 'queued -']);
    await copyAll();
    expect(await retainedLines(keyOf(there))).toEqual(before);

    await opsStore()?.remove(keyOf(there));
    expect(await dbParts()).toEqual({
      code: 1,
      lines: [
        `db:parts: ${line(`refused archive_file_missing (${keyOf(there)} is not in the ops store)`)}`,
      ],
    });
    expect(stateOf('reg')).toBe('failed archive_file_missing');
    expect(rowsOf(second, there)).toEqual(before);
    // The month of the other database was whole, and its run ended beside the refused one.
    expect(stateOf('main')).toBe('done -');
    expect(rowsOf(first, here)).toBeNull();

    expect(await dbParts(['--retry-archive', `reg:${PART}`])).toEqual({
      code: 0,
      lines: [line('queued again')],
    });
    await copyAll();
    expect(await dbParts()).toEqual({ code: 0, lines: [line('dropped 3 rows')] });
    expect(rowsOf(second, there)).toBeNull();
    expect(await retainedLines(keyOf(there, 2))).toEqual(before);
    expect((await registered(there)).map((f) => f.object_key)).toContain(keyOf(there, 2));
  }, 60_000);
});
