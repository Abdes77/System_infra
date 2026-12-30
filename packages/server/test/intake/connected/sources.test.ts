// `intake.sources.*` and the start of a connected project's collect (TIMPVWS02; autobuild/SPEC.md
// Q40.335, Q40.336, CW42, CW43), through the request path, against the made-up vendors of
// ../sources/fakes. Who else may learn of such a project is in isolation/intake-cases/connected.ts.
import type { JsonObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import type { TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getConnector } from '../../../src/connectors/index.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../../src/context.ts';
import { listSources } from '../../../src/intake/connected/projects.ts';
import { jsonOf, stateOf } from '../../../src/intake/connected/state.ts';
import { getIntakeSource } from '../../../src/intake/sources/index.ts';
import type { NewRun, RunState } from '../../../src/intake/store.ts';
import { ROLE_IDS, type Workspace } from '../../procedures/support.ts';
import { googleSheetsFake, SPREADSHEET_A, SPREADSHEET_B } from '../sources/fakes/google-sheets.ts';
import { PIPEDRIVE_TOKEN, pipedriveFake } from '../sources/fakes/pipedrive.ts';
import { type Fault, faults, type SourceFake, StartedSource } from '../sources/kit.ts';
import { addRun, call, intakeWorkspace, logOf, okOf, refusalOf, sql } from '../support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let open: StartedSource[] = [];
afterEach(async () => {
  for (const vendor of open.splice(0)) await vendor.close();
});
afterAll(async () => {
  open = [];
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});
vi.setConfig({ testTimeout: 60_000 });

const KEYS = [
  'connectors.core',
  'connectors.oauth',
  'connectors.http',
  'intake.pipedrive',
  'intake.google_sheets',
];
let ws: Workspace;
beforeAll(async () => {
  ws = await intakeWorkspace(['builder', 'builder.role_preview', ...KEYS]);
  // The tests of this file make more projects than the default limit allows.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
}, 120_000);

const ask = (path: string, input: unknown = {}, headers: Record<string, string> = {}) =>
  call(ws, ws.members.admin.session, `intake.${path}`, input, headers);

/** A connection of the workspace to a made-up vendor, which answers until the test ends. */
async function vendorOf(fake: SourceFake, key: string): Promise<StartedSource> {
  const source = getIntakeSource(key);
  const [entry] = fake.entries;
  const def = entry && getConnector(entry.connector);
  if (!source || !entry || !def) throw new Error(`no made-up ${key}`);
  const actor = { userId: ws.members.admin.userId, staffId: null, requestId: `sources:${newId()}` };
  const vendor = new StartedSource(source, fake, entry, 'S02', ws.db, actor, newId(), KEYS);
  open.push(vendor);
  await vendor.start(def);
  return vendor;
}
const pipedrive = () => vendorOf(pipedriveFake, 'pipedrive');
const sheets = () => vendorOf(googleSheetsFake, 'google_sheets');

/** A project that reads the connection, made as a person makes one. */
async function projectOf({ source, connectionId }: StartedSource, name = 'Connected') {
  const input = { name, source: source.key, connectionId };
  return okOf(await ask('sources.create', input)).projectId as string;
}
const configOf = async (projectId: string) => {
  const [row] = await sql<{ config: JsonObject }>(
    ws,
    `select source_config as config from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId],
  );
  return row?.config;
};
const saveAccount = (projectId: string, account: { id: string | null; label: string | null }) =>
  sql(
    ws,
    `update tenant.intake_projects set source_config = jsonb_set(source_config, '{account}', $3)
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(account)],
  );
/** One staged row of the project, as a read leaves it. */
const stageRow = (projectId: string) =>
  sql(
    ws,
    `insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
     values ($1::uuid, $2::uuid, 1, 1, '["1"]')`,
    [projectId],
  );
/** Runs `work` after the vendor was asked and before it answers. */
const meanwhile =
  (work: () => Promise<unknown>): Fault =>
  async (_req, real) => {
    await work();
    return real();
  };
/** The account the vendor names from here on. */
const named =
  (company_id: number | null, company_name: string): Fault =>
  async (_req, real) => {
    const reply = (await real()) as Extract<TestReply, { status: number }>;
    const body = JSON.parse(String(reply.body)) as { data: JsonObject };
    return {
      ...reply,
      body: JSON.stringify({ ...body, data: { ...body.data, company_id, company_name } }),
    };
  };
const setConnection = (id: string, set: string) =>
  sql(
    ws,
    `update tenant.integration_connections set ${set}
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );

/**
 * Runs `work` with the row that `lock` takes held by another transaction, which changes `change` and
 * ends once `work` waits for the row.
 */
const changedWhileWaiting = <T>(
  [lock, change]: readonly [string, string],
  params: unknown[],
  work: () => Promise<T>,
): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(lock, [ws.tenantId, ...params]);
    await c.query(change, [ws.tenantId, ...params]);
    const working = work();
    await pollUntil(async () => {
      const [row] = await c.query(
        `select exists (select 1 from pg_catalog.pg_locks l
                         where not l.granted
                           and pg_backend_pid() = any(pg_catalog.pg_blocking_pids(l.pid))) as waits`,
      );
      return row?.waits === true;
    });
    await c.query('commit');
    return working;
  });

const T1 = '2026-12-30T08:00:00.000Z';
const T2 = '2026-12-30T09:30:00.000Z';
/** The saved state of a read at work, with everything in it that no answer may hold. */
function readState(more: { claimedAt?: string | null; notBefore?: string | null } = {}) {
  const { progress, place } = stateOf({}, {});
  progress.order = ['persons', 'deals', 'notes'];
  progress.objects = {
    persons: {
      state: 'done',
      rows: 40,
      gone: 2,
      restarts: 1,
      notices: { rows_moved: 3 },
      since: { at: T1, mark: 'planted-mark', account: '7001234' },
    },
    deals: { state: 'reading', rows: 7, gone: 0, restarts: 0, notices: {} },
    notes: { state: 'left_out', rows: 0, gone: 0, restarts: 0, notices: {}, code: 'not_allowed' },
  };
  progress.lists = {
    users: { state: 'done', items: 4, notices: {} },
    files: { state: 'left_out', items: 0, notices: {}, code: 'too_many_items' },
  };
  const { claimedAt = T1, notBefore = T2 } = more;
  const binding = {
    connector: 'pipedrive',
    host: 'planted-host.example.test',
    pin: '1:planted-pin',
    account: '7001234',
    connectedAt: null,
  };
  return jsonOf({ progress, place: { ...place, binding, claimedAt, notBefore } });
}
async function runWith(
  projectId: string,
  state: RunState,
  saved: { progress?: JsonObject; cursor?: JsonObject } = {},
  kind: NewRun['kind'] = 'collect',
): Promise<string> {
  const { progress = {}, cursor = {} } = saved;
  const runId = await addRun(ws, { projectId, kind, state, cursor });
  await sql(
    ws,
    `update tenant.intake_runs set progress = $3::jsonb where tenant_id = $1::uuid and id = $2::uuid`,
    [runId, JSON.stringify(progress)],
  );
  return runId;
}

describe('intake.sources.create', () => {
  it('create: makes a project that reads the connection, without a word to the vendor', async () => {
    const vendor = await pipedrive();
    const { connectionId } = vendor;
    const input = { name: 'Zebra move', options: { defaultCountry: 'SE' }, source: 'pipedrive' };
    const { projectId } = okOf(await ask('sources.create', { ...input, connectionId }));
    const [row] = await sql(
      ws,
      `select name, owner_user_id::text as owner, source_kind, connection_id::text as connection,
              source_config as config, options->>'defaultCountry' as country
         from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(row).toEqual({
      name: 'Zebra move',
      owner: ws.members.admin.userId,
      source_kind: 'connector',
      connection: connectionId,
      config: { source: 'pipedrive', params: {}, objects: [], account: null },
      country: 'SE',
    });
    expect(vendor.requests).toEqual([]);
    expect(JSON.stringify(await logOf(ws, projectId))).not.toContain('Zebra');
  });

  it('create: a source nobody built is unknown_source', async () => {
    const { connectionId } = await pipedrive();
    for (const source of ['', 'nothing', '__proto__', 'Pipedrive']) {
      const reply = await ask('sources.create', { name: 'x', source, connectionId });
      expect(refusalOf(reply), source).toBe('VALIDATION source:unknown_source');
    }
  });

  it('create: a connection that is missing, of another kind, switched off or without its key is refused with one answer', async () => {
    const off = await pipedrive();
    await setConnection(off.connectionId, `status = 'disabled'`);
    const other = await sheets();
    const before = await sql(
      ws,
      `select id from tenant.intake_projects where tenant_id = $1::uuid`,
    );
    const answers: unknown[] = [];
    for (const [source, connectionId] of [
      ['pipedrive', newId()],
      ['pipedrive', 'no id'],
      ['pipedrive', other.connectionId],
      ['pipedrive', off.connectionId],
      // Its key is off in this workspace.
      ['notion', other.connectionId],
    ]) {
      const { status, data } = await ask('sources.create', { name: 'x', source, connectionId });
      expect(refusalOf({ status, data })).toBe('VALIDATION connectionId:connection_unusable');
      const { requestId: _own, ...rest } = data.data ?? {};
      answers.push({ status, message: data.message, rest });
    }
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
    expect(
      await sql(ws, `select id from tenant.intake_projects where tenant_id = $1::uuid`),
    ).toEqual(before);
  });

  it('create: a person who may not use connections is FORBIDDEN', async () => {
    const { connectionId } = await pipedrive();
    for (const role of ['sales', 'limited'] as const) {
      const input = { name: 'x', source: 'pipedrive', connectionId };
      const reply = await call(ws, ws.members[role].session, 'intake.sources.create', input);
      expect(refusalOf(reply), role).toBe('FORBIDDEN');
    }
  });

  it('create: name and options are held to the rules of projects.create', async () => {
    const { connectionId } = await pipedrive();
    const input = { source: 'pipedrive', connectionId };
    expect(refusalOf(await ask('sources.create', { ...input, name: ' ' }))).toBe(
      'VALIDATION name:invalid_name',
    );
    const options = { defaultCountry: 'Sweden' };
    expect(refusalOf(await ask('sources.create', { ...input, name: 'x', options }))).toBe(
      'VALIDATION options.defaultCountry:invalid',
    );
  });
});

describe('intake.sources.list', () => {
  it('list: the sources whose keys are on, with what each has to be told, to any member', async () => {
    const reply = await call(ws, ws.members.limited.session, 'intake.sources.list');
    expect(okOf(reply)).toEqual({
      sources: [
        { key: 'pipedrive', kind: 'crm', connectors: ['pipedrive'], params: [] },
        {
          key: 'google_sheets',
          kind: 'sheet',
          connectors: ['google_sheets'],
          params: [
            {
              name: 'spreadsheets',
              labelKey: 'connectors:google_sheets.params.spreadsheets',
              type: 'text_list',
              required: true,
              max: expect.any(Number),
            },
          ],
        },
      ],
    });
  });

  it('list: a key that is off takes its source or its connector away', () => {
    const keys = (features: string[]) =>
      listSources(features).map(({ key, connectors }) => `${key}: ${connectors.join(' ')}`);
    expect(keys(KEYS)).toEqual(['pipedrive: pipedrive', 'google_sheets: google_sheets']);
    const without = (off: string) => KEYS.filter((key) => key !== off);
    expect(keys(without('connectors.core'))).toEqual([]);
    expect(keys(without('connectors.oauth'))).toEqual(['pipedrive: pipedrive']);
    expect(keys(without('intake.pipedrive'))).toEqual(['google_sheets: google_sheets']);
    const airtable = getIntakeSource('airtable')?.connectors ?? [];
    expect(airtable.length).toBeGreaterThan(1);
    const some = listSources(['connectors.core', 'connectors.oauth', 'intake.airtable']);
    expect(some.map(({ key }) => key)).toEqual(['airtable']);
    expect(some[0]?.connectors.length).toBeLessThan(airtable.length);
    // A connector may be on without its source: the token of Airtable has a key of its own.
    expect(keys(['connectors.core', 'intake.airtable_token'])).toEqual([]);
    expect(keys(['connectors.core', 'intake.airtable_token', 'intake.airtable'])).toEqual([
      'airtable: airtable',
    ]);
  });
});

describe('intake.sources.objects', () => {
  it('objects: what the platform holds, with what is already taken', async () => {
    const projectId = await projectOf(await pipedrive());
    await sql(
      ws,
      `update tenant.intake_projects set source_config = jsonb_set(source_config, '{objects}', '["deals"]')
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    const { items, cursor, notices } = okOf(await ask('sources.objects', { projectId }));
    expect(cursor).toBeNull();
    expect(notices).toEqual([]);
    expect(items).toContainEqual({
      key: 'persons',
      label: 'persons',
      count: null,
      changes: 'since',
      taken: false,
    });
    const taken = items.filter((item: { taken: boolean }) => item.taken);
    expect(taken.map((item: { key: string }) => item.key)).toEqual(['deals']);
  });

  it('objects: two pages, one question each, and the notices added up by code', async () => {
    const vendor = await sheets();
    const projectId = await projectOf(vendor);
    const params = { spreadsheets: ['no link', 'nor this', SPREADSHEET_A, SPREADSHEET_B] };
    const first = okOf(await ask('sources.objects', { projectId, params }));
    const asked = vendor.requests.length;
    expect(first.items.length).toBeGreaterThan(0);
    expect(first.items.every((item: { key: string }) => item.key.startsWith(SPREADSHEET_A))).toBe(
      true,
    );
    expect(first.notices).toContainEqual({ code: 'link_not_valid', count: 2 });
    expect(first.cursor).toEqual(expect.any(String));
    let { cursor } = first;
    const later: { key: string }[] = [];
    for (let page = 0; cursor !== null && page < 10; page += 1) {
      const next = okOf(await ask('sources.objects', { projectId, params, cursor }));
      later.push(...next.items);
      cursor = next.cursor;
    }
    expect(cursor).toBeNull();
    expect(later.some(({ key }) => key.startsWith(SPREADSHEET_B))).toBe(true);
    // Never more than a page of this source may cost.
    expect(asked).toBeLessThanOrEqual(vendor.source.pace.maxCalls);
    // Looking saves nothing.
    expect(await configOf(projectId)).toMatchObject({ params: {}, objects: [], account: null });
  });

  it.each([
    [401, 'signed_out'],
    [403, 'not_allowed'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
  ])(
    'objects: a refusal of the vendor (%i) is a CONFLICT with our code %s',
    async (status, code) => {
      const vendor = await sheets();
      const projectId = await projectOf(vendor);
      vendor.fault = () => ({ status, body: '{"error":{"message":"planted words"}}' });
      const params = { spreadsheets: [SPREADSHEET_A] };
      const reply = await ask('sources.objects', { projectId, params });
      expect(refusalOf(reply)).toBe(`CONFLICT ${code}`);
      expect(JSON.stringify(reply)).not.toContain('planted words');
    },
  );

  it('objects: parameters and a place that cannot be are refused before the vendor is asked', async () => {
    const vendor = await sheets();
    const projectId = await projectOf(vendor);
    const max = vendor.source.params[0]?.max ?? 0;
    const many = Array.from({ length: max + 1 }, () => SPREADSHEET_A);
    for (const [params, refusal] of [
      [undefined, 'params.spreadsheets:required'],
      [{ spreadsheets: [] }, 'params.spreadsheets:required'],
      [{ spreadsheets: many }, 'params.spreadsheets:too_many'],
      [{ spreadsheets: [SPREADSHEET_A, ' '] }, 'params.spreadsheets:invalid'],
      [{ spreadsheets: [`${SPREADSHEET_A}\u0000`] }, 'params.spreadsheets:invalid'],
      [{ spreadsheets: ['x'.repeat(2_001)] }, 'params.spreadsheets:invalid'],
      [{ spreadsheets: [SPREADSHEET_A], host: ['x'] }, 'params:unknown_param'],
    ] as const) {
      const reply = await ask('sources.objects', { projectId, ...(params && { params }) });
      expect(refusalOf(reply)).toBe(`VALIDATION ${refusal}`);
    }
    const params = { spreadsheets: [SPREADSHEET_A] };
    for (const cursor of ['', 'a\u0000', 'x'.repeat(65_537)]) {
      const reply = await ask('sources.objects', { projectId, params, cursor });
      expect(refusalOf(reply)).toBe('VALIDATION cursor:invalid');
    }
    const made = await ask('sources.objects', { projectId, params, cursor: 'made up' });
    expect(refusalOf(made)).toBe('CONFLICT cursor_expired');
    expect(vendor.requests).toEqual([]);
  });

  it('objects: a planted token is in no answer, call record, audit entry or event', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const texts: string[] = [];
    const keep = async (path: string, input: object = {}) => {
      texts.push(JSON.stringify(await ask(path, { projectId, ...input })));
    };
    await keep('sources.objects');
    await keep('sources.choose', { objects: ['persons'] });
    // The vendor sends it back, in the name of the account and in an error.
    vendor.fault = named(7001234, `Acme ${PIPEDRIVE_TOKEN}`);
    await keep('sources.choose', { objects: ['persons'] });
    vendor.fault = () => ({ status: 400, body: JSON.stringify({ error: PIPEDRIVE_TOKEN }) });
    await keep('sources.choose', { objects: ['persons'] });
    await keep('sources.get');
    await keep('sources.list');
    expect(vendor.requests).toHaveLength(3);
    expect(vendor.requests.some((req) => JSON.stringify(req).includes(PIPEDRIVE_TOKEN))).toBe(true);
    texts.push(JSON.stringify(await configOf(projectId)), JSON.stringify(await logOf(ws)));
    texts.push(
      JSON.stringify(
        await sql(
          ws,
          `select to_jsonb(c) as row from tenant.connector_calls c
            where tenant_id = $1::uuid and connection_id = $2::uuid`,
          [vendor.connectionId],
        ),
      ),
    );
    expect(texts).toHaveLength(9);
    for (const text of texts) expect(text).not.toContain(PIPEDRIVE_TOKEN);
  });

  it('objects: a project of files, a closed one and one with an active run are refused, as choose is', async () => {
    const vendor = await pipedrive();
    const files = okOf(await ask('projects.create', { name: 'Files' })).projectId;
    const closed = await projectOf(vendor);
    okOf(await ask('projects.update', { projectId: closed, state: 'closed' }));
    const paused = await projectOf(vendor);
    await runWith(paused, 'paused');
    for (const [projectId, reason] of [
      [files, 'not_a_connected_project'],
      [closed, 'project_closed'],
      [paused, 'run_active'],
    ]) {
      const choice = { projectId, objects: ['persons'] };
      expect(refusalOf(await ask('sources.objects', { projectId }))).toBe(`CONFLICT ${reason}`);
      expect(refusalOf(await ask('sources.choose', choice))).toBe(`CONFLICT ${reason}`);
    }
    expect(refusalOf(await ask('sources.get', { projectId: files }))).toBe(
      'CONFLICT not_a_connected_project',
    );
    okOf(await ask('sources.get', { projectId: closed }));
    expect(vendor.requests).toEqual([]);
  });
});

describe('intake.sources.choose', () => {
  it('choose: asks for the account once and saves the choice with it', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const objects = ['persons', 'deals'];
    const { label } = pipedriveFake.account;
    expect(okOf(await ask('sources.choose', { projectId, objects }))).toEqual({
      account: { label },
    });
    expect(vendor.requests).toHaveLength(1);
    const { account } = pipedriveFake;
    expect(await configOf(projectId)).toEqual({
      source: 'pipedrive',
      params: {},
      objects,
      account,
    });
    const said = (await logOf(ws, projectId)).filter((l) => l.name === 'intake.project.choose');
    expect(said.map((l) => l.detail)).toEqual([{ projectId, source: 'pipedrive', objects: 2 }]);
    // Another choice of the same account.
    okOf(await ask('sources.choose', { projectId, objects: ['notes'] }));
    expect(await configOf(projectId)).toMatchObject({ objects: ['notes'], account });
  });

  it('choose: a key given twice, none, too many or one no source can have is refused', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const many = Array.from({ length: 201 }, (_, i) => `object ${i}`);
    for (const [objects, code] of [
      [['persons', 'deals', 'persons'], 'repeated'],
      [[], 'required'],
      [many, 'too_many'],
      [['persons', ''], 'invalid'],
      [['per\u0000sons'], 'invalid'],
      [['x'.repeat(201)], 'invalid'],
    ] as const) {
      const reply = await ask('sources.choose', { projectId, objects });
      expect(refusalOf(reply)).toBe(`VALIDATION objects:${code}`);
    }
    expect(vendor.requests).toEqual([]);
    okOf(await ask('sources.choose', { projectId, objects: many.slice(1) }));
  });

  it('choose: parameters are saved, and kept when a later choice names none', async () => {
    const vendor = await sheets();
    const projectId = await projectOf(vendor);
    const params = { spreadsheets: [SPREADSHEET_A] };
    const objects = [`${SPREADSHEET_A}:0`];
    expect(refusalOf(await ask('sources.choose', { projectId, objects }))).toBe(
      'VALIDATION params.spreadsheets:required',
    );
    // This vendor names no account.
    const reply = okOf(await ask('sources.choose', { projectId, objects, params }));
    expect(reply).toEqual({ account: null });
    okOf(await ask('sources.choose', { projectId, objects }));
    const account = { id: null, label: null };
    expect(await configOf(projectId)).toEqual({
      source: 'google_sheets',
      params,
      objects,
      account,
    });
    expect(okOf(await ask('sources.get', { projectId }))).toMatchObject({ params, account: null });
  });

  it('choose: a refusal of the vendor saves nothing', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const before = await configOf(projectId);
    vendor.fault = faults.status(401);
    const reply = await ask('sources.choose', { projectId, objects: ['persons'] });
    expect(refusalOf(reply)).toBe('CONFLICT signed_out');
    expect(await configOf(projectId)).toEqual(before);
  });

  it('choose: what changed while the vendor was asked refuses the save', async () => {
    const vendor = await pipedrive();
    const { connectionId } = vendor;
    const signIn = `insert into tenant.integration_oauth (tenant_id, connection_id, flow, connected_at)
                    values ($1::uuid, $2::uuid, 'code', now())`;
    for (const [reason, work] of [
      [
        'project_closed',
        (id: string) => ask('projects.update', { projectId: id, state: 'closed' }),
      ],
      ['run_active', (id: string) => addRun(ws, { projectId: id, kind: 'collect' })],
      ['connection_busy', () => setConnection(connectionId, 'version = version + 1')],
      ['connection_busy', () => sql(ws, signIn, [connectionId])],
      ['connection_off', () => setConnection(connectionId, `status = 'disabled'`)],
    ] as const) {
      const projectId = await projectOf(vendor);
      const before = await configOf(projectId);
      vendor.fault = meanwhile(() => work(projectId));
      const reply = await ask('sources.choose', { projectId, objects: ['persons'] });
      expect(refusalOf(reply)).toBe(`CONFLICT ${reason}`);
      expect(await configOf(projectId)).toEqual(before);
    }
    expect(vendor.requests).toHaveLength(5);
  });

  it('choose: a sign-in that ends while the save waits for the connection refuses it', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const before = await configOf(projectId);
    // As `storeTokens` does: the row of the connection first, then the time of the sign-in.
    const signIn = [
      `select 1 from tenant.integration_connections
        where tenant_id = $1::uuid and id = $2::uuid for update`,
      `with sealed as (update tenant.integration_connections set updated_at = now()
                        where tenant_id = $1::uuid and id = $2::uuid)
       insert into tenant.integration_oauth (tenant_id, connection_id, flow, connected_at)
       values ($1::uuid, $2::uuid, 'code', now())`,
    ] as const;
    const reply = await changedWhileWaiting(signIn, [vendor.connectionId], () =>
      ask('sources.choose', { projectId, objects: ['persons'] }),
    );
    expect(refusalOf(reply)).toBe('CONFLICT connection_busy');
    expect(await configOf(projectId)).toEqual(before);
  });

  it('choose: without parameters it keeps those another choice saved meanwhile', async () => {
    const vendor = await sheets();
    const projectId = await projectOf(vendor);
    const objects = [`${SPREADSHEET_A}:0`];
    const params = { spreadsheets: [SPREADSHEET_A] };
    okOf(await ask('sources.choose', { projectId, objects, params }));
    const both = { spreadsheets: [SPREADSHEET_A, SPREADSHEET_B] };
    const other = [
      'select 1 from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid for update',
      `update tenant.intake_projects
          set source_config = jsonb_set(source_config, '{params}', '${JSON.stringify(both)}')
        where tenant_id = $1::uuid and id = $2::uuid`,
    ] as const;
    okOf(
      await changedWhileWaiting(other, [projectId], () =>
        ask('sources.choose', { projectId, objects }),
      ),
    );
    expect(await configOf(projectId)).toMatchObject({ params: both });
  });

  it('choose: a connection that is switched off is not asked', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    await setConnection(vendor.connectionId, `status = 'disabled'`);
    for (const path of ['sources.objects', 'sources.choose']) {
      const reply = await ask(path, { projectId, objects: ['persons'] });
      expect(refusalOf(reply), path).toBe('CONFLICT connection_off');
    }
    expect(vendor.requests).toEqual([]);
  });
});

describe('intake.sources.get', () => {
  it('get: the choice, and null before the first read', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const { connectionId } = vendor;
    const fresh = {
      source: 'pipedrive',
      connectionId,
      account: null,
      params: {},
      objects: [],
      reading: null,
    };
    expect(okOf(await ask('sources.get', { projectId }))).toEqual(fresh);
    okOf(await ask('sources.choose', { projectId, objects: ['persons'] }));
    // A run of another kind reads nothing.
    await runWith(projectId, 'done', {}, 'propose');
    expect(okOf(await ask('sources.get', { projectId }))).toEqual({
      ...fresh,
      account: { label: pipedriveFake.account.label },
      objects: ['persons'],
    });
  });

  it('get: how the newest read goes, and never its place, a mark, a host or a pin', async () => {
    const projectId = await projectOf(await pipedrive());
    await runWith(projectId, 'done');
    const { progress, cursor } = readState();
    const runId = await runWith(projectId, 'running', { progress, cursor }, 'changes');
    const { reading, ...choice } = okOf(await ask('sources.get', { projectId }));
    expect(reading).toEqual({
      state: 'running',
      code: null,
      waitsUntil: T2,
      objects: [
        {
          key: 'persons',
          state: 'done',
          rows: 40,
          gone: 2,
          code: null,
          notices: [{ code: 'rows_moved', count: 3 }],
        },
        { key: 'deals', state: 'reading', rows: 7, gone: 0, code: null, notices: [] },
        { key: 'notes', state: 'left_out', rows: 0, gone: 0, code: 'not_allowed', notices: [] },
      ],
      lists: [
        { list: 'users', state: 'done', items: 4, code: null, notices: [] },
        { list: 'files', state: 'left_out', items: 0, code: 'too_many_items', notices: [] },
      ],
    });
    const shown = JSON.stringify({ reading, choice });
    for (const hidden of ['planted', '7001234', 'claimedAt', 'since', 'restarts']) {
      expect(shown).not.toContain(hidden);
    }
    // Paused, it waits for the person and not for a time.
    await sql(
      ws,
      `update tenant.intake_runs set state = 'paused', error_code = 'signed_out'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    expect(okOf(await ask('sources.get', { projectId })).reading).toMatchObject({
      state: 'paused',
      code: 'signed_out',
      waitsUntil: null,
    });
  });

  it('get: a swept run is told no more', async () => {
    const projectId = await projectOf(await pipedrive());
    const since = { at: T1, mark: null, account: null };
    await runWith(projectId, 'done', { progress: { objects: { persons: { since } } } });
    expect(okOf(await ask('sources.get', { projectId })).reading).toBeNull();
  });

  it('get: a run whose state is damaged still says how it stands', async () => {
    const projectId = await projectOf(await pipedrive());
    const { progress, cursor } = readState();
    await runWith(projectId, 'running', { progress, cursor: { ...cursor, rev: 'many' } });
    expect(okOf(await ask('sources.get', { projectId })).reading).toEqual({
      state: 'running',
      code: null,
      waitsUntil: null,
      objects: [],
      lists: [],
    });
  });
});

describe('from a preview', () => {
  const previews = [
    { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly },
    { [PREVIEW_HEADER]: PREVIEW_VALUES.live, [PREVIEW_ROLES_HEADER]: ROLE_IDS.viewer },
  ];
  it.each(['create', 'objects', 'choose'])('preview: sources.%s is FORBIDDEN', async (name) => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const { connectionId } = vendor;
    const before = await logOf(ws);
    for (const headers of previews) {
      for (const id of [projectId, newId()]) {
        const input = {
          create: { name: 'x', source: 'pipedrive', connectionId },
          objects: { projectId: id },
          choose: { projectId: id, objects: ['persons'] },
        }[name];
        expect(refusalOf(await ask(`sources.${name}`, input, headers))).toBe('FORBIDDEN');
      }
      okOf(await ask('sources.get', { projectId }, headers));
      okOf(await ask('sources.list', {}, headers));
    }
    expect(vendor.requests).toEqual([]);
    expect(await logOf(ws)).toEqual(before);
  });
});

describe('the limit an hour', () => {
  /** Calls of the import on the connection, as the gate records them. */
  const recordCalls = (connectionId: string, n: number, ago = '10 minutes') =>
    sql(
      ws,
      `insert into tenant.connector_calls
         (tenant_id, id, connection_id, source, method, host, path, duration_ms, at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'import', 'GET', 'h', '/', 1,
              now() - $4::interval
         from generate_series(1, $3::int)`,
      [connectionId, n, ago],
    );
  const LIMITED = 'VALIDATION projectId:rate_limited';

  it('limit: 60 recorded questions of the connection stop objects and choose, in every project of it', async () => {
    const vendor = await pipedrive();
    const [one, two] = [await projectOf(vendor), await projectOf(vendor)];
    await recordCalls(vendor.connectionId, 59);
    await recordCalls(vendor.connectionId, 200, '61 minutes');
    okOf(await ask('sources.objects', { projectId: one }));
    await recordCalls(vendor.connectionId, 1);
    expect(refusalOf(await ask('sources.objects', { projectId: one }))).toBe(LIMITED);
    const choice = { projectId: two, objects: ['persons'] };
    expect(refusalOf(await ask('sources.choose', choice))).toBe(LIMITED);
    expect(vendor.requests).toEqual([]);
    // Another connection has an hour of its own.
    const other = await pipedrive();
    okOf(await ask('sources.objects', { projectId: await projectOf(other) }));
  });

  it('limit: a question that may take two calls counts as one', async () => {
    const vendor = await sheets();
    expect(vendor.source.pace.maxCalls).toBe(2);
    const projectId = await projectOf(vendor);
    const input = { projectId, params: { spreadsheets: [SPREADSHEET_A] } };
    await recordCalls(vendor.connectionId, 100);
    okOf(await ask('sources.objects', input));
    await recordCalls(vendor.connectionId, 20);
    expect(refusalOf(await ask('sources.objects', input))).toBe(LIMITED);
  });

  it('limit: the calls of a run are not the person’s', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const runId = await runWith(await projectOf(vendor), 'done');
    await recordCalls(vendor.connectionId, 500);
    okOf(await ask('sources.objects', { projectId }));
    await sql(
      ws,
      `update tenant.intake_runs
          set created_at = now() - interval '2 hours', started_at = now() - interval '2 hours',
              progress_at = now() - interval '61 minutes'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    expect(refusalOf(await ask('sources.objects', { projectId }))).toBe(LIMITED);
  });

  it('limit: questions that left no record count too', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    // This source knows its objects without a call.
    const replies: string[] = [];
    for (let i = 0; i < 61; i += 1) {
      replies.push(refusalOf(await ask('sources.objects', { projectId })));
    }
    expect(replies.slice(0, 60).every((reply) => reply === 'answered')).toBe(true);
    expect(replies.at(-1)).toBe(LIMITED);
  });
});

describe('while the connection is read', () => {
  it('busy: a run of another project at work refuses objects and choose; one that is paused, queued or without its turn does not', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    const choice = { projectId, objects: ['persons'] };
    for (const [state, claimedAt] of [
      ['paused', T1],
      ['queued', T1],
      ['running', null],
    ] as const) {
      await runWith(await projectOf(vendor), state, readState({ claimedAt }));
      okOf(await ask('sources.objects', { projectId }));
    }
    okOf(await ask('sources.choose', choice));
    const asked = vendor.requests.length;
    const reads = await projectOf(vendor);
    await runWith(reads, 'running', readState());
    expect(refusalOf(await ask('sources.objects', { projectId }))).toBe('CONFLICT connection_busy');
    expect(refusalOf(await ask('sources.choose', choice))).toBe('CONFLICT connection_busy');
    // Its own project says so by another name.
    expect(refusalOf(await ask('sources.objects', { projectId: reads }))).toBe(
      'CONFLICT run_active',
    );
    expect(vendor.requests).toHaveLength(asked);
  });
});

describe('the start of a collect by a person without the right', () => {
  /** A connected project of the sales person, who had the right when it was made. */
  async function theirs() {
    const projectId = await projectOf(await pipedrive());
    await sql(
      ws,
      `update tenant.intake_projects set owner_user_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, ws.members.sales.userId],
    );
    return projectId;
  }
  const start = (projectId: string) =>
    call(ws, ws.members.sales.session, 'intake.collect.start', { projectId });
  const everything = (projectId: string) =>
    sql(
      ws,
      `select to_jsonb(p) as project,
              (select jsonb_agg(to_jsonb(r) order by r.id) from tenant.intake_runs r
                where r.tenant_id = p.tenant_id and r.project_id = p.id) as runs
         from tenant.intake_projects p where p.tenant_id = $1::uuid and p.id = $2::uuid`,
      [projectId],
    );

  it('CW42: a new run is FORBIDDEN and none is made', async () => {
    const projectId = await theirs();
    const before = [await everything(projectId), await logOf(ws, projectId)];
    expect(refusalOf(await start(projectId))).toBe('FORBIDDEN');
    expect([await everything(projectId), await logOf(ws, projectId)]).toEqual(before);
  });

  it('CW42: a paused run stays paused, at its place', async () => {
    const projectId = await theirs();
    await runWith(projectId, 'paused', readState());
    const before = [await everything(projectId), await logOf(ws, projectId)];
    expect(refusalOf(await start(projectId))).toBe('FORBIDDEN');
    expect([await everything(projectId), await logOf(ws, projectId)]).toEqual(before);
  });

  it('CW42: an unknown project is NOT_FOUND first, and one of files needs no right', async () => {
    expect(refusalOf(await start(newId()))).toBe('NOT_FOUND');
    const me = ws.members.sales.session;
    const { projectId } = okOf(await call(ws, me, 'intake.projects.create', { name: 'Files' }));
    expect(refusalOf(await start(projectId))).toBe('CONFLICT nothing_to_collect');
  });

  it('CW42: with the right the same project starts', async () => {
    const projectId = await projectOf(await pipedrive());
    expect(okOf(await ask('collect.start', { projectId }))).toEqual({ runId: expect.any(String) });
  });
});

describe('the account of a project is set once', () => {
  const OTHER = 'CONFLICT other_account';
  const choose = (projectId: string) =>
    ask('sources.choose', { projectId, objects: ['persons'] }).then(refusalOf);

  it('CW43: another id than the one saved is refused, and the first stays', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    expect(await choose(projectId)).toBe('answered');
    const before = await configOf(projectId);
    vendor.fault = named(42, 'Another company');
    expect(await choose(projectId)).toBe(OTHER);
    expect(await configOf(projectId)).toEqual(before);
    // The same company under a new name.
    vendor.fault = named(7001234, 'Renamed');
    expect(await choose(projectId)).toBe('answered');
    expect(await configOf(projectId)).toMatchObject({
      account: { id: '7001234', label: 'Renamed' },
    });
  });

  it('CW43: no id where one is saved is refused', async () => {
    const vendor = await sheets();
    const projectId = await projectOf(vendor);
    await saveAccount(projectId, { id: '1', label: 'Known' });
    const params = { spreadsheets: [SPREADSHEET_A] };
    const input = { projectId, objects: [`${SPREADSHEET_A}:0`], params };
    expect(refusalOf(await ask('sources.choose', input))).toBe(OTHER);
    expect(await configOf(projectId)).toMatchObject({ account: { id: '1' }, objects: [] });
  });

  it('CW43: from none to one while nothing was read', async () => {
    const vendor = await pipedrive();
    const projectId = await projectOf(vendor);
    await saveAccount(projectId, { id: null, label: null });
    expect(await choose(projectId)).toBe('answered');
    expect(await configOf(projectId)).toMatchObject({ account: pipedriveFake.account });
  });

  it('CW43: from none to one with a staged row or a link is refused, whether one was asked for before or not', async () => {
    const vendor = await pipedrive();
    const link = (projectId: string) =>
      sql(
        ws,
        `insert into tenant.intake_links (tenant_id, project_id, source_object, source_key,
           type_id, record_id, record_version, run_id)
         values ($1::uuid, $2::uuid, 'persons', '1', $3::uuid, $3::uuid, 1, $3::uuid)`,
        [projectId, newId()],
      );
    for (const leave of [stageRow, link]) {
      for (const asked of [true, false]) {
        const projectId = await projectOf(vendor);
        if (asked) await saveAccount(projectId, { id: null, label: null });
        await leave(projectId);
        const before = await configOf(projectId);
        expect(await choose(projectId)).toBe(OTHER);
        expect(await configOf(projectId)).toEqual(before);
      }
    }
  });
});
