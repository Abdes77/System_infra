// T11AS02a: the command line of `pnpm db:parts` (tools/db/parts.mjs): `--target` and `--from`
// (a day YYYY-MM-DD in UTC, 1970 or later), one line per action and per database, and exit 1 with
// the reason on a bad command line. The run itself is `maintainDatedPartsOn` (./parts.test.ts and
// ../dated-parts.slow.test.ts).
// T11FS09: the archive runs it finishes after the parts, one line per run, exit 1 after a refusal,
// and `--retry-archive`. The runs of this file belong to a database id of its own (a second name of
// the test database in the command's environment) and name a month that does not exist, so nothing
// is dropped here; the drop itself is archive.slow.test.ts of packages/server-admin.
import { afterAll, describe, expect, it } from 'vitest';
import {
  formatActions,
  formatArchiveRun,
  main,
  parsePartsArgs,
} from '../../../../tools/db/parts.mjs';
import { newId } from '../../src/id.ts';
import { createTestTenant, withConn } from '../../src/testing.ts';

describe('pnpm db:parts', () => {
  it('reads --target and --from', () => {
    expect(parsePartsArgs([])).toEqual({ target: undefined, from: undefined });
    expect(parsePartsArgs(['--target', 'split', '--from', '2026-10-01'])).toEqual({
      target: 'split',
      from: new Date('2026-10-01T00:00:00Z'),
    });
  });

  it('refuses a day that does not exist, a day before 1970 and a stray argument', () => {
    expect(() => parsePartsArgs(['--from', '2026-02-30'])).toThrow('is not a day YYYY-MM-DD');
    expect(() => parsePartsArgs(['--from', '2026-1-1'])).toThrow('is not a day YYYY-MM-DD');
    expect(() => parsePartsArgs(['--from', '1969-12-31'])).toThrow('1970-01-01 or later');
    expect(() => parsePartsArgs(['now'])).toThrow('unexpected argument "now"');
  });

  it('prints one line per action, or that there was nothing to do', () => {
    expect(formatActions('main', [])).toEqual(['database main: nothing to do']);
    expect(
      formatActions('b', [
        { action: 'created', part: 'tenant_time.outbox_v2_d20261208', detail: 'x' },
        { action: 'skipped', part: null, detail: 'another run is going on' },
      ]),
    ).toEqual([
      'database b: created tenant_time.outbox_v2_d20261208 (x)',
      'database b: skipped (another run is going on)',
    ]);
  });

  it('ends with 1 and the reason on a bad command line, before any connection', async () => {
    const err: string[] = [];
    const out: string[] = [];
    const code = await main(['--from', '2026-02-30'], {
      out: (l: string) => out.push(l),
      err: (l: string) => err.push(l),
    });
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['db:parts: --from "2026-02-30" is not a day YYYY-MM-DD']);
  });
});

describe('pnpm db:parts: the archive runs (T11FS09)', () => {
  const label = `t11fc_${newId().replaceAll('-', '').slice(-10)}`;
  const part = 'tenant_time.audit_log_v2_y1999m01';
  const waiting = 'tenant_time.audit_log_v2_y1999m02';
  const tenant = newId();
  const env = {
    ...process.env,
    [`MIGRATOR_TENANT_DATABASE_URL_${label.toUpperCase()}`]:
      process.env.MIGRATOR_TENANT_DATABASE_URL,
  };
  const platform = (sql: string, params: unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(sql, params));
  const runOf = async (name: string) =>
    (
      await platform(
        `select state, error_code, expected, cursor, copied_at is null as fresh,
                finished_at is null as open, lease_until is null as free
           from platform.archive_runs where database_id = $1 and part = $2`,
        [label, name],
      )
    )[0];
  const run = async (argv: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(
      argv,
      { out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
      env,
    );
    return { code, out, err };
  };

  afterAll(async () => {
    await platform('delete from platform.archive_runs where database_id = $1', [label]);
    await platform('delete from platform.tenant_operations where tenant_id = $1::uuid', [tenant]);
  });

  it('reads --retry-archive and refuses a malformed one and one with --from', () => {
    expect(parsePartsArgs(['--target', 'test', '--retry-archive', `main:${part}`])).toEqual({
      target: 'test',
      from: undefined,
      retry: { databaseId: 'main', part },
    });
    for (const bad of [
      'main',
      `:${part}`,
      'main:',
      'main:audit_log_v2_y1999m01',
      `main:${part};`,
    ]) {
      expect(() => parsePartsArgs(['--retry-archive', bad]), bad).toThrow('is not <database id>:');
    }
    expect(() =>
      parsePartsArgs(['--retry-archive', `main:${part}`, '--from', '2026-10-01']),
    ).toThrow('takes no --from');
  });

  it('has one line per run', () => {
    const about = { databaseId: 'main', part };
    const head = `database main: archive ${part}:`;
    expect(formatArchiveRun({ ...about, outcome: 'dropped', rows: 5 })).toBe(
      `${head} dropped 5 rows`,
    );
    expect(
      formatArchiveRun({ ...about, outcome: 'refused', code: 'unexpected_rows', detail: 'x' }),
    ).toBe(`${head} refused unexpected_rows (x)`);
    expect(formatArchiveRun({ ...about, outcome: 'waits', for: 'deletion' })).toBe(
      `${head} waits for a deletion`,
    );
    expect(formatArchiveRun({ ...about, outcome: 'waits', for: 'lock' })).toBe(
      `${head} waits for a lock`,
    );
    expect(formatArchiveRun({ ...about, outcome: 'waits', for: 'move' })).toBe(
      `${head} waits for the move of a tenant from or to this database`,
    );
  });

  it('finishes the copied runs of its databases after the parts, exits 1 for a refusal, and --retry-archive queues the run again', async () => {
    for (const name of [part, waiting]) {
      await platform(
        `insert into platform.archive_runs
           (database_id, part, period_from, period_to, state, expected, copied_at)
         values ($1, $2, '1999-01-01', '1999-02-01', 'copied', $3::text::jsonb, now())`,
        [label, name, name === waiting ? JSON.stringify({ [tenant]: 2 }) : '{}'],
      );
    }
    // A deletion of a tenant of the second run that is not due for a long time.
    await platform(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before)
       values ($1::uuid, $2::uuid, 'delete', 'queued', now() + interval '10 years')`,
      [newId(), tenant],
    );
    // The command without this file's database id (which no registry row names either) leaves the
    // runs alone and says so, one line per run.
    const others: string[] = [];
    await main([], { out: (l: string) => others.push(l), err: (l: string) => others.push(l) });
    expect(others.filter((l) => l.includes(label))).toEqual(
      [part, waiting].map(
        (name) =>
          `database ${label}: archive ${name}: stays copied, not dropped: no migrator URL of this database here`,
      ),
    );
    expect(await runOf(part)).toMatchObject({ state: 'copied' });

    const first = await run([]);
    expect(first.code).toBe(1);
    const mine = (lines: string[]) => lines.filter((l) => l.includes(`database ${label}:`));
    expect(mine(first.err)).toEqual([
      `db:parts: database ${label}: archive ${part}: refused not_archive_part (${part})`,
    ]);
    // The parts run came first; the refusal did not stop the run after it.
    expect(mine(first.out).at(-1)).toBe(
      `database ${label}: archive ${waiting}: waits for a deletion`,
    );
    expect(mine(first.out)[0]).not.toContain('archive');
    expect(await runOf(part)).toMatchObject({
      state: 'failed',
      error_code: 'not_archive_part',
      open: false,
      free: true,
    });
    expect(await runOf(waiting)).toMatchObject({ state: 'copied', open: true, free: true });

    // A failed run is not tried again by itself; a copied one another process holds is left alone.
    await platform(
      `update platform.archive_runs set lease_until = now() + interval '1 minute'
        where database_id = $1 and part = $2`,
      [label, waiting],
    );
    const second = await run([]);
    // Nothing of this file's database or of `main` is an error now. Other tests leave rows in the
    // registry of the shared test database without a credential that opens (TS6A-F6); since
    // TS6BS09 each of those is an error line: only such lines may be there, and only they make
    // the command exit 1.
    const unreached =
      /^db:parts: database (\S+): (it has no migrator credential in the registry|its migrator credential does not open with DATABASE_SECRET_KEYS)$/;
    const failing = second.err.map((l) => unreached.exec(l)?.[1] ?? l);
    expect(failing.filter((id) => id === 'main' || id.includes(label) || id.includes(' '))).toEqual(
      [],
    );
    expect(second.code).toBe(second.err.length > 0 ? 1 : 0);
    expect(mine(second.out).at(-1)).toBe(
      `database ${label}: archive ${waiting}: waits for another run`,
    );
    expect(await runOf(waiting)).toMatchObject({ state: 'copied', free: false });
    expect(second.out.some((l) => l.includes(part))).toBe(false);

    const again = await run(['--retry-archive', `${label}:${part}`]);
    expect(again).toEqual({
      code: 0,
      out: [`database ${label}: archive ${part}: queued again`],
      err: [],
    });
    expect(await runOf(part)).toEqual({
      state: 'queued',
      error_code: null,
      expected: {},
      cursor: {},
      fresh: true,
      open: true,
      free: true,
    });
    // Only a failed run: neither the queued one nor the waiting one.
    for (const name of [part, waiting]) {
      expect(await run(['--retry-archive', `${label}:${name}`])).toEqual({
        code: 1,
        out: [],
        err: [`db:parts: database ${label}: archive ${name}: no failed run`],
      });
    }
    expect(await runOf(waiting)).toMatchObject({ state: 'copied' });
  });

  it('says that a run waits for a move, and of a database without a URL that it has none (TS6DS11d)', async () => {
    const { tenantId } = await createTestTenant();
    const moved = 'tenant_time.audit_log_v2_y1999m03';
    await platform(
      `insert into platform.databases (id, region, state, accepts_new)
       values ($1, 'eu', 'retired', false)`,
      [label],
    );
    try {
      await platform(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
         values ($1::uuid, $2::uuid, $3, 'main', 'switched', now(), 'a test')`,
        [newId(), tenantId, label],
      );
      await platform(
        `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
         values ($1, $2, '1999-03-01', '1999-04-01', 'copied')`,
        [label, moved],
      );
      const { code, out } = await run([]);
      expect(code).toBe(0);
      expect(out).toContain(
        `database ${label}: archive ${moved}: waits for the move of a tenant from or to this database`,
      );
      expect(await runOf(moved)).toMatchObject({ state: 'copied', open: true, free: true });
      const others: string[] = [];
      await main([], { out: (l: string) => others.push(l), err: (l: string) => others.push(l) });
      expect(others).toContain(
        `database ${label}: archive ${moved}: stays copied, not dropped: no migrator URL of this database here`,
      );
    } finally {
      await platform('delete from platform.tenant_moves where from_database_id = $1', [label]);
      await platform('delete from platform.databases where id = $1', [label]);
    }
  });
});
