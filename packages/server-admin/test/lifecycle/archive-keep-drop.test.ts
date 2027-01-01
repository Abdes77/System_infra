// An archived month from the tick to the drop with a file that is lost in between (docs/DECISIONS.md,
// "Keeper, archive files"): on one scratch database with real old parts, the real copy, the real ops
// store of a folder and `pnpm db:parts` (its `main`). The month leaves the database only once every
// row of it stands in a registered file of the store.
import { renameSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main } from '../../../../tools/db/parts.mjs';
import { maintainDatedPartsOn } from '../../../db/src/dated-parts.ts';
import { idAt } from '../../../db/test/dated/parts-support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { archiveSlice } from '../../src/lifecycle/archive.ts';
import { archiveLook, faultOf } from '../../src/lifecycle/archive-look.ts';
import { createS3OpsStore, opsStore } from '../../src/lifecycle/ops-store.ts';
import { newTenant, registered, retainedLines, stubStores } from './delete-support.ts';
import { fakeS3 } from './support.ts';

const dbs = scratchDatabases('erp_keep_drop_');
const CASE_MS = 60_000;

let db: ScratchDb;
let mig: ReturnType<ScratchDb['connect']>;
let a: string;
let b: string;
let opsDir: string;

/** Read once: a month that turns during the run changes no month of this file. */
const NOW = new Date();
const monthStart = (k: number): Date =>
  new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + k, 1));
const name = (k: number) => monthStart(k).toISOString().slice(0, 7);
const partOf = (k: number) => `tenant_time.audit_log_v2_y${name(k).replace('-', 'm')}`;
const keyOf = (tenantId: string, k: number, n = 1) =>
  `retained/${tenantId}/audit/${name(k)}-archive${n > 1 ? `-${n}` : ''}.jsonl.gz`;
const line = (k: number, text: string) => `database main: archive ${partOf(k)}: ${text}`;

async function plant(tenantId: string, k: number, count: number): Promise<void> {
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id, detail)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text, '{}'
         from generate_series(1, $3::int) g`,
      [tenantId, new Date(monthStart(k).getTime() + 86_400_000).toISOString(), count],
    );
  });
}

const rowsOf = (k: number, tenantId: string) =>
  JSON.parse(
    db.psql(
      `set timezone = 'UTC'; select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]')
         from ${partOf(k)} p where tenant_id = '${tenantId}'`,
    ),
  );
const isGone = (k: number) => db.psql(`select to_regclass('${partOf(k)}') is null`) === 't';
const stateOf = (k: number) =>
  db.psql(
    `select state || ' ' || coalesce(error_code, '-') from platform.archive_runs
      where part = '${partOf(k)}'`,
  );

let minute = 0;
async function copy(k: number): Promise<void> {
  db.psql(`insert into platform.archive_runs (database_id, part, period_from, period_to, state)
    values ('main', '${partOf(k)}', '${monthStart(k).toISOString()}',
            '${monthStart(k + 1).toISOString()}', 'queued') on conflict do nothing`);
  for (let i = 0; i < 20; i++) {
    if (stateOf(k) === 'copied -') return;
    minute += 2;
    await archiveSlice.run({
      now: new Date(Date.now() + minute * 60_000),
      left: () => 100_000,
      cursorPrefix: 'keep',
    });
  }
  throw new Error('the copy did not end');
}

async function dbParts(argv: string[] = []): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) };
  const code = await main(argv, io, db.env);
  return { code, lines: lines.filter((l) => l.includes(': archive ')) };
}

beforeAll(async () => {
  db = await dbs.createMigrated();
  for (const [key, value] of Object.entries(db.env)) vi.stubEnv(key, value);
  opsDir = stubStores().opsDir;
  mig = db.connect('migrator');
  await maintainDatedPartsOn(mig, { from: monthStart(-20) });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    ),
  );
  a = (await newTenant('kda', 'active')).tenantId;
  b = (await newTenant('kdb', 'active')).tenantId;
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
});

describe('an archived month whose file is lost before the drop', () => {
  it.each([
    [-15, 'missing', 'archive_file_missing', 'is not in the ops store'],
    [-16, 'of another size', 'archive_file_size', 'has 5 bytes in the ops store'],
  ] as const)(
    'month %i, a file %s: it stays, and leaves after a retry',
    async (k, _what, code, says) => {
      await plant(a, k, 3);
      await plant(b, k, 2);
      const before = [rowsOf(k, a), rowsOf(k, b)];
      await copy(k);
      if (code === 'archive_file_missing') await opsStore()?.remove(keyOf(a, k));
      else await opsStore()?.put(keyOf(a, k), Buffer.from('short'));

      const refused = await dbParts();
      expect(refused.code).toBe(1);
      expect(refused.lines).toHaveLength(1);
      expect(refused.lines[0]).toContain(`db:parts: ${line(k, `refused ${code} (${keyOf(a, k)}`)}`);
      expect(refused.lines[0]).toContain(says);
      expect(isGone(k)).toBe(false);
      expect([rowsOf(k, a), rowsOf(k, b)]).toEqual(before);
      expect(stateOf(k)).toBe(`failed ${code}`);

      expect(await dbParts(['--retry-archive', `main:${partOf(k)}`])).toEqual({
        code: 0,
        lines: [line(k, 'queued again')],
      });
      await copy(k);
      expect(await dbParts()).toEqual({ code: 0, lines: [line(k, 'dropped 5 rows')] });
      expect(isGone(k)).toBe(true);
      expect([await retainedLines(keyOf(a, k, 2)), await retainedLines(keyOf(b, k, 2))]).toEqual(
        before,
      );
      for (const id of [a, b]) {
        expect(await opsStore()?.stat(keyOf(id, k))).toBeNull();
        expect((await registered(id)).map((f) => f.object_key)).toContain(keyOf(id, k, 2));
      }
    },
    CASE_MS,
  );

  it(
    'waits without an ops store and with one that is not there, and leaves once it is',
    async () => {
      const k = -17;
      await plant(a, k, 1);
      const before = rowsOf(k, a);
      await copy(k);
      vi.stubEnv('OPS_DIR', '');
      expect(await dbParts()).toEqual({
        code: 1,
        lines: [
          `db:parts: ${line(k, 'not dropped: no ops store here to look for its files in (set OPS_S3_BUCKET)')}`,
        ],
      });
      vi.stubEnv('OPS_DIR', opsDir);
      renameSync(opsDir, `${opsDir}-away`);
      expect(await dbParts()).toEqual({
        code: 1,
        lines: [
          `db:parts: ${line(k, 'not dropped: its files could not be looked for (ops-store: the folder of the ops store is not there)')}`,
        ],
      });
      renameSync(`${opsDir}-away`, opsDir);
      expect(stateOf(k)).toBe('copied -');
      expect(rowsOf(k, a)).toEqual(before);
      expect(await dbParts()).toEqual({ code: 0, lines: [line(k, 'dropped 1 rows')] });
      expect(await retainedLines(keyOf(a, k))).toEqual(before);
    },
    CASE_MS,
  );

  it(
    'refuses a tenant whose file nobody registered, and goes on when the years of one are over',
    async () => {
      const k = -18;
      await plant(a, k, 2);
      await copy(k);
      const where = `where object_key = '${keyOf(a, k)}'`;
      db.psql(`update platform.retained_archives set removed_at = now() ${where}`);
      const refused = await dbParts();
      expect(refused.lines).toEqual([
        `db:parts: ${line(k, `refused archive_file_missing (no file with the 2 rows of tenant ${a} is registered)`)}`,
      ]);
      expect(isGone(k)).toBe(false);
      db.psql(`update platform.retained_archives set expires_at = now() - interval '1 day' ${where};
        update platform.archive_runs set state = 'copied', error_code = null where part = '${partOf(k)}'`);
      // Staff gave it more years after that: the month is the only copy left.
      const years = (n: number) =>
        db.psql(`insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
          values ('${a}', ${n}, 'test', '${a}')
          on conflict (tenant_id) do update set audit_keep_years = excluded.audit_keep_years`);
      years(10);
      expect((await dbParts()).lines[0]).toContain('refused archive_file_missing');
      expect(isGone(k)).toBe(false);
      db.psql(`delete from platform.tenant_retention where tenant_id = '${a}';
        update platform.archive_runs set state = 'copied', error_code = null where part = '${partOf(k)}'`);
      expect(await dbParts()).toEqual({ code: 0, lines: [line(k, 'dropped 2 rows')] });
    },
    CASE_MS,
  );
});

describe('the look in S3', () => {
  const month = (key: string, bytes: number) => ({
    tenantId: key.split('/')[1] as string,
    rows: 1,
    files: [{ key, bytes }],
    expired: false,
  });

  it('asks for the size alone, and tells a missing file from a missing bucket', async () => {
    const s3 = fakeS3();
    const store = createS3OpsStore({ bucket: 'b', client: s3 });
    const [here, away] = [keyOf(newId(), -15), keyOf(newId(), -15)];
    await store.put(here, Buffer.from('12345'));
    s3.commands.length = 0;
    expect(await faultOf(store, [month(here, 5)])).toBeNull();
    expect(s3.commands.map((c) => c.name)).toEqual(['HeadObjectCommand']);
    expect(await faultOf(store, [month(here, 6), month(away, 5)])).toEqual({
      code: 'archive_file_missing',
      detail: `${here} has 5 bytes in the ops store, 6 are registered; ${away} is not in the ops store`,
    });
    const none = createS3OpsStore({
      bucket: 'b',
      client: {
        async send(command) {
          const head = (command as object).constructor.name === 'HeadObjectCommand';
          throw Object.assign(new Error('x'), {
            name: head ? 'NotFound' : 'NoSuchBucket',
            $metadata: { httpStatusCode: 404 },
          });
        },
      },
    });
    await expect(faultOf(none, [month(here, 5)])).rejects.toThrow('NoSuchBucket');
  });

  it('refuses to answer in production without a bucket', async () => {
    vi.stubEnv('APP_ENV', 'production');
    const asked = archiveLook()({ periodFrom: '', periodTo: '', expected: {} }, async () => []);
    await expect(asked).rejects.toThrow('production needs OPS_S3_BUCKET');
    vi.stubEnv('APP_ENV', 'test');
  });
});
