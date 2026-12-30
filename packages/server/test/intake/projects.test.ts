// The projects and runs of the intake (TIMPS1S04; docs/design/part-40-core.md section 4.3): what
// each procedure answers and refuses, and what `intake/store.ts` writes. That nobody but its
// maker can tell that a project exists is `isolation/intake-cases`; here one short check of it.
import { getTenantDb, registerPreCommitCheck, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import {
  activeRunOf,
  createProject,
  IntakeConflictError,
  moveRun,
  ownProject,
  RUN_JOBS,
  RUN_STATE_MAX_BYTES,
  type RunKind,
  type RunState,
  runAtWork,
  saveCursor,
  saveProgress,
  startIntakeRun,
  touch,
} from '../../src/intake/store.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  addRun,
  call,
  inChange,
  intakeWorkspace,
  logOf,
  type Reply,
  refusalOf,
  sql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let ws: Workspace;
let me: TestSession;
beforeAll(async () => {
  ws = await intakeWorkspace(['builder', 'builder.role_preview']);
  me = ws.members.sales.session;
  // The tests of this file make more projects than the default limit allows.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
}, 120_000);

const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};
const as = (who: TestSession, path: string, input?: unknown, headers?: Record<string, string>) =>
  call(ws, who, `intake.${path}`, input, headers);
const make = async (name = `Move ${newId().slice(-8)}`, options?: unknown): Promise<string> =>
  ok(await as(me, 'projects.create', { name, options })).projectId;
const rowOf = async (projectId: string) =>
  (
    await sql(
      ws,
      `select name, state, options, source_kind, owner_user_id::text as owner,
              preview_run_id::text as preview, touched_at > now() - interval '1 hour' as fresh
         from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    )
  )[0];
/** As if nobody had touched the project for a day. */
const age = (projectId: string) =>
  sql(
    ws,
    `update tenant.intake_projects set touched_at = now() - interval '1 day'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId],
  );
const DEFAULTS = { setsOff: [], onChangedHere: 'skip' };

describe('intake.projects.create', () => {
  it('makes an open project of files, of the caller, with the options or their defaults', async () => {
    const plain = await make('  Old CRM  ');
    expect(await rowOf(plain)).toMatchObject({
      name: 'Old CRM',
      state: 'open',
      options: DEFAULTS,
      source_kind: 'files',
      owner: me.userId,
    });
    const options = {
      defaultCountry: 'SE',
      defaultCurrency: 'SEK',
      zone: 'Europe/Stockholm',
      setsOff: ['workflows', 'ai'],
      onChangedHere: 'overwrite',
    };
    expect((await rowOf(await make('Full', options)))?.options).toEqual(options);
  });

  it('refuses a name and options that are none, with every issue', async () => {
    for (const name of ['', '   ', 'x'.repeat(101), 'a\u0000b', 'a\nb']) {
      const reply = await as(me, 'projects.create', { name });
      expect(refusalOf(reply), JSON.stringify(name)).toBe('VALIDATION name:invalid_name');
    }
    // 100 characters, each of two UTF-16 units.
    ok(await as(me, 'projects.create', { name: '🌍'.repeat(100) }));
    const reply = await as(me, 'projects.create', {
      name: 'x',
      options: {
        defaultCountry: 'Sweden',
        defaultCurrency: 'XYZ',
        zone: 'Mars/Olympus',
        setsOff: ['ai', 'ai'],
      },
    });
    expect(refusalOf(reply)).toBe(
      'VALIDATION options.defaultCountry:invalid options.defaultCurrency:invalid ' +
        'options.zone:invalid options.setsOff:repeated',
    );
    expect(
      refusalOf(await as(me, 'projects.create', { name: 'x', options: { zone: '+01:00' } })),
    ).toBe('VALIDATION options.zone:invalid');
    for (const options of [{ setsOff: ['emails'] }, { onChangedHere: 'ask' }]) {
      expect((await as(me, 'projects.create', { name: 'x', options })).status).not.toBe(200);
    }
  });
});

describe('the limit of open projects', () => {
  /** A workspace of its own that may have `limit` open projects, with `n` members signed in. */
  async function allowed(limit: number, n: number) {
    const users = Array.from({ length: n }, () => `${unique('in')}@example.test`);
    const small = await seedTenant({ subdomain: unique('intake'), plan: 'standard', users });
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `insert into platform.features (key) values ('intake.core') on conflict do nothing`,
      );
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features, limits)
         values ($1::uuid, '{"intake.core": true}', jsonb_build_object('intake.projects', $2::int))`,
        [small.tenantId, limit],
      );
    });
    const members: TestSession[] = [];
    for (const user of users) members.push(await signInAs(user, small.host));
    const create = (who: TestSession) =>
      call(small, who, 'intake.projects.create', { name: 'One' });
    return { small, members, create };
  }

  it('holds for the workspace, also for calls at once; a closed project makes room', async () => {
    const { small, members, create } = await allowed(2, 2);
    const [first, second] = members as [TestSession, TestSession];
    const { projectId } = ok(await create(first));
    const replies = await Promise.all([second, first, second].map(create));
    expect(replies.map(refusalOf).sort()).toEqual([
      'VALIDATION projects:too_many_projects',
      'VALIDATION projects:too_many_projects',
      'answered',
    ]);
    ok(await call(small, first, 'intake.projects.update', { projectId, state: 'closed' }));
    ok(await create(second));
    expect(refusalOf(await create(first))).toBe('VALIDATION projects:too_many_projects');
  });

  it('of 0 allows none', async () => {
    const { members, create } = await allowed(0, 1);
    const replies = await Promise.all(members.map(create));
    expect(replies.map(refusalOf)).toEqual(['VALIDATION projects:too_many_projects']);
  });
});

describe('intake.projects.list', () => {
  it('answers the own projects, last touched first, page by page, with their runs', async () => {
    const who = ws.members.viewer.session;
    const mine: string[] = [];
    for (const name of ['one', 'two', 'three', 'gone']) {
      mine.push(ok(await as(who, 'projects.create', { name })).projectId);
    }
    const [one, two, three, gone] = mine as [string, string, string, string];
    ok(await as(who, 'projects.remove', { projectId: gone }));
    const failed = await addRun(ws, { projectId: one, kind: 'collect', state: 'failed' });
    const queued = await addRun(ws, { projectId: one, kind: 'collect' });
    // Two touched in the same moment: the page must break between them without losing one.
    await sql(
      ws,
      `update tenant.intake_projects set touched_at = '2026-01-02T03:04:05.678901Z'
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [[two, three]],
    );
    const pages: string[][] = [];
    let cursor: string | undefined;
    do {
      const page = ok(await as(who, 'projects.list', { limit: 1, cursor }));
      pages.push(page.projects.map((p: { id: string }) => p.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined && pages.length < 9);
    expect(pages).toEqual([[one], [three], [two]]);

    const all = ok(await as(who, 'projects.list'));
    expect(all.nextCursor).toBeNull();
    const run = { kind: 'collect', errorCode: null, createdAt: expect.any(String) };
    expect(all.projects[0]).toEqual({
      id: one,
      name: 'one',
      state: 'open',
      createdAt: expect.any(String),
      touchedAt: expect.any(String),
      activeRun: { ...run, id: queued, state: 'queued', finishedAt: null },
      lastRun: { ...run, id: failed, state: 'failed', finishedAt: expect.any(String) },
    });
    expect(all.projects[1]).toMatchObject({ id: three, activeRun: null, lastRun: null });
    expect(all.projects[1].touchedAt).toBe('2026-01-02T03:04:05.678Z');
    expect(ok(await as(ws.members.limited.session, 'projects.list')).projects).toEqual([]);
  });

  it('refuses a malformed cursor and a page that is too large', async () => {
    const text = (s: string) => Buffer.from(s).toString('base64url');
    for (const cursor of [
      '',
      'x',
      '!!',
      text('1'),
      text(`1.${'-'.repeat(36)}`),
      text(`99999999999999999.${newId()}`),
      text(`-1.${newId()}`),
      text(`now.${newId()}`),
      text(`1.${newId()} or true`),
    ]) {
      const reply = await as(me, 'projects.list', { cursor });
      expect(refusalOf(reply), cursor).toBe('VALIDATION cursor:invalid_cursor');
    }
    for (const limit of [0, 101, 1.5]) {
      expect((await as(me, 'projects.list', { limit })).status, String(limit)).not.toBe(200);
    }
  });
});

describe('intake.projects.get and intake.runs.get', () => {
  it('answer sources, tables and runs, without cursor, progress or anything of the plan', async () => {
    const projectId = await make('Whole');
    const counts = { objects: { People: { rows: 3 }, Deals: { rows: 2, create: 1 } } };
    const old = await addRun(ws, { projectId, kind: 'collect', state: 'done', counts });
    const now = await addRun(ws, {
      projectId,
      kind: 'preview',
      state: 'running',
      counts,
      cursor: { done: 2, total: 9, at: 'secret-cursor' },
    });
    await sql(
      ws,
      `with s as (
         insert into tenant.intake_sources (tenant_id, id, project_id, file_id, name, size, state, notices)
         values ($1::uuid, $3::uuid, $2::uuid, $3::uuid, 'people.csv', 12, 'staged',
                 '[{"code": "cell_cut", "table": "People", "count": 1}]')),
       r as (
         update tenant.intake_runs set progress = '{"at": "secret-progress"}'
          where tenant_id = $1::uuid and project_id = $2::uuid),
       p as (
         update tenant.intake_projects set plan = '{"at": "secret-plan"}', version = 4,
                source_config = '{"source": "x", "params": {}, "objects": [],
                                  "account": {"id": "1", "label": "secret-account"}}'
          where tenant_id = $1::uuid and id = $2::uuid)
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
       values ($1::uuid, $2::uuid, 1, 'People', 'People', '["Id", "Name"]', 's', 3,
               '[{"samples": ["secret-value"]}]', 'ready')`,
      [projectId, newId()],
    );
    const project = ok(await as(me, 'projects.get', { projectId }));
    expect(project).toMatchObject({
      id: projectId,
      name: 'Whole',
      state: 'open',
      sourceKind: 'files',
      options: DEFAULTS,
      planVersion: 4,
      sources: [
        {
          name: 'people.csv',
          size: 12,
          state: 'staged',
          errorCode: null,
          notices: [{ code: 'cell_cut', table: 'People', count: 1 }],
        },
      ],
      objects: [
        { key: 'People', name: 'People', columns: ['Id', 'Name'], rows: 3, state: 'ready' },
      ],
    });
    const none = { update: 0, unchanged: 0, skip: 0, created: 0, updated: 0, skipped: 0 };
    const rest = { ...none, reasons: {}, issues: {}, identicalRows: 0 };
    expect(project.runs.map((r: { id: string }) => r.id)).toEqual([now, old]);
    expect(project.runs[0]).toMatchObject({ kind: 'preview', state: 'running', done: 2, total: 9 });
    expect(project.runs[1]).toMatchObject({
      done: 5,
      total: 5,
      counts: {
        objects: {
          People: { rows: 3, create: 0, ...rest },
          Deals: { rows: 2, create: 1, ...rest },
        },
        totals: [],
        noHome: { objects: [], columns: [], options: [] },
      },
    });
    expect(ok(await as(me, 'runs.get', { projectId, runId: now }))).toEqual(project.runs[0]);
    expect(JSON.stringify(project)).not.toContain('secret');
    expect(JSON.stringify(project)).not.toContain(me.userId);
  });

  it('answer the newest 50 runs', async () => {
    const projectId = await make();
    await sql(
      ws,
      `insert into tenant.intake_runs (tenant_id, id, project_id, kind, state, phase, created_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'collect', 'done', n::text,
              now() + n * interval '1 second' from generate_series(1, 51) n`,
      [projectId],
    );
    const { runs } = ok(await as(me, 'projects.get', { projectId }));
    expect(runs).toHaveLength(50);
    expect([runs[0].phase, runs[49].phase]).toEqual(['51', '2']);
  });

  it('answer an unknown, a malformed and a colleague’s id alike', async () => {
    const projectId = await make();
    const runId = await addRun(ws, { projectId, kind: 'collect' });
    const other = await make();
    const admin = ws.members.admin.session;
    const refusals: [TestSession, string, unknown][] = [
      [me, 'projects.get', { projectId: newId() }],
      [me, 'projects.get', { projectId: "x' or true" }],
      [admin, 'projects.get', { projectId }],
      [admin, 'projects.update', { projectId, options: { zone: 'nowhere' }, name: '' }],
      [admin, 'projects.remove', { projectId }],
      [admin, 'runs.get', { projectId, runId }],
      [admin, 'runs.cancel', { projectId, runId }],
      [me, 'runs.get', { projectId: other, runId }],
      [me, 'runs.cancel', { projectId: other, runId }],
      [me, 'runs.get', { projectId, runId: 'x' }],
    ];
    for (const [who, path, input] of refusals) {
      expect(refusalOf(await as(who, path, input)), `${path} ${JSON.stringify(input)}`).toBe(
        'NOT_FOUND',
      );
    }
  });
});

describe('intake.projects.update', () => {
  const withPreview = async () => {
    const projectId = await make('Before', { defaultCountry: 'SE', setsOff: ['ai'] });
    const run = await addRun(ws, { projectId, kind: 'preview', state: 'done' });
    await sql(
      ws,
      `update tenant.intake_projects set preview_run_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, run],
    );
    await age(projectId);
    return { projectId, run };
  };

  it('renames, merges options and closes, and moves touched_at', async () => {
    const { projectId, run } = await withPreview();
    const renamed = ok(await as(me, 'projects.update', { projectId, name: ' After ' }));
    expect(renamed).toMatchObject({ id: projectId, name: 'After', state: 'open' });
    expect(await rowOf(projectId)).toMatchObject({ name: 'After', preview: run, fresh: true });
    const changed = ok(
      await as(me, 'projects.update', { projectId, options: { defaultCurrency: 'EUR' } }),
    );
    expect(changed.options).toEqual({
      defaultCountry: 'SE',
      defaultCurrency: 'EUR',
      setsOff: ['ai'],
      onChangedHere: 'skip',
    });
    const closed = ok(await as(me, 'projects.update', { projectId, state: 'closed' }));
    expect(closed).toMatchObject({ name: 'After', state: 'closed', options: changed.options });
    // A later change does not open it again, and there is no call that does.
    expect(ok(await as(me, 'projects.update', { projectId, name: 'Last' })).state).toBe('closed');
    expect((await as(me, 'projects.update', { projectId, state: 'open' })).status).not.toBe(200);
  });

  it('clears the preview when an option other than setsOff changes, and only then', async () => {
    const { projectId, run } = await withPreview();
    for (const options of [
      { setsOff: ['workflows'] },
      { defaultCountry: 'SE' },
      { onChangedHere: 'skip' },
      {},
    ]) {
      ok(await as(me, 'projects.update', { projectId, options }));
      expect((await rowOf(projectId))?.preview, JSON.stringify(options)).toBe(run);
    }
    for (const options of [
      { defaultCountry: 'NO' },
      { defaultCurrency: 'NOK' },
      { zone: 'Europe/Oslo' },
      { onChangedHere: 'overwrite' },
    ]) {
      const next = await withPreview();
      ok(await as(me, 'projects.update', { projectId: next.projectId, options }));
      expect((await rowOf(next.projectId))?.preview, JSON.stringify(options)).toBeNull();
    }
  });

  it('refuses options and closing while a run is active, not a new name; and what is invalid', async () => {
    for (const state of ['queued', 'running', 'paused'] as const) {
      const projectId = await make();
      await addRun(ws, { projectId, kind: 'collect', state });
      const update = async (change: object) =>
        refusalOf(await as(me, 'projects.update', { projectId, ...change }));
      expect(await update({ options: { zone: 'UTC' } }), state).toBe('CONFLICT run_active');
      expect(await update({ state: 'closed' }), state).toBe('CONFLICT run_active');
      expect(await update({ name: 'Still' }), state).toBe('answered');
      expect(await rowOf(projectId)).toMatchObject({ name: 'Still', state: 'open' });
    }
    const projectId = await make('Kept');
    expect(refusalOf(await as(me, 'projects.update', { projectId, name: ' ' }))).toBe(
      'VALIDATION name:invalid_name',
    );
    expect(
      refusalOf(await as(me, 'projects.update', { projectId, name: 'x', options: { zone: 'x' } })),
    ).toBe('VALIDATION options.zone:invalid');
    expect((await rowOf(projectId))?.name).toBe('Kept');
  });

  it('writes nothing when nothing is given', async () => {
    const projectId = await make();
    await age(projectId);
    ok(await as(me, 'projects.update', { projectId }));
    expect((await rowOf(projectId))?.fresh).toBe(false);
    expect((await logOf(ws, projectId)).filter((l) => l.name.endsWith('update'))).toEqual([]);
  });
});

describe('intake.projects.remove', () => {
  it('sets removing and queues the sweep once; the project is still answered, not listed', async () => {
    const projectId = await make();
    expect(ok(await as(me, 'projects.remove', { projectId }))).toEqual({ state: 'removing' });
    expect(ok(await as(me, 'projects.remove', { projectId }))).toEqual({ state: 'removing' });
    const queued = (await logOf(ws, projectId)).filter((l) => l.name.startsWith('job.'));
    expect(queued).toEqual([
      { log: 'event', name: 'job.intake.sweep', object: null, detail: { projectId } },
    ]);
    expect(ok(await as(me, 'projects.get', { projectId })).state).toBe('removing');
    const listed = ok(await as(me, 'projects.list', { limit: 100 })).projects;
    expect(listed.map((p: { id: string }) => p.id)).not.toContain(projectId);
    for (const change of [{ name: 'Back' }, { state: 'closed' }]) {
      expect(refusalOf(await as(me, 'projects.update', { projectId, ...change }))).toBe(
        'CONFLICT project_removing',
      );
    }
  });

  it('is refused while a run is active, a paused one too', async () => {
    for (const state of ['queued', 'running', 'paused'] as const) {
      const projectId = await make();
      await addRun(ws, { projectId, kind: 'collect', state });
      expect(refusalOf(await as(me, 'projects.remove', { projectId })), state).toBe(
        'CONFLICT run_active',
      );
      expect((await rowOf(projectId))?.state).toBe('open');
    }
  });
});

describe('intake.runs.cancel', () => {
  const cancel = async (kind: RunKind, state: RunState) => {
    const projectId = await make();
    const runId = await addRun(ws, { projectId, kind, state });
    await age(projectId);
    const view = ok(await as(me, 'runs.cancel', { projectId, runId }));
    const [row] = await sql(
      ws,
      `select state, cancel_requested, finished_at is not null as finished
         from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    const queued = (await logOf(ws, runId)).filter((l) => l.name.startsWith('job.'));
    const touched = (await rowOf(projectId))?.fresh;
    return { projectId, runId, view, row, queued, touched };
  };

  it('asks a queued or running run to end and queues its topic, again when asked again', async () => {
    expect(RUN_JOBS.collect).toBe('intake.collect');
    for (const state of ['queued', 'running'] as const) {
      const c = await cancel('collect', state);
      expect(c.view, state).toMatchObject({ id: c.runId, state, finishedAt: null });
      expect(c.row, state).toEqual({ state, cancel_requested: true, finished: false });
      const event = {
        log: 'event',
        name: 'job.intake.collect',
        object: null,
        detail: { runId: c.runId },
      };
      expect(c.queued, state).toEqual([event]);
      expect(c.touched).toBe(true);
      ok(await as(me, 'runs.cancel', { projectId: c.projectId, runId: c.runId }));
      const jobs = (await logOf(ws, c.runId)).filter((l) => l.name.startsWith('job.'));
      expect(jobs, state).toEqual([event, event]);
    }
  });

  it('ends a paused run, and one of a kind without a job, at once', async () => {
    for (const [kind, state] of [
      ['collect', 'paused'],
      ['people', 'queued'],
      ['people', 'running'],
    ] as const) {
      const c = await cancel(kind, state);
      expect(c.view, `${kind} ${state}`).toMatchObject({
        state: 'cancelled',
        finishedAt: expect.any(String),
      });
      expect(c.row).toMatchObject({ state: 'cancelled', finished: true });
      expect(c.queued).toEqual([]);
      expect(c.touched).toBe(true);
      // The project is free for the next run.
      await addRun(ws, { projectId: c.projectId, kind: 'collect' });
    }
  });

  it('answers a finished run as it is', async () => {
    for (const state of ['done', 'failed', 'cancelled'] as const) {
      const c = await cancel('collect', state);
      expect(c.view, state).toMatchObject({ state });
      expect(c.row, state).toEqual({ state, cancel_requested: false, finished: true });
      expect(c.touched).toBe(false);
      expect((await logOf(ws, c.runId)).map((l) => l.name)).toEqual([]);
    }
  });
});

it('runs.cancel leaves a run that ended since it was read as it is', async () => {
  const projectId = await make();
  const runId = await addRun(ws, { projectId, kind: 'collect', state: 'running' });
  // Runs after the run was read and before the change locks it.
  const undo = registerPreCommitCheck(async (change) => {
    if (change.object.id !== runId) return;
    await sql(
      ws,
      `update tenant.intake_runs set state = 'done', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
  });
  try {
    const view = ok(await as(me, 'runs.cancel', { projectId, runId }));
    expect(view).toMatchObject({ state: 'done' });
  } finally {
    undo();
  }
  const rows = await sql(
    ws,
    `select state, cancel_requested from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  expect(rows).toEqual([{ state: 'done', cancel_requested: false }]);
  expect((await logOf(ws, runId)).filter((l) => l.name.startsWith('job.'))).toEqual([]);
});

describe('a preview and a workspace without the module', () => {
  it('every change is FORBIDDEN from a preview, before the project is looked at', async () => {
    const admin = ws.members.admin.session;
    const { projectId } = ok(await as(admin, 'projects.create', { name: 'Previewed' }));
    const runId = await addRun(ws, { projectId, kind: 'collect' });
    const readOnly = { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly };
    const asRole = {
      [PREVIEW_HEADER]: PREVIEW_VALUES.live,
      [PREVIEW_ROLES_HEADER]: ROLE_IDS.viewer,
    };
    const before = await logOf(ws, projectId);
    for (const headers of [readOnly, asRole]) {
      for (const [path, input] of [
        ['projects.create', { name: '' }],
        ['projects.update', { projectId, name: 'No' }],
        ['projects.update', { projectId: newId(), name: 'No' }],
        ['projects.remove', { projectId }],
        ['runs.cancel', { projectId, runId }],
      ] as const) {
        expect(refusalOf(await as(admin, path, input, headers)), path).toBe('FORBIDDEN');
      }
      ok(await as(admin, 'projects.get', { projectId }, headers));
      ok(await as(admin, 'projects.list', {}, headers));
      ok(await as(admin, 'runs.get', { projectId, runId }, headers));
    }
    expect(await logOf(ws, projectId)).toEqual(before);
  });

  it('without the feature every procedure answers NOT_FOUND', async () => {
    const email = `${unique('inoff')}@example.test`;
    const off = await seedTenant({ subdomain: unique('intake'), plan: 'standard', users: [email] });
    const session = await signInAs(email, off.host);
    const ids = { projectId: newId(), runId: newId() };
    for (const path of ['create', 'list', 'get', 'update', 'remove'].map((p) => `projects.${p}`)) {
      const reply = await call(off, session, `intake.${path}`, { ...ids, name: 'x' });
      expect(refusalOf(reply), path).toBe('NOT_FOUND');
    }
    for (const path of ['runs.get', 'runs.cancel']) {
      expect(refusalOf(await call(off, session, `intake.${path}`, ids)), path).toBe('NOT_FOUND');
    }
  });
});

describe('the audit entries and events', () => {
  it('hold ids and codes: never the name of a project, before or after', async () => {
    const secret = `Zebra${newId().slice(-8)}`;
    const projectId = await make(`${secret} one`);
    ok(
      await as(me, 'projects.update', {
        projectId,
        name: `${secret} two`,
        options: { zone: 'UTC' },
      }),
    );
    const runId = await addRun(ws, { projectId, kind: 'collect', state: 'paused' });
    ok(await as(me, 'runs.cancel', { projectId, runId }));
    ok(await as(me, 'projects.remove', { projectId }));
    const log = await logOf(ws, projectId);
    const project = `intake_project ${projectId}`;
    const changed = {
      log: 'event',
      name: 'intake.project.changed',
      object: null,
      detail: { projectId },
    };
    const state = { projectId, runId, state: 'cancelled' };
    expect(log).toHaveLength(9);
    for (const entry of [
      { log: 'audit', name: 'intake.project.create', object: project, detail: { projectId } },
      {
        log: 'audit',
        name: 'intake.project.update',
        object: project,
        detail: { projectId, changed: ['name', 'options'] },
      },
      { log: 'audit', name: 'intake.run.cancel', object: `intake_run ${runId}`, detail: state },
      {
        log: 'audit',
        name: 'intake.project.remove',
        object: project,
        detail: { projectId, version: 0 },
      },
      { log: 'event', name: 'intake.run.changed', object: null, detail: state },
      { log: 'event', name: 'job.intake.sweep', object: null, detail: { projectId } },
    ]) {
      expect(log).toContainEqual(entry);
    }
    expect(log.filter((l) => l.name === changed.name)).toEqual([changed, changed, changed]);
    // In no entry or event of the workspace at all, and in no row of its change feed.
    const named = await sql<{ n: number }>(
      ws,
      `select (select count(*) from tenant.audit_log a where a.tenant_id = $1::uuid and to_jsonb(a)::text like $2)
            + (select count(*) from tenant.audit_log_v2 a where a.tenant_id = $1::uuid and to_jsonb(a)::text like $2)
            + (select count(*) from tenant.outbox o where o.tenant_id = $1::uuid and to_jsonb(o)::text like $2)
            + (select count(*) from tenant.outbox_v2 o where o.tenant_id = $1::uuid and to_jsonb(o)::text like $2)
            + (select count(*) from tenant.change_log l where l.tenant_id = $1::uuid and to_jsonb(l)::text like $2)
              as n`,
      [`%${secret}%`],
    );
    expect(Number(named[0]?.n)).toBe(0);
  });
});

describe('intake/store.ts inside a transaction', () => {
  const caught = (run: Promise<unknown>) =>
    run.then(
      () => null,
      (error: unknown) => error,
    );

  it('one run of a project is active: of two starts at once one is refused', async () => {
    const projectId = await make();
    const start = () => inChange(ws, (tx) => startIntakeRun(tx, { projectId, kind: 'collect' }));
    const both = await Promise.allSettled([start(), start()]);
    const refused = both.filter((r) => r.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toBeInstanceOf(IntakeConflictError);
    expect(refused[0]?.reason).toMatchObject({ reason: 'run_active' });
    const active = await getTenantDb(ws.tenantId).read((tx) => activeRunOf(tx, projectId));
    expect(active).toMatchObject({ projectId, kind: 'collect', state: 'queued' });
    expect(both).toContainEqual({ status: 'fulfilled', value: active?.id });
  });

  it('a run keeps what it is started with', async () => {
    const projectId = await make();
    const undoesRunId = newId();
    const id = await inChange(ws, (tx) =>
      startIntakeRun(tx, {
        projectId,
        kind: 'load',
        plan: { plan: { version: 1 }, version: 3 },
        setsOff: ['workflows', 'ai'],
        leaveOut: true,
        undoesRunId,
      }),
    );
    const [row] = await sql(
      ws,
      `select plan, plan_version, sets_off, leave_out, undoes_run_id::text as undoes
         from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    );
    expect(row).toEqual({
      plan: { version: 1 },
      plan_version: 3,
      sets_off: ['workflows', 'ai'],
      leave_out: true,
      undoes: undoesRunId,
    });
  });

  it('a run that ends while its person cancels it waits for the cancel, and ends as cancelled', async () => {
    const run = { projectId: await make(), runId: '' };
    run.runId = await addRun(ws, { projectId: run.projectId, kind: 'collect', state: 'running' });
    let ending: Promise<{ state: RunState }> | undefined;
    await inChange(ws, async (tx) => {
      await tx.query(
        `update tenant.intake_runs set cancel_requested = true
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, run.runId],
      );
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      ending = inChange(ws, (other) => moveRun(other, run, { state: 'done' }));
      await vi.waitFor(
        async () => {
          const waiting = await sql(
            ws,
            `select 1 from pg_stat_activity
              where $1::uuid is not null and $2::int = any(pg_blocking_pids(pid))`,
            [me?.pid],
          );
          expect(waiting).toHaveLength(1);
        },
        { timeout: 10_000, interval: 10 },
      );
    });
    expect((await ending)?.state).toBe('cancelled');
  });

  it('a run is at work only while it is queued or running, and only as its own kind', async () => {
    const db = getTenantDb(ws.tenantId);
    for (const state of ['queued', 'running', 'paused', 'done', 'failed', 'cancelled'] as const) {
      const runId = await addRun(ws, { projectId: await make(), kind: 'collect', state });
      const found = (await runAtWork(db, runId, 'collect'))?.run.id ?? null;
      expect(found, state).toBe(['queued', 'running'].includes(state) ? runId : null);
      expect(await runAtWork(db, runId, 'propose'), state).toBeNull();
    }
  });

  it('progress and cursor are of a run of the project that is named, else nothing is written', async () => {
    const runId = await addRun(ws, { projectId: await make(), kind: 'collect', state: 'running' });
    const other = { projectId: await make(), runId };
    for (const save of [
      () => inChange(ws, (tx) => saveProgress(tx, { ...other, progress: { n: 1 } })),
      () => inChange(ws, (tx) => saveCursor(tx, { ...other, cursor: { n: 1 } })),
    ]) {
      expect(await caught(save())).toMatchObject({ reason: 'run_ended' });
    }
    const rows = await sql(
      ws,
      'select progress, cursor from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
      [runId],
    );
    expect(rows).toEqual([{ progress: {}, cursor: {} }]);
  });

  it('progress and cursor are saved at 1,048,576 bytes and refused one over, as the database measures', async () => {
    const projectId = await make();
    const runId = await addRun(ws, { projectId, kind: 'collect', state: 'running' });
    const run = { projectId, runId };
    // As `jsonb` text: `{"n": 1` and 20 zeros, `, "at": "` … `"}`; `JSON.stringify` writes `1e+21`.
    const around = `{"n": 1${'0'.repeat(21)}, "at": ""}`.length;
    const of = (bytes: number) => ({ at: 'x'.repeat(bytes - around), n: 1e21 });
    for (const [column, save] of [
      [
        'progress',
        (value: ReturnType<typeof of>) =>
          inChange(ws, (tx) => saveProgress(tx, { ...run, progress: value })),
      ],
      [
        'cursor',
        (value: ReturnType<typeof of>) =>
          inChange(ws, (tx) => saveCursor(tx, { ...run, cursor: value })),
      ],
    ] as const) {
      await save(of(RUN_STATE_MAX_BYTES));
      const size = async () =>
        (
          await sql<{ bytes: number; moved: boolean }>(
            ws,
            `select octet_length(${column}::text) as bytes, progress_at is not null as moved
               from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
            [runId],
          )
        )[0];
      expect(await size(), column).toEqual({ bytes: 1_048_576, moved: true });
      const over = of(RUN_STATE_MAX_BYTES + 1);
      expect(JSON.stringify(over).length, 'shorter as JSON.stringify writes it').toBeLessThan(
        RUN_STATE_MAX_BYTES,
      );
      const error = await caught(save(over));
      expect(error, column).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).issues).toEqual([{ path: column, code: 'too_large' }]);
      expect(await size(), column).toEqual({ bytes: 1_048_576, moved: true });
    }
  });

  it('a run that is over saves nothing more, nor does one of another project', async () => {
    const projectId = await make();
    const runId = await addRun(ws, { projectId, kind: 'collect', state: 'cancelled' });
    const save = (project: string) =>
      caught(
        inChange(ws, (tx) => saveProgress(tx, { projectId: project, runId, progress: { a: 1 } })),
      );
    expect(await save(projectId)).toMatchObject({ reason: 'run_ended' });
    expect(await save(await make())).toMatchObject({ reason: 'run_ended' });
    expect(await caught(inChange(ws, (tx) => touch(tx, newId())))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('a connected project holds its source, one of files none', async () => {
    const projectId = await make();
    const db = getTenantDb(ws.tenantId);
    expect((await ownProject(db, me.userId, projectId)).sourceConfig).toBeNull();
    const config = { source: 'x', params: {}, objects: ['a'], account: null };
    await sql(
      ws,
      `update tenant.intake_projects set source_kind = 'connector', source_config = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, JSON.stringify(config)],
    );
    expect(await ownProject(db, me.userId, projectId.toUpperCase())).toMatchObject({
      id: projectId,
      sourceKind: 'connector',
      sourceConfig: config,
    });
  });

  it('source: made with one, the limit of projects counts it, and no text of it is in the log', async () => {
    const db = getTenantDb(ws.tenantId);
    const label = `Acme ${newId()}`;
    const input = {
      userId: me.userId,
      name: 'Connected',
      source: {
        connectionId: newId(),
        config: { source: 'x', params: {}, objects: ['a'], account: { id: null, label } },
      },
    };
    const actor = { userId: me.userId, staffId: null, requestId: `projects-test:${newId()}` };
    const id = await createProject(db, actor, { ...input, limits: { 'intake.projects': 1000 } });
    expect(await ownProject(db, me.userId, id)).toMatchObject({
      sourceKind: 'connector',
      connectionId: input.source.connectionId,
      sourceConfig: input.source.config,
    });
    expect((await logOf(ws, id)).map(({ name }) => name)).toContain('intake.project.create');
    expect(await logOf(ws, label)).toEqual([]);
    const full = createProject(db, actor, { ...input, limits: { 'intake.projects': 1 } });
    await expect(full).rejects.toThrow(ValidationError);
  });
});
