// Who uses a connection (step TIMPDWS03; design part 40, D17): `connectionUses` over the
// published configuration and the open draft, open workflow runs, the scheduling link and inbox
// channels; the registry; the catalog test that fails for a table with a `connection_id` nobody
// registered; and `connections.remove`, which keeps removing whatever uses a connection.
import { join } from 'node:path';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigObject,
  type DraftOp,
  effectiveConfig,
  type Pin,
} from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  loadConfigInput,
  resetLoaderCaches,
} from '@erp/config/server';
import { commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import {
  configUse,
  connectionUses,
  defineConnectionUse,
  readConnection,
  tableUse,
} from '../../src/connectors/index.ts';
import {
  CONNECTION_USE_EXCEPTIONS,
  connectionUseTables,
  removeConnectionUseForTests,
  unregisteredConnectionTables,
} from '../../src/connectors/uses.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, DEAL } from '../procedures/support.ts';
import { addCalendlyConnection } from '../schedule/calendly-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'connection-uses-test' };
const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;
const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
let pin: Pin;

beforeAll(async () => {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  pin = { templateId: crm.id, version: seeded.version };
});

const step = (connectionId: string, path = '/things', next?: string, id = newId()) => ({
  id,
  type: 'callConnector',
  connectionId,
  operation: 'request',
  input: { method: { formula: '"GET"' }, path: { en: path } },
  ...(next === undefined ? {} : { next }),
});
const bodyOf = (steps: ReturnType<typeof step>[], name = 'Call it', enabled = true) => ({
  name: { en: name },
  enabled,
  start: steps[0]?.id,
  trigger: { kind: 'button', typeId: DEAL },
  runAs: { kind: 'trigger' },
  steps,
});
const workflow = (body: unknown, id = newId()) =>
  ({ id, kind: 'workflow', key: unique('x_wf_'), rev: 1, body }) as ConfigObject;
/** An operation that adds the object to the draft, which gives it its revision. */
const add = ({ rev: _rev, ...object }: ConfigObject & { rev?: number }) =>
  ({ op: 'add', object }) as DraftOp;
/** A workflow that names the connection in one step. */
const using = (connectionId: string) => workflow(bodyOf([step(connectionId)]));

/** A new tenant with the CRM template and these objects published as version 1. */
async function workspace(objects: ConfigObject[] = [], storage: 1 | 2 = 1): Promise<TenantDb> {
  const tenant = await seedTenant({
    subdomain: unique('uses'),
    plan: 'standard',
    users: [`${unique('o')}@uses.test`],
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    storage,
    pins: [pin],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects },
  });
  return db;
}

async function draft(db: TenantDb, ops: DraftOp[]): Promise<void> {
  const view = await getDraft(db);
  await applyDraftOps(db, actor, { expectedRev: view?.rev ?? 0, ops });
}

/** One write of a test, past the stores. */
function plant<T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: { ...actor, requestId: newId() },
    action: 'usestest.plant',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'usestest.noise', payload: {} }],
  });
}

const usesOf = (db: TenantDb, connectionId: string) => connectionUses({ db }, connectionId);
const workflows = (count: number) => [{ kind: 'workflow', count }];

async function addChannel(db: TenantDb, connectionId: string, status = 'active'): Promise<string> {
  const name = unique('Planted channel ');
  await plant(db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, external_id, connection_id, status)
       values ($1::uuid, $2::uuid, 'test', $3, $4, $5::uuid, $6)`,
      [tx.tenantId, newId(), name, unique('account-'), connectionId, status],
    ),
  );
  return name;
}

async function addScheduleLink(db: TenantDb, connectionId: string): Promise<void> {
  await plant(db, (tx) =>
    tx.query(
      `insert into tenant.schedule_calendly (tenant_id, connection_id, route_key, signing_box)
       values ($1::uuid, $2::uuid, $3, '{}'::jsonb)`,
      [tx.tenantId, connectionId, 'k'.repeat(43)],
    ),
  );
}

/** A run in `status` of its own stored definition of the workflow. */
async function addRun(db: TenantDb, workflowId: string, body: unknown, status: string) {
  const hash = unique('hash-');
  await plant(db, async (tx) => {
    await tx.query(
      `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
       values ($1::uuid, $2::uuid, $3, $4::jsonb)`,
      [tx.tenantId, workflowId, hash, JSON.stringify(body)],
    );
    await tx.query(
      `insert into tenant.workflow_runs
         (tenant_id, id, workflow_id, def_hash, config_version, trigger_kind, trigger_key,
          principal_kind, principal_role_id, status)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 1, 'button', $5, 'role', $6::uuid, $7)`,
      [tx.tenantId, newId(), workflowId, hash, unique('t-'), newId(), status],
    );
  });
}

describe('workflows of the configuration', () => {
  it('U-01 counts a published workflow', async () => {
    const conn = newId();
    const db = await workspace([using(conn)]);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-01 configUse hands the connection its key here, null when it has no row', async () => {
    const seen: (string | null)[] = [];
    const use = configUse('workflow', (_body, connection) => {
      seen.push(connection.key);
      return false;
    });
    const db = await workspace([using(newId())]);
    const conn = await addCalendlyConnection(db, actor);
    const row = await readConnection(db, conn);
    expect(await use.count({ db }, conn)).toBe(0);
    expect(row?.key).toMatch(/^cal_/);
    expect(new Set(seen)).toEqual(new Set([row?.key]));
    seen.length = 0;
    await use.count({ db }, newId());
    expect(new Set(seen)).toEqual(new Set([null]));
  });

  it('U-02 counts a workflow that is only in the draft', async () => {
    const conn = newId();
    const db = await workspace();
    expect(await usesOf(db, conn)).toEqual([]);
    await draft(db, [add(using(conn))]);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-03 counts a workflow in the published version and the draft once', async () => {
    const conn = newId();
    const published = using(conn);
    const db = await workspace([published]);
    await draft(db, [
      { op: 'update', id: published.id, body: bodyOf([step(conn)], 'Renamed') } as DraftOp,
    ]);
    expect((await getDraft(db))?.open).toBe(true);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-04 counts a disabled workflow', async () => {
    const conn = newId();
    const db = await workspace([workflow(bodyOf([step(conn)], 'Off', false))]);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-05 counts a workflow removed in the draft and still published', async () => {
    const conn = newId();
    const published = using(conn);
    const db = await workspace([published]);
    await draft(db, [{ op: 'remove', id: published.id }]);
    const view = await getDraft(db);
    expect(view?.doc.objects.some((o) => o.id === published.id && o.removed !== true)).toBe(false);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-06 counts a workflow that names it in two steps once', async () => {
    const conn = newId();
    const second = step(conn, '/two');
    const first = step(conn, '/one', second.id);
    const db = await workspace([workflow(bodyOf([first, second]))]);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-07 does not count the id in a text of a valid body', async () => {
    const conn = newId();
    const other = newId();
    const db = await workspace([
      workflow(bodyOf([step(other, `/things/${conn}`)], `Sends ${conn}`)),
    ]);
    expect(await usesOf(db, other)).toEqual(workflows(1));
    expect(await usesOf(db, conn)).toEqual([]);
  });
});

/** A workflow entry the loader refuses; it names the connection in upper case. */
const broken = (connectionId: string, id = newId()) =>
  workflow({ ...bodyOf([step(connectionId.toUpperCase())]), broken: true }, id);

/** Publishes, past the store, a version 2 that holds these entries (null: the object is gone). */
async function plantVersion(
  db: TenantDb,
  storage: 1 | 2,
  entries: { id: string; entry: unknown }[],
  from = 2,
  pins: Pin[] = [pin],
  format: number = CONFIG_SCHEMA_VERSION,
): Promise<void> {
  await plant(db, async (tx) => {
    const doc =
      storage === 2
        ? { schemaVersion: 2, stored: 'rows' }
        : {
            schemaVersion: format,
            objects: entries.flatMap((e) => (e.entry === null ? [] : [e.entry])),
          };
    await tx.query(
      `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
       values ($1::uuid, $2, $3::jsonb, $4::jsonb, 'publish')`,
      [tx.tenantId, from, JSON.stringify(doc), JSON.stringify(pins)],
    );
    if (storage === 2) await plantRevs(tx, from, entries, format);
    await tx.query(
      `update tenant.config_state set published_version = $2 where tenant_id = $1::uuid`,
      [tx.tenantId, from],
    );
  });
}

async function plantRevs(
  tx: TenantWriteTx,
  version: number,
  entries: { id: string; entry: unknown }[],
  format: number = CONFIG_SCHEMA_VERSION,
): Promise<void> {
  for (const { id, entry } of entries) {
    await tx.query(
      `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
       values ($1::uuid, $2::uuid, $3, $4, $5::jsonb)`,
      [tx.tenantId, id, version, format, entry === null ? null : JSON.stringify(entry)],
    );
  }
}

/** Opens, past the store, a draft on version 1 that holds these objects besides `base`. */
async function plantDraft(
  db: TenantDb,
  storage: 1 | 2,
  base: ConfigObject[],
  objects: ConfigObject[],
  pins: Pin[] = [pin],
  format: number = CONFIG_SCHEMA_VERSION,
): Promise<void> {
  await plant(db, async (tx) => {
    const doc =
      storage === 2
        ? { schemaVersion: 2, stored: 'rows' }
        : { schemaVersion: format, objects: [...base, ...objects] };
    await tx.query(
      `update tenant.config_state
          set draft = $2::jsonb, draft_pins = $3::jsonb, draft_base_version = 1,
              draft_rev = draft_rev + 1, draft_updated_at = now()
        where tenant_id = $1::uuid`,
      [tx.tenantId, JSON.stringify(doc), JSON.stringify(pins)],
    );
    if (storage !== 2) return;
    for (const object of objects) {
      await tx.query(
        `insert into tenant.config_draft_entries (tenant_id, object_id, format, entry)
         values ($1::uuid, $2::uuid, $3, $4::jsonb)`,
        [tx.tenantId, object.id, format, JSON.stringify(object)],
      );
    }
  });
}

const entryOf = (object: ConfigObject) => ({ id: object.id, entry: object as unknown });

describe.each([1, 2] as const)('a broken configuration in storage %i', (storage) => {
  it('U-08 counts the broken published body that holds the id, and the good one', async () => {
    const conn = newId();
    const gone = using(conn);
    const db = await workspace([gone], storage);
    const tombstone = { id: newId(), kind: 'workflow', key: 'x_removed', rev: 2, removed: true };
    await plantVersion(db, storage, [
      { id: gone.id, entry: null },
      entryOf(broken(conn)),
      entryOf(using(conn)),
      entryOf(workflow(bodyOf([step(newId(), `/things/${conn}`)]))),
      { id: tombstone.id, entry: tombstone },
    ]);
    // A row of a version that is not published is not read.
    if (storage === 2) await plant(db, (tx) => plantRevs(tx, 3, [entryOf(using(conn))]));
    resetLoaderCaches();
    await expect(loadConfigInput(db.tenantId)).rejects.toBeInstanceOf(ConfigFormatError);
    expect(await usesOf(db, conn)).toEqual(workflows(2));
    expect(await usesOf(db, newId())).toEqual([]);
  });

  it('U-09 counts the broken body in the draft', async () => {
    const conn = newId();
    const published = using(conn);
    const db = await workspace([published], storage);
    const patched = {
      id: newId(),
      kind: 'workflow',
      key: 'x_patched',
      rev: 2,
      base: { templateId: pin.templateId, version: pin.version },
      patch: { '/steps': [step(conn)] },
    } as unknown as ConfigObject;
    await plantDraft(db, storage, [published], [broken(conn), patched]);
    const loaded = async () =>
      effectiveConfig(
        await loadConfigInput(db.tenantId, { preview: { stack: 'full', readOnly: true } }),
      );
    await expect(loaded()).rejects.toBeInstanceOf(ConfigFormatError);
    expect(await usesOf(db, conn)).toEqual(workflows(3));
  });

  it('U-09 reads the base version of a draft the published version has left', async () => {
    const conn = newId();
    const published = using(conn);
    const db = await workspace([published], storage);
    await plantVersion(db, storage, [{ id: published.id, entry: null }]);
    await plantDraft(db, storage, [published], [broken(newId())]);
    resetLoaderCaches();
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });
});

describe.each([1, 2] as const)('an entry of no known kind in storage %i', (storage) => {
  /** The entry as stored, with its kind missing or one this code does not know. */
  const unkinded = (connectionId: string, kind?: string) => {
    const { kind: _kind, ...rest } = using(connectionId);
    return { id: rest.id, entry: kind === undefined ? rest : { ...rest, kind } };
  };

  it('U-08 counts it where its text holds the id, published', async () => {
    const conn = newId();
    const db = await workspace([], storage);
    const page = newId();
    await plantVersion(db, storage, [
      unkinded(conn),
      unkinded(conn, 'x_of_later'),
      unkinded(newId()),
      // An object of another known kind stays none of the workflows, whatever its text says.
      { id: page, entry: { id: page, kind: 'page', key: 'x_page', rev: 1, body: { note: conn } } },
    ]);
    resetLoaderCaches();
    await expect(loadConfigInput(db.tenantId)).rejects.toBeInstanceOf(ConfigFormatError);
    expect(await usesOf(db, conn)).toEqual(workflows(2));
    expect(await usesOf(db, newId())).toEqual([]);
  });

  it('U-09 counts it where its text holds the id, in the draft', async () => {
    const conn = newId();
    const db = await workspace([], storage);
    const { id, entry } = unkinded(conn);
    await plantDraft(db, storage, [], [{ ...entry, id } as unknown as ConfigObject]);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });
});

describe('a patch that applies no more', () => {
  /** An override of a template workflow that the template does not have (any more). */
  const stale = (connectionId: string) => {
    const added = step(connectionId);
    return {
      id: newId(),
      kind: 'workflow',
      key: 'gone_workflow',
      rev: 2,
      base: { layer: pin.templateId, rev: 1 },
      patch: { set: { [`/steps/${added.id}`]: added } },
    } as unknown as ConfigObject;
  };
  const liveIds = async (db: TenantDb) =>
    effectiveConfig(
      await loadConfigInput(db.tenantId, { preview: { stack: 'full', readOnly: true } }),
    ).objects.map((o) => o.id);

  it('U-08 counts the published patch that names the connection, which the loader leaves out', async () => {
    const conn = newId();
    const db = await workspace([], 2);
    const patch = stale(conn);
    await plantVersion(db, 2, [entryOf(patch), entryOf(stale(newId()))]);
    resetLoaderCaches();
    expect(await liveIds(db)).not.toContain(patch.id);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
    expect(await usesOf(db, newId())).toEqual([]);
  });

  it('U-09 counts the patch in the draft that names the connection', async () => {
    const conn = newId();
    const db = await workspace([], 2);
    const patch = stale(conn);
    await plantDraft(db, 2, [], [patch, stale(newId())]);
    expect(await liveIds(db)).not.toContain(patch.id);
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });

  it('U-08 U-09 counts the patch whose object below is of another kind, published and in the draft', async () => {
    const page = crm.doc.objects.find((o) => o.kind === 'page');
    if (!page) throw new Error('the CRM template has no page');
    const conn = newId();
    const patch = { ...stale(conn), id: page.id } as ConfigObject;
    const published = await workspace([], 2);
    await plantVersion(published, 2, [entryOf(patch)]);
    resetLoaderCaches();
    const drafted = await workspace([], 2);
    await plantDraft(drafted, 2, [], [patch]);
    for (const db of [published, drafted]) {
      expect(await usesOf(db, conn)).toEqual(workflows(1));
      expect(await usesOf(db, newId())).toEqual([]);
    }
    // The page of the template stays live below it.
    expect(await liveIds(published)).toContain(page.id);
  });
});

describe('a configuration that cannot be read', () => {
  it('U-09 throws, and never answers it as no use', async () => {
    const db = await workspace([using(newId())]);
    await plant(db, async (tx) => {
      await tx.query(
        `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
         values ($1::uuid, 2, '{"schemaVersion":1}'::jsonb, $2::jsonb, 'publish')`,
        [tx.tenantId, JSON.stringify([pin])],
      );
      await tx.query(
        `update tenant.config_state set published_version = 2 where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
    });
    await expect(usesOf(db, newId())).rejects.toThrow(
      'a stored configuration document cannot be read',
    );
  });

  it('U-09 throws when the published version has no row, and not as "no configuration"', async () => {
    const conn = newId();
    const db = await workspace([using(conn)]);
    await plant(db, (tx) =>
      tx.query(`update tenant.config_state set published_version = 9 where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]),
    );
    await expect(usesOf(db, conn)).rejects.toThrow('a stored configuration version is missing');
  });
});

describe.each([1, 2] as const)('a format this build does not know, storage %i', (storage) => {
  // Of a later build: the data source names its connection in a member nobody here knows.
  const later = (key: string) => source({ ...sourceBodyOf('unused'), connection: { key } });

  it('U-29 throws for the published version, and never answers it as no use', async () => {
    const db = await workspace([], storage);
    const conn = await connection(db);
    await plantVersion(db, storage, [entryOf(later(conn.key))], 2, [pin], 99);
    resetLoaderCaches();
    await expect(usesOf(db, conn.id)).rejects.toBeInstanceOf(ConfigFormatError);
  });

  it('U-29 throws for the draft', async () => {
    const db = await workspace([], storage);
    const conn = await connection(db);
    await plantDraft(db, storage, [], [later(conn.key)], [pin], 99);
    await expect(usesOf(db, conn.id)).rejects.toBeInstanceOf(ConfigFormatError);
  });

  it('U-29 still counts a broken entry of format 1, which this build knows', async () => {
    const db = await workspace([], storage);
    const conn = await connection(db);
    const entry = entryOf(source(sourceBodyOf(conn.key, { broken: true })));
    await plantVersion(db, storage, [entry], 2, [pin], 1);
    resetLoaderCaches();
    expect(await usesOf(db, conn.id)).toEqual(sources(1));
  });
});

describe('stored rows and documents at the edge', () => {
  it('U-29 a row without an entry is of no format: the object is gone, whatever wrote it', async () => {
    const db = await workspace([], 2);
    const conn = await connection(db);
    await plantVersion(db, 2, [entryOf(source(sourceBodyOf(conn.key, { broken: true })))]);
    await plant(db, (tx) => plantRevs(tx, 2, [{ id: newId(), entry: null }], 99));
    resetLoaderCaches();
    expect(await usesOf(db, conn.id)).toEqual(sources(1));
  });

  it('U-09 throws for a document that is of both forms', async () => {
    const db = await workspace([], 2);
    const conn = await connection(db);
    await plant(db, async (tx) => {
      await tx.query(
        `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
         values ($1::uuid, 2, '{"schemaVersion":2,"stored":"rows","objects":[]}'::jsonb,
                 $2::jsonb, 'publish')`,
        [tx.tenantId, JSON.stringify([pin])],
      );
      await plantRevs(tx, 2, [entryOf(source(sourceBodyOf(conn.key)))]);
      await tx.query(
        `update tenant.config_state set published_version = 2 where tenant_id = $1::uuid`,
        [tx.tenantId],
      );
    });
    resetLoaderCaches();
    await expect(usesOf(db, conn.id)).rejects.toThrow(
      'a stored configuration document cannot be read',
    );
  });
});

describe('the other kinds', () => {
  it('U-10 counts the scheduling link', async () => {
    const conn = newId();
    const db = await workspace();
    await addScheduleLink(db, conn);
    expect(await usesOf(db, conn)).toEqual([{ kind: 'schedule', count: 1 }]);
  });

  it('U-10b counts the calendar meetings are written to', async () => {
    const conn = newId();
    const db = await workspace();
    await plant(db, (tx) =>
      tx.query(
        `insert into tenant.schedule_calendars (tenant_id, connection_id, provider)
         values ($1::uuid, $2::uuid, 'google_calendar')`,
        [tx.tenantId, conn],
      ),
    );
    expect(await usesOf(db, conn)).toEqual([{ kind: 'schedule_calendar', count: 1 }]);
  });

  it('U-11 counts every inbox channel, a disabled one too', async () => {
    const conn = newId();
    const db = await workspace();
    await addChannel(db, conn);
    await addChannel(db, conn, 'disabled');
    await addChannel(db, newId());
    expect(await usesOf(db, conn)).toEqual([{ kind: 'inbox', count: 2 }]);
  });

  it('TIMPS1 counts every import project that reads through it, a closed one too', async () => {
    const conn = newId();
    const db = await workspace();
    await plant(db, (tx) =>
      tx.query(
        `insert into tenant.intake_projects
           (tenant_id, id, name, owner_user_id, source_kind, connection_id, state)
         values ($1::uuid, $2::uuid, 'Planted', $5::uuid, 'connector', $6::uuid, 'open'),
                ($1::uuid, $3::uuid, 'Planted', $5::uuid, 'connector', $6::uuid, 'closed'),
                ($1::uuid, $4::uuid, 'Planted', $5::uuid, 'files', null, 'open')`,
        [tx.tenantId, newId(), newId(), newId(), newId(), conn],
      ),
    );
    expect(await usesOf(db, conn)).toEqual([{ kind: 'intake_project', count: 2 }]);
  });

  it('U-32 counts every posting channel, a paused one too, but no removed one', async () => {
    const conn = newId();
    const db = await workspace();
    const add = (connectionId: string, status: string) =>
      plant(db, (tx) =>
        tx.query(
          `insert into tenant.post_channels
             (tenant_id, id, network, external_id, name, connection_id, status)
           values ($1::uuid, $2::uuid, 'facebook', $3, 'Planted page', $4::uuid, $5)`,
          [tx.tenantId, newId(), unique('page-'), connectionId, status],
        ),
      );
    for (const status of ['active', 'paused', 'removed']) await add(conn, status);
    await add(newId(), 'active');
    expect(await usesOf(db, conn)).toEqual([{ kind: 'post_channel', count: 2 }]);
    const gone = newId();
    await add(gone, 'removed');
    expect(await usesOf(db, gone)).toEqual([]);
  });

  it('U-12 answers nothing for a connection nothing uses, without a configuration too', async () => {
    const db = await workspace([using(newId())]);
    await addChannel(db, newId());
    expect(await usesOf(db, newId())).toEqual([]);
    const bare = await seedTenant({
      subdomain: unique('usesbare'),
      plan: 'standard',
      users: [`${unique('o')}@uses.test`],
    });
    expect(await usesOf(getTenantDb(bare.tenantId), newId())).toEqual([]);
  });

  it('U-13 takes the id in upper case, and throws for no UUID', async () => {
    const conn = newId();
    const db = await workspace([using(conn)]);
    await addChannel(db, conn);
    expect(await usesOf(db, conn.toUpperCase())).toEqual([
      { kind: 'inbox', count: 1 },
      { kind: 'workflow', count: 1 },
    ]);
    for (const text of ['', 'not-a-uuid', `${conn} `, `${conn}' or 1=1 --`]) {
      await expect(usesOf(db, text)).rejects.toThrow(
        /^connectionUses: the connection id is no UUID$/,
      );
    }
  });
});

// ---------- what track T09F brought: data sources and import schedules ----------

const sourceBodyOf = (connectionKey: string, more: Record<string, unknown> = {}) => ({
  name: { en: 'Orders' },
  kind: 'connector',
  connectionKey,
  operation: 'request',
  input: { method: 'GET', path: '/orders' },
  params: [],
  rows: { format: 'json', pointer: '/orders' },
  columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' }],
  ...more,
});
const source = (body: unknown, id = newId()) =>
  ({ id, kind: 'data_source', key: unique('x_ds_'), rev: 1, body }) as ConfigObject;
const sources = (count: number) => [{ kind: 'data_source', count }];

/** A connection of the workspace: its id and the key it is named by. */
async function connection(db: TenantDb): Promise<{ id: string; key: string }> {
  const id = await addCalendlyConnection(db, actor);
  const row = await readConnection(db, id);
  if (!row) throw new Error('the connection was not added');
  return { id, key: row.key };
}

describe('data sources', () => {
  it('U-22 counts one by the key of its connection, published and in the draft once', async () => {
    const db = await workspace();
    const conn = await connection(db);
    const other = await connection(db);
    const one = source(sourceBodyOf(conn.key));
    const two = source(sourceBodyOf(conn.key));
    await draft(db, [add(one), add(two), add(source(sourceBodyOf(other.key)))]);
    expect(await usesOf(db, conn.id)).toEqual(sources(2));
    const view = await getDraft(db);
    await plantVersion(
      db,
      1,
      (view?.doc.objects ?? []).map((o) => entryOf(o as ConfigObject)),
    );
    resetLoaderCaches();
    expect(await usesOf(db, conn.id)).toEqual(sources(2));
    expect(await usesOf(db, other.id)).toEqual(sources(1));
  });

  it('U-22 does not count the key in the input of a valid body', async () => {
    const db = await workspace();
    const conn = await connection(db);
    const other = await connection(db);
    const input = { method: 'GET', path: `/orders/${conn.key}`, connectionKey: conn.key };
    await draft(db, [add(source(sourceBodyOf(other.key, { input })))]);
    expect(await usesOf(db, conn.id)).toEqual([]);
    expect(await usesOf(db, other.id)).toEqual(sources(1));
  });

  it('U-22 a connection without a key, or that is gone, is named by no data source', async () => {
    const db = await workspace([source(sourceBodyOf('left_behind'))]);
    expect(await usesOf(db, newId())).toEqual([]);
  });

  it('U-23 counts the stored patch that names the connection and applies no more', async () => {
    const db = await workspace([], 2);
    const conn = await connection(db);
    const other = await connection(db);
    const stale = (key: string) =>
      ({
        id: newId(),
        kind: 'data_source',
        key: 'gone_source',
        rev: 2,
        base: { layer: pin.templateId, rev: 1 },
        patch: { set: { '/connectionKey': key } },
      }) as unknown as ConfigObject;
    await plantVersion(db, 2, [entryOf(stale(conn.key)), entryOf(stale(other.key))]);
    resetLoaderCaches();
    expect(await usesOf(db, conn.id)).toEqual(sources(1));
  });

  it.each([1, 2] as const)('U-24 counts what the loader refuses, storage %i', async (storage) => {
    const db = await workspace([], storage);
    const conn = await connection(db);
    const other = await connection(db);
    const { kind: _kind, ...unkinded } = source(sourceBodyOf(conn.key));
    await plantVersion(db, storage, [
      // No kind; a kind of later; a broken body; the same of another connection.
      { id: unkinded.id, entry: unkinded },
      ...[source(sourceBodyOf(conn.key))].map((o) => ({
        id: o.id,
        entry: { ...o, kind: 'x_later' },
      })),
      entryOf(source(sourceBodyOf(conn.key, { broken: true }))),
      entryOf(source(sourceBodyOf(other.key, { broken: true }))),
    ]);
    resetLoaderCaches();
    await expect(loadConfigInput(db.tenantId)).rejects.toBeInstanceOf(ConfigFormatError);
    expect(await usesOf(db, conn.id)).toEqual(sources(3));
    expect(await usesOf(db, other.id)).toEqual(sources(1));
  });

  it('U-30 counts the connection a patch brings in, not the one it replaces', async () => {
    const db = await workspace([], 2);
    const before = await connection(db);
    const after = await connection(db);
    const below = source(sourceBodyOf(before.key));
    const templatePin = await publishTemplate([below]);
    const patch = {
      id: below.id,
      kind: below.kind,
      key: below.key,
      rev: 2,
      base: { layer: templatePin.templateId, rev: 1 },
      patch: { set: { '/connectionKey': after.key } },
    } as unknown as ConfigObject;
    await plantVersion(db, 2, [entryOf(patch)], 2, [templatePin]);
    resetLoaderCaches();
    // The loader reads it: the patch is in force.
    const live = effectiveConfig(await loadConfigInput(db.tenantId)).objects;
    expect(live.find((o) => o.id === below.id)?.body).toMatchObject({ connectionKey: after.key });
    expect(await usesOf(db, after.id)).toEqual(sources(1));
    expect(await usesOf(db, before.id)).toEqual([]);
  });

  it.each([1, 2] as const)('U-25 counts one of the template, storage %i', async (storage) => {
    const db = await workspace([], storage);
    const conn = await connection(db);
    const fromTemplate = [1, 2, 3].map(() => source(sourceBodyOf(conn.key)));
    const templatePin = await publishTemplate(fromTemplate);
    await plantVersion(db, storage, [], 2, [templatePin]);
    resetLoaderCaches();
    expect(await usesOf(db, conn.id)).toEqual(sources(3));
    // The loader refuses the next version for an entry that has nothing to do with it; the tenant
    // removed the first object there, gave the second another connection and patched the third,
    // which leaves its connection as it is.
    const [first, second, third] = fromTemplate;
    if (!first || !second || !third) throw new Error('no objects');
    await plantVersion(
      db,
      storage,
      [
        { id: first.id, entry: { ...first, body: undefined, removed: true } },
        { id: second.id, entry: source(sourceBodyOf('another_key'), second.id) },
        {
          id: third.id,
          entry: {
            id: third.id,
            kind: third.kind,
            key: third.key,
            rev: 2,
            base: { layer: templatePin.templateId, rev: 1 },
            patch: { set: { '/cacheSeconds': 60 } },
          },
        },
        entryOf(broken(newId())),
      ],
      3,
      [templatePin],
    );
    resetLoaderCaches();
    await expect(loadConfigInput(db.tenantId)).rejects.toBeInstanceOf(ConfigFormatError);
    expect(await usesOf(db, conn.id)).toEqual(sources(1));
  });
});

describe('a template that only the draft lies on, or that is gone', () => {
  it.each([1, 2] as const)('U-27 counts one of a refused draft, storage %i', async (storage) => {
    const db = await workspace([], storage);
    const conn = await connection(db);
    const templatePin = await publishTemplate([source(sourceBodyOf(conn.key))]);
    await plantDraft(db, storage, [], [broken(newId())], [templatePin]);
    expect(await usesOf(db, conn.id)).toEqual(sources(1));
  });

  it('U-28 throws when the template version is missing, and never answers it as no use', async () => {
    const db = await workspace();
    const conn = await connection(db);
    await plantVersion(db, 1, [], 2, [{ templateId: newId(), version: 1 }]);
    resetLoaderCaches();
    await expect(usesOf(db, conn.id)).rejects.toThrow('is missing');
  });
});

/** Publishes a template of its own: the CRM objects and these. */
async function publishTemplate(objects: ConfigObject[]): Promise<Pin> {
  const templateId = newId();
  await withConn('admin', 'platform', async (c) => {
    const key = unique('uses');
    await c.query('insert into platform.templates (id, key, name) values ($1::uuid, $2, $3)', [
      templateId,
      key,
      key,
    ]);
    await c.query(
      `insert into platform.template_versions (template_id, version, status, doc, published_at)
       values ($1::uuid, 1, 'published', $2::jsonb, now())`,
      [templateId, JSON.stringify({ ...crm.doc, objects: [...crm.doc.objects, ...objects] })],
    );
  });
  return { templateId, version: 1 };
}

describe('import schedules', () => {
  it('U-26 counts each of the connection, a paused one too', async () => {
    const conn = newId();
    const db = await workspace();
    await addImportSchedule(db, conn);
    await addImportSchedule(db, conn, 'paused');
    await addImportSchedule(db, newId());
    expect(await usesOf(db, conn)).toEqual([{ kind: 'import_schedule', count: 2 }]);
  });
});

async function addImportSchedule(db: TenantDb, connectionId: string, status = 'active') {
  await plant(db, (tx) =>
    tx.query(
      `insert into tenant.import_schedules
         (tenant_id, id, name, connection_id, connection_pin, operation, rows, mapping, type_id,
          schedule, owner_user_id, status)
       values ($1::uuid, $2::uuid, 'Nightly orders', $3::uuid, 'pin', 'request', '{}'::jsonb,
          '[{}]'::jsonb, $4::uuid, '{}'::jsonb, $5::uuid, $6)`,
      [tx.tenantId, newId(), connectionId, DEAL, newId(), status],
    ),
  );
}

describe('the registry', () => {
  it('U-14 refuses a kind twice and keeps the first registration', async () => {
    const db = await workspace();
    defineConnectionUse({ kind: 'test_twice', count: async () => 1 });
    try {
      expect(() => defineConnectionUse({ kind: 'test_twice', count: async () => 9 })).toThrow(
        TypeError,
      );
      expect(await usesOf(db, newId())).toEqual([{ kind: 'test_twice', count: 1 }]);
    } finally {
      removeConnectionUseForTests('test_twice');
    }
    for (const kind of ['workflow', 'schedule', 'inbox']) {
      expect(() => defineConnectionUse({ kind, count: async () => 0 })).toThrow(TypeError);
    }
    for (const table of ['a b', 'x;drop table y', 'Tenant', 'a.b', '']) {
      expect(() => tableUse('test_table', table)).toThrow(TypeError);
    }
  });

  it.each([Number.NaN, undefined, null, -1, 1.5, Number.POSITIVE_INFINITY, '3', 'planted'])(
    'U-31 throws for a count of %s, naming the kind and not the value',
    async (value) => {
      const db = await workspace();
      defineConnectionUse({ kind: 'test_miscounts', count: async () => value as number });
      try {
        await expect(usesOf(db, newId())).rejects.toThrow(
          /^connectionUses: the kind test_miscounts gave no count$/,
        );
      } finally {
        removeConnectionUseForTests('test_miscounts');
      }
    },
  );

  it('U-15 answers kinds and numbers and nothing else', async () => {
    const conn = newId();
    const id = newId();
    const stepId = newId();
    const name = unique('Planted workflow ');
    const published = workflow(bodyOf([step(conn, '/planted-path', undefined, stepId)], name), id);
    const db = await workspace([published]);
    const channel = await addChannel(db, conn);
    await addScheduleLink(db, conn);
    const found = await usesOf(db, conn);
    expect(found).toEqual([
      { kind: 'inbox', count: 1 },
      { kind: 'schedule', count: 1 },
      { kind: 'workflow', count: 1 },
    ]);
    for (const item of found) expect(Object.keys(item).sort()).toEqual(['count', 'kind']);
    const text = JSON.stringify(found);
    for (const planted of [conn, id, stepId, name, channel, 'planted-path', published.key]) {
      expect(text).not.toContain(planted);
    }
  });
});

const WITH_CONNECTION_ID = `
  select distinct c.relname::text as name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
     and a.attnum > 0 and not a.attisdropped and a.attname like '%connection\\_id'
   order by 1`;

describe('no table with a connection id is forgotten', () => {
  for (const db of tenantDatabases()) {
    it(`U-16 every one of database ${db.id} is registered or an exception`, async () => {
      const rows = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(WITH_CONNECTION_ID),
      );
      const names = rows.map((r) => r.name);
      expect(unregisteredConnectionTables(names), db.id).toEqual([]);
      // Each exception, and each table registered, is such a table.
      expect(names, db.id).toEqual(expect.arrayContaining([...CONNECTION_USE_EXCEPTIONS]));
      expect(names, db.id).toEqual(expect.arrayContaining(connectionUseTables()));
      expect(connectionUseTables()).toEqual(
        expect.arrayContaining(['inbox_channels', 'schedule_calendly', 'schedule_calendars']),
      );
    });
  }

  it('U-17 names a table that is neither registered nor an exception', () => {
    const tables = ['connector_calls', 'inbox_channels', 'invented_links', 'integration_oauth'];
    expect(unregisteredConnectionTables(tables)).toEqual(['invented_links']);
    defineConnectionUse(tableUse('test_invented', 'invented_links'));
    try {
      expect(unregisteredConnectionTables(tables)).toEqual([]);
    } finally {
      removeConnectionUseForTests('test_invented');
    }
    expect(unregisteredConnectionTables(tables)).toEqual(['invented_links']);
  });
});

describe('connections.remove', () => {
  it('U-18 still removes a connection that is in use', async () => {
    const app = testApp();
    const ws = await crmWorkspace('standard');
    await overrideFeatures(ws.tenantId, { 'connectors.core': true, 'connectors.calendly': true });
    const conn = await addCalendlyConnection(ws.db, actor);
    const view = await getDraft(ws.db);
    await applyDraftOps(ws.db, actor, {
      expectedRev: view?.rev ?? 0,
      ops: [add(using(conn))],
    });
    await addChannel(ws.db, conn);
    const before = await usesOf(ws.db, conn);
    expect(before).toEqual([
      { kind: 'inbox', count: 1 },
      { kind: 'workflow', count: 1 },
    ]);
    const res = await answer(
      app.as(ws.members.admin.session, ws.host).call('connections.remove', { id: conn }),
    );
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect(await readConnection(ws.db, conn)).toBeNull();
    // What named it still names it: nothing was changed but the connection.
    expect(await usesOf(ws.db, conn)).toEqual(before);
  });
});

describe('open runs', () => {
  /** A workflow published, then removed from the configuration, with a run of it in `status`. */
  async function removedWithRun(status: string) {
    const conn = newId();
    const published = using(conn);
    const db = await workspace([published]);
    await commitVersion(db, actor, {
      source: 'upgrade',
      expectedVersion: 1,
      pins: [pin],
      doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
    });
    expect(await usesOf(db, conn)).toEqual([]);
    await addRun(db, published.id, published.body, status);
    return { db, conn };
  }

  it.each(['running', 'waiting', 'paused'])(
    'U-19 counts a removed workflow with a %s run',
    async (status) => {
      const { db, conn } = await removedWithRun(status);
      expect(await usesOf(db, conn)).toEqual(workflows(1));
    },
  );

  it.each(['done', 'failed', 'cancelled'])(
    'U-20 does not count a removed workflow whose run is %s',
    async (status) => {
      const { db, conn } = await removedWithRun(status);
      expect(await usesOf(db, conn)).toEqual([]);
    },
  );

  it('U-21 counts a workflow published and with two open runs once', async () => {
    const conn = newId();
    const published = using(conn);
    const db = await workspace([published]);
    await addRun(db, published.id, bodyOf([step(conn, '/older')]), 'running');
    await addRun(db, published.id, bodyOf([step(conn, '/oldest')]), 'waiting');
    expect(await usesOf(db, conn)).toEqual(workflows(1));
  });
});
