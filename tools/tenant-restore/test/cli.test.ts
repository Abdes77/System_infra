// `pnpm tenant:restore` (docs/design/part-38.md §2.14, §4.5; TRST1S09), through `main(argv)` in
// this process with the restore source of the file's tag (the sub-commands take `deps.source`),
// and the process itself once for the exit code. One capture for the file (tag `cli-restore`),
// one more for `capture` (tag `cli-restore-cap`); both are dropped in `afterAll` with every run
// copy of the tags. The `capture` sub-command copies a scratch layout (`createScratchLayout`, a
// copy of the run's migrated template) that no other test file changes (TS10AS13): `pg_dump` of
// the shared test databases fails (`source_failed`) when another file drops a table it listed
// before it locks it, and takes twice as long.
// - usage: an unknown sub-command, missing and unknown options, a bad target (exit 1, no database);
// - staff: an unknown, a disabled and a `support` member refused on preview, start, resume and
//   cancel, nothing written; the feature off refused on each of them, before any audit row;
// - the way through: preview of a fake capture, start of it, status and list;
// - needs_command: a start over a tiny transaction limit stops there (exit 1, `needs_command`),
//   `resume` finishes it with no limit of its own (`TENANT_TX_LIMIT_MS=0`);
// - cancel of a run that has not started; one of a finished run refused;
// - the staff audit rows (`tenantRestore.preview`, `.start`, `.resume`, `.cancel`, `via: command`)
//   and that nothing printed holds a URL, a password or the reason;
// - capture and sweep on the fake source; `pnpm tenant:restore` as a process, and the replay hook a
//   process has that loads only the command.
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { closeConnections, restoreProcessEnv, withConn } from '../../../packages/db/src/testing.ts';
import {
  ASSISTANT_MODULE,
  VOICE_KEEP_RECORDINGS,
} from '../../../packages/server/src/voice/settings.ts';
import type { StaffAuditEntry } from '../../../packages/server-admin/src/audit.ts';
import {
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../../packages/server-admin/src/restore/engine.ts';
import { registerRestoreReplay } from '../../../packages/server-admin/src/restore/replay.ts';
import { restoreSource } from '../../../packages/server-admin/src/restore/source.ts';
import { adminTestApp, createStaffUser } from '../../../packages/server-admin/src/testing.ts';
import {
  createScratchLayout,
  psqlRows,
  type ScratchLayout,
} from '../../../packages/server-admin/test/restore/scratch.ts';
import {
  type RestoreKit,
  type RestoreKitEnv,
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from '../../../packages/server-admin/test/restore/support.ts';
import { onTenant } from '../../../packages/server-admin/test/restore/swap-support.ts';
import { type CommandDeps, main } from '../cli.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const run = promisify(execFile);
const kit = restoreKit('cli-restore');
const CAP_TAG = 'cli-restore-cap';
/** The label of the scratch layout `capture` copies (`erp_trst1_clicap_...`). */
const CAP_LABEL = 'clicap';
/** A capture of `CAP_TAG` older than this is one a killed run left: the next run drops it. */
const CAP_STALE_MS = 15 * 60_000;
/** The scratch databases `capture` copies, and the environment that names them. */
let layout: ScratchLayout | undefined;
let capEnv: RestoreKitEnv;
let capKit: RestoreKit;
const HOOK_MS = 120_000;
const CASE_MS = 90_000;
const REASON = 'cli test restore reason';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

let owner: RestoreStaff;
let ownerEmail = '';
let supportEmail = '';
let disabledEmail = '';
/** The staff ids of the file's members: owner, support and disabled. */
let staffIds: string[] = [];
/** T: the way through; N: needs_command; C: cancel; O: feature off. */
let t: RestoreTestTenant;
let n: RestoreTestTenant;
let c: RestoreTestTenant;
let o: RestoreTestTenant;
let at: Date;
let txLimitBefore: string | undefined;
/** Everything the file's commands printed. */
const printed: string[] = [];

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (conn) => conn.query<R>(text, params));

interface Result {
  code: number;
  out: string[];
  err: string[];
  last: string;
}

/** One command line in this process. */
async function cli(argv: string[], deps: CommandDeps = { source: kit.source }): Promise<Result> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    ...deps,
    io: { out: (l) => out.push(l), err: (l) => err.push(l) },
  });
  printed.push(...out, ...err);
  return { code, out, err, last: out[out.length - 1] ?? '' };
}

const previewArgs = (tenantId: string, staff: string): string[] => [
  'preview',
  '--tenant',
  tenantId,
  '--at',
  at.toISOString(),
  '--reason',
  REASON,
  '--staff',
  staff,
];

/** The run id of a final line `tenant:restore <id>: <state> ...`. */
function runIdOf(result: Result, state: string): string {
  const m = new RegExp(`^tenant:restore (${UUID}): ${state}( |$)`).exec(result.last);
  expect(m, result.last).not.toBeNull();
  return (m as RegExpExecArray)[1] as string;
}

/** The staff log's rows of the restore commands, oldest first. */
async function auditRows(staffId?: string) {
  return sql<{ action: string; target: string | null; detail: Record<string, unknown> }>(
    `select action, target, detail from platform.staff_audit
      where action like 'tenantRestore.%' and ($1::uuid is null or staff_id = $1::uuid)
      order by at, id`,
    [staffId ?? null],
  );
}

/**
 * The staff log's restore rows a call of this file could write, and no row of a file running
 * beside it: the rows of the file's staff members (owner, support, disabled), and every row whose
 * target or detail names one of `ids` (the case's tenant and run), whoever wrote it (an unknown
 * member has no staff id; a row for it would still name the tenant or the run).
 */
async function ownAuditRows(ids: string[]) {
  return sql<{ action: string; target: string | null }>(
    `select action, target from platform.staff_audit s
      where action like 'tenantRestore.%'
        and (staff_id = any($1::uuid[])
             or exists (select 1 from unnest($2::text[]) as i(id)
                         where s.target like '%' || i.id || '%'
                            or s.detail::text like '%' || i.id || '%'))
      order by at, id`,
    [staffIds, ids],
  );
}

/**
 * Drops the captures of `CAP_TAG` that a killed run left: taken from one of this file's scratch
 * layouts more than `CAP_STALE_MS` ago (the kit of the tag sees only the captures of its own
 * layout). Younger ones may belong to a run beside this one and are left.
 */
function dropStaleCaptures(): void {
  const rows = psqlRows(
    'postgres',
    `select datname, shobj_description(oid, 'pg_database') from pg_database
      where datname like 'erp\\_rstcap\\_%'`,
  );
  for (const [name = '', comment = ''] of rows) {
    const m = /^erp_rstcap_(\d{13})_(?:p|t_[a-z0-9_]{1,24})$/.exec(name);
    let c: { tag?: unknown; source?: unknown } = {};
    try {
      c = JSON.parse(comment) as typeof c;
    } catch {
      continue;
    }
    const mine =
      c.tag === CAP_TAG &&
      typeof c.source === 'string' &&
      c.source.startsWith(`erp_trst1_${CAP_LABEL}_`);
    if (m && mine && Number(m[1]) < Date.now() - CAP_STALE_MS) {
      psqlRows('postgres', `drop database if exists "${name}" with (force)`);
    }
  }
}

/** A finished dry run written as the migrator (a fixture for the refusals). */
async function insertRun(tenantId: string, state = 'done'): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via, state, finished_at)
     values ($1::uuid, $2::uuid, $3::timestamptz, true, $4, $5::uuid, 'api', $6, now())`,
    [id, tenantId, at.toISOString(), REASON, owner.staffId, state],
  );
  return id;
}

beforeAll(async () => {
  dropStaleCaptures();
  layout = createScratchLayout(CAP_LABEL);
  capEnv = { ...process.env, ...layout.env };
  capKit = restoreKit(CAP_TAG, capEnv);
  await kit.cleanUp();
  await capKit.cleanUp();
  txLimitBefore = process.env.TENANT_TX_LIMIT_MS;
  await sql('insert into platform.features (key) values ($1) on conflict do nothing', [
    'tenant_restore',
  ]);
  owner = await restoreStaffOwner();
  ownerEmail = owner.email;
  const support = await createStaffUser('support', { enrolled: false });
  supportEmail = support.email;
  const disabled = await createStaffUser('owner', { enrolled: false });
  disabledEmail = disabled.email;
  staffIds = [owner.staffId, support.staffId, disabled.staffId];
  await sql('update staff."user" set banned = true where id = $1::uuid', [disabled.staffId]);
  [t, n, c, o] = await Promise.all([
    seedRestoreTenant('t'),
    seedRestoreTenant('n'),
    seedRestoreTenant('c'),
    seedRestoreTenant('o'),
  ]);
  const api = adminTestApp({
    session: { staffId: owner.staffId, roleKey: 'owner', secondFactor: true },
    audit: async (_entry: StaffAuditEntry) => {},
  });
  for (const [tenant, enabled] of [
    [t, true],
    [n, true],
    [c, true],
    [o, false],
  ] as const) {
    const res = await api.call('overrides.setFeature', {
      tenantId: tenant.tenantId,
      key: 'tenant_restore',
      enabled,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
  // At the restore point N keeps voice recordings: its resumed swap must switch that off.
  await onTenant(n.tenantId, (q) =>
    q(
      `insert into tenant.module_settings (tenant_id, module, key, value)
       values ($1::uuid, $2, $3, 'true'::jsonb)`,
      [n.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS],
    ),
  );
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
}, HOOK_MS);

afterAll(async () => {
  try {
    if (txLimitBefore === undefined) delete process.env.TENANT_TX_LIMIT_MS;
    else process.env.TENANT_TX_LIMIT_MS = txLimitBefore;
    // The database names never hold the tag: this file's are its captures (named before the clean
    // up) and the copies of its runs (`erp_rstrun_<last 12 hex of the run id>_`).
    const captures = [...(await kit.leftovers()), ...(await capKit.leftovers())];
    await kit.cleanUp();
    await capKit.cleanUp();
    expect(await kit.leftovers()).toEqual([]);
    expect(await capKit.leftovers()).toEqual([]);
    const runs = await sql<{ id: string }>(
      'select id::text as id from platform.tenant_restore_runs where tenant_id = any($1::uuid[])',
      [[t, n, c, o].filter(Boolean).map((x) => x.tenantId)],
    );
    const copies = runs.map((r) => `erp_rstrun_${r.id.replaceAll('-', '').slice(-12)}_`);
    expect(captures.length).toBeGreaterThan(0);
    const left = await sql<{ datname: string }>(
      `select datname from pg_database where datname like 'erp\\_rstcap\\_%' or datname like 'erp\\_rstrun\\_%'`,
    );
    // Files running beside this one keep their own tags; none of this file's databases is left.
    expect(
      left.filter(
        (d) => captures.includes(d.datname) || copies.some((p) => d.datname.startsWith(p)),
      ),
    ).toEqual([]);
  } finally {
    // Its captures are dropped above; the scratch databases go last, whatever failed.
    layout?.drop();
  }
}, HOOK_MS);

describe('usage', () => {
  const cases: [string, string[]][] = [
    ['no sub-command', []],
    ['an unknown sub-command', ['bogus']],
    ['a missing option', ['preview', '--tenant', newId()]],
    ['an empty option', ['status', '--run', '']],
    ['an unknown option', ['status', '--run', newId(), '--bogus']],
    ['an option of another sub-command', ['list', '--run', newId()]],
    ['a flag that takes no value', ['sweep', '--confirm-access-changes=x']],
    ['a stray argument', ['status', '--run', newId(), 'extra']],
    ['an unknown target', ['list', '--target', 'nowhere']],
    ['a target without a value', ['list', '--target']],
  ];
  it.each(cases)('%s: usage, exit 1', async (_name, argv) => {
    const res = await cli(argv);
    expect([res.code, res.err]).toEqual([1, ['tenant:restore: usage']]);
  });

  it('a bad id is refused as invalid_id by a permitted staff member', async () => {
    const res = await cli(previewArgs('not-an-id', ownerEmail));
    expect([res.code, res.err]).toEqual([1, ['tenant:restore: invalid_id']]);
    expect((await cli(['status', '--run', 'x'])).err).toEqual(['tenant:restore: invalid_id']);
    expect((await cli(['status', '--run', newId()])).err).toEqual([
      'tenant:restore: run_not_found',
    ]);
  });
});

describe('staff and feature', () => {
  const unknownEmail = `nobody.${newId().slice(-8)}@staff.test`;
  const who = (): [string, string][] => [
    ['unknown', unknownEmail],
    ['disabled', disabledEmail],
    ['support', supportEmail],
  ];
  const code = (name: string) =>
    ({ unknown: 'staff_unknown', disabled: 'staff_disabled', support: 'staff_forbidden' })[name];

  it('an unknown, a disabled and a support member are refused on each sub-command, nothing written', async () => {
    const runId = await insertRun(t.tenantId);
    const own = [t.tenantId, runId];
    const before = (await ownAuditRows(own)).length;
    const runsBefore = await sql(
      'select id from platform.tenant_restore_runs where tenant_id = $1',
      [t.tenantId],
    );
    for (const [name, email] of who()) {
      const lines: [string, string[]][] = [
        ['preview', previewArgs(t.tenantId, email)],
        ['start', ['start', '--preview', runId, '--confirm', t.subdomain, '--staff', email]],
        ['resume', ['resume', '--run', runId, '--staff', email]],
        ['cancel', ['cancel', '--run', runId, '--staff', email]],
      ];
      for (const [sub, argv] of lines) {
        const res = await cli(argv);
        expect([sub, name, res.code, res.err]).toEqual([
          sub,
          name,
          1,
          [`tenant:restore: ${code(name)}`],
        ]);
        expect(res.out).toEqual([]);
      }
    }
    expect((await ownAuditRows(own)).length).toBe(before);
    expect(
      (await sql('select id from platform.tenant_restore_runs where tenant_id = $1', [t.tenantId]))
        .length,
    ).toBe(runsBefore.length);
    expect((await loadRestoreRun(runId))?.state).toBe('done');
  });

  it('a tenant with the feature off is refused on each sub-command, before any audit row', async () => {
    const runId = await insertRun(o.tenantId);
    const own = [o.tenantId, runId];
    const before = (await ownAuditRows(own)).length;
    const lines: string[][] = [
      previewArgs(o.tenantId, ownerEmail),
      ['start', '--preview', runId, '--confirm', o.subdomain, '--staff', ownerEmail],
      ['resume', '--run', runId, '--staff', ownerEmail],
      ['cancel', '--run', runId, '--staff', ownerEmail],
    ];
    for (const argv of lines) {
      const res = await cli(argv);
      expect([argv[0], res.code, res.err]).toEqual([argv[0], 1, ['tenant:restore: feature_off']]);
    }
    expect((await ownAuditRows(own)).length).toBe(before);
    expect((await loadRestoreRun(runId))?.state).toBe('done');
  });
});

describe('preview, start, status and list', () => {
  let previewId = '';
  let startId = '';

  it(
    'previews a fake capture to done: one line per phase, then the last line',
    async () => {
      const res = await cli(previewArgs(t.tenantId, ownerEmail));
      expect(res.code, JSON.stringify(res)).toBe(0);
      expect(res.err).toEqual([]);
      previewId = runIdOf(res, 'done');
      expect(res.last).toMatch(/^tenant:restore \S+: done dryRun=true tables=\d+ removed=\d+ /);
      const phases = res.out
        .filter((l) => l.includes(': phase '))
        .map((l) => l.split(': phase ')[1]);
      expect(phases).toEqual(expect.arrayContaining(['snapshot', 'checking', 'counting', 'done']));
      expect(phases.at(-1)).toBe('done');
      const row = (await loadRestoreRun(previewId)) as RestoreRun;
      expect([row.dryRun, row.via, row.requestedBy]).toEqual([true, 'command', owner.staffId]);
    },
    CASE_MS,
  );

  it('a start needs the subdomain of the tenant', async () => {
    const res = await cli([
      'start',
      '--preview',
      previewId,
      '--confirm',
      'wrong-subdomain',
      '--staff',
      ownerEmail,
    ]);
    expect([res.code, res.err]).toEqual([1, ['tenant:restore: subdomain_mismatch']]);
  });

  it(
    'starts the preview to done',
    async () => {
      const res = await cli([
        'start',
        '--preview',
        previewId,
        '--confirm',
        t.subdomain,
        '--confirm-access-changes',
        '--restore-removed-access',
        '--staff',
        ownerEmail,
      ]);
      expect(res.code, JSON.stringify(res)).toBe(0);
      startId = runIdOf(res, 'done');
      expect(res.last).toContain('dryRun=false');
      expect(res.out.some((l) => l.endsWith(': phase swapping'))).toBe(true);
      const row = (await loadRestoreRun(startId)) as RestoreRun;
      expect([row.state, row.previewId, row.via, row.options]).toEqual([
        'done',
        previewId,
        'command',
        { restoreRemovedAccess: true, confirmAccessChanges: true },
      ]);
    },
    CASE_MS,
  );

  it('status prints the state and the totals, list one line per run', async () => {
    const status = await cli(['status', '--run', startId]);
    expect([status.code, status.err]).toEqual([0, []]);
    expect(status.last).toMatch(
      new RegExp(`^tenant:restore ${startId}: done dryRun=false tables=`),
    );
    expect(status.last).not.toContain(REASON);
    const list = await cli(['list', '--tenant', t.tenantId]);
    expect([list.code, list.err]).toEqual([0, []]);
    expect(list.out.filter((l) => l.includes(startId) || l.includes(previewId))).toHaveLength(2);
    expect(list.last).toBe('tenant:restore: 3 run(s)');
    expect(list.out.join('\n')).toContain(`tenant=${t.tenantId}`);
    const all = await cli(['list']);
    expect(all.code).toBe(0);
    expect(all.out.length).toBeGreaterThanOrEqual(3);
  });
});

describe('needs_command and resume', () => {
  it(
    'a swap over the transaction limit stops in needs_command; resume finishes it',
    async () => {
      const dry = await cli(previewArgs(n.tenantId, ownerEmail));
      const previewId = runIdOf(dry, 'done');
      let slow = true;
      const off = registerRestoreReplay({
        name: 'test.cli.slow',
        run: async (tx, ctx) => {
          if (slow && ctx.tenantId === n.tenantId) await tx.query('select pg_sleep(2)');
        },
      });
      let runId = '';
      try {
        process.env.TENANT_TX_LIMIT_MS = '300';
        const start = await cli([
          'start',
          '--preview',
          previewId,
          '--confirm',
          n.subdomain,
          '--confirm-access-changes',
          '--staff',
          ownerEmail,
        ]);
        expect([start.code, start.err]).toEqual([1, ['tenant:restore: needs_command']]);
        runId = runIdOf(start, 'needs_command');
        expect(((await loadRestoreRun(runId)) as RestoreRun).state).toBe('needs_command');
      } finally {
        slow = false;
        off();
        delete process.env.TENANT_TX_LIMIT_MS;
      }
      // No limit set: the command sets none of its own (0).
      const resumed = await cli(['resume', '--run', runId, '--staff', ownerEmail]);
      expect(resumed.code, JSON.stringify(resumed)).toBe(0);
      expect(runIdOf(resumed, 'done')).toBe(runId);
      expect(process.env.TENANT_TX_LIMIT_MS).toBe('0');
      expect(((await loadRestoreRun(runId)) as RestoreRun).state).toBe('done');
      // The command's swap runs the replay hooks of the staff worker (TAS3S02).
      const [keeping] = await onTenant(n.tenantId, (q) =>
        q(
          `select value, version from tenant.module_settings
            where tenant_id = $1::uuid and module = $2 and key = $3`,
          [n.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS],
        ),
      );
      // Stored at 1; the swap's own step gives every setting 2 (KR3-2) and the hook counts on.
      expect(keeping).toEqual({ value: false, version: 3 });
      // A resume of a finished run changes nothing and ends with its state.
      const again = await cli(['resume', '--run', runId, '--staff', ownerEmail]);
      expect([again.code, runIdOf(again, 'done')]).toEqual([0, runId]);
    },
    CASE_MS * 2,
  );
});

describe('cancel', () => {
  it(
    'cancels a run that has not started; a finished run is not cancellable',
    async () => {
      const { runId } = await requestRun(
        { tenantId: c.tenantId, at, reason: REASON },
        owner.actor('command'),
        { source: kit.source },
      );
      const res = await cli(['cancel', '--run', runId, '--staff', ownerEmail]);
      expect([res.code, res.err, res.last]).toEqual([0, [], `tenant:restore ${runId}: cancelled`]);
      expect(((await loadRestoreRun(runId)) as RestoreRun).state).toBe('cancelled');
      const finished = await insertRun(c.tenantId);
      const refused = await cli(['cancel', '--run', finished, '--staff', ownerEmail]);
      expect([refused.code, refused.err]).toEqual([1, ['tenant:restore: not_cancellable']]);
      // A resume of a cancelled run ends with its state and exit 1.
      const resumed = await cli(['resume', '--run', runId, '--staff', ownerEmail]);
      expect([resumed.code, resumed.err]).toEqual([1, ['tenant:restore: cancelled']]);
    },
    CASE_MS,
  );
});

describe('the staff log and the output', () => {
  it('every request left its row with via command, once per call', async () => {
    // The engine's own `tenantRestore.finished` rows are not the command's.
    const rows = (await auditRows(owner.staffId)).filter(
      (r) => r.action !== 'tenantRestore.finished',
    );
    const by = (action: string) => rows.filter((r) => r.action === action);
    // preview: T, N and the refused bad id; start: T (refused subdomain, then real), N; and so on.
    expect(by('tenantRestore.preview').length).toBeGreaterThanOrEqual(2);
    expect(by('tenantRestore.start').length).toBeGreaterThanOrEqual(2);
    expect(by('tenantRestore.resume')).toHaveLength(3);
    expect(by('tenantRestore.cancel').length).toBeGreaterThanOrEqual(2);
    for (const r of rows) expect(r.detail.via).toBe('command');
    const preview = by('tenantRestore.preview').find((r) => r.target === `tenant:${t.tenantId}`);
    expect(preview?.detail.input).toMatchObject({ tenantId: t.tenantId });
    expect(by('tenantRestore.cancel').some((r) => r.target === `tenant:${c.tenantId}`)).toBe(true);
    // The refused members and the feature-off tenant wrote none.
    expect(rows.some((r) => r.target === `tenant:${o.tenantId}`)).toBe(false);
  });

  it('nothing printed holds a URL, a password or the reason', () => {
    expect(printed.length).toBeGreaterThan(20);
    for (const line of printed) {
      expect(line).not.toMatch(/postgres(ql)?:\/\//i);
      expect(line).not.toMatch(/password|secret|erp_admin/i);
      expect(line).not.toContain(REASON);
    }
  });
});

describe('capture, sweep and the process', () => {
  it(
    'capture needs the fake source; sweep removes nothing young',
    async () => {
      const none = await cli(['capture'], { source: restoreSource({ RESTORE_SOURCE: 'none' }) });
      expect([none.code, none.err]).toEqual([1, ['tenant:restore: source_not_fake']]);
      const swept = await cli(['sweep'], { source: restoreSource({ RESTORE_SOURCE: 'none' }) });
      expect([swept.code, swept.err]).toEqual([1, ['tenant:restore: source_unavailable']]);
      const made = await cli(['capture'], {
        source: capKit.source,
        captureTag: CAP_TAG,
        captureEnv: capEnv,
      });
      expect([made.code, made.err]).toEqual([0, []]);
      expect(made.last).toMatch(/^tenant:restore: captured \d+ database\(s\)$/);
      expect((await capKit.leftovers()).length).toBeGreaterThan(0);
      const sweep = await cli(['sweep'], { source: capKit.source });
      expect([sweep.code, sweep.last]).toEqual([0, 'tenant:restore: swept 0 snapshot(s)']);
      expect((await capKit.leftovers()).length).toBeGreaterThan(0);
    },
    CASE_MS,
  );

  it(
    'the command loads the replay hooks intake.stop and knowledge.audience, once each',
    async () => {
      // A process of its own that loads what `cli.ts` imports and nothing else.
      const { stdout } = await run(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          `import './cli.ts';
           import { restoreReplays } from '../../packages/server-admin/src/restore/replay.ts';
           console.log(JSON.stringify(restoreReplays().map((h) => h.name)));
           process.exit(0);`,
        ],
        { cwd: resolve(import.meta.dirname, '..'), timeout: 60_000 },
      );
      expect(stdout.trim()).toBe('["intake.stop","knowledge.audience","preparation.erasures"]');
    },
    CASE_MS,
  );

  it(
    'pnpm tenant:restore ends with the exit code',
    async () => {
      const env = { ...process.env, TENANT_TX_LIMIT_MS: '' };
      const ok = await run('pnpm', ['--silent', 'tenant:restore', 'list', '--tenant', t.tenantId], {
        env,
        timeout: 60_000,
      });
      expect(ok.stdout).toContain('tenant:restore: 3 run(s)');
      const bad = await run('pnpm', ['--silent', 'tenant:restore', 'bogus'], {
        env,
        timeout: 60_000,
      }).then(
        () => ({ code: 0, stderr: '' }),
        (e: { code: number; stderr: string }) => e,
      );
      expect(bad.code).toBe(1);
      expect(bad.stderr.trim()).toBe('tenant:restore: usage');
    },
    CASE_MS,
  );
});
