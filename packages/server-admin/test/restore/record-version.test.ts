// A tenant restore and the versions of its records (need A12-54-3; orders 313 and 319). A client
// that saves sends the version it read (`expectedVersion`), and the record store refuses the save
// when the record moved on. That holds only when a version never comes back with other content: a
// form or a phone may hold a version it read before a restore, or between a restore and its undo.
// The writes go through the real record store, the restore through the real engine and its swap:
// - B, never restored: the control, where the stale save is refused;
// - A: restored to a point its record was at version N, changed there by somebody else, then
//   saved by the client with the version N+1 it read before the restore;
// - U: restored in the same way, then the restore undone (a second restore, to a point after the
//   last change before the first), then saved with the version read between the two;
// - D: its record was deleted since the point, so the restore brings it back;
// - L: its record is only live (made after the point): the restore removes it, the undo brings it
//   back;
// - E: restored to the point, then to a time before its first record, then to the point again. The
//   table is empty before the last swap, so only the entries of the earlier ones know the version;
// - F: the stale save touches another field than the change it missed. Such a save is merged
//   without a restore (the control) and refused after one: what it was based on is gone;
// - W: a write is under way when the swap begins; its version counts too;
// - G: rows the product deletes for good (a schedule of imports, a project of the intake, a section
//   of the playbook, a website source, a member's own layout, a page somebody made for themselves),
//   which leave no version in their table: they come back above it too.
// - S: settings rows with a fixed key, made after the point, which the restore takes away and
//   somebody makes again; and a website source whose removal named no version.
// Three captures (tag `admin-restore-record-version`), dropped in `afterAll`.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange, getTenantDb, personalUser, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import {
  ConflictError,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  setRecordOwner,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeRegistration } from '../../../server/src/finance/registrations.ts';
import { taxSettingsIn, writeTaxSettings } from '../../../server/src/finance/tax-settings.ts';
import { removeSchedule } from '../../../server/src/import-schedules/store.ts';
import { removeProject } from '../../../server/src/intake/store.ts';
import { InvoicingConflict } from '../../../server/src/invoicing/errors.ts';
import {
  invoicingSettingsOf,
  setInvoicingSettings,
} from '../../../server/src/invoicing/settings.ts';
import { runIntakeSweep } from '../../../server/src/jobs/intake-sweep.ts';
import { KnowledgeConflictError } from '../../../server/src/knowledge/errors.ts';
import { resetOverride } from '../../../server/src/knowledge/playbooks.ts';
import { readProfile, saveProfile } from '../../../server/src/knowledge/profile.ts';
import { removeSource } from '../../../server/src/knowledge/sources.ts';
import { dropLayouts, writeLayout } from '../../../server/src/personal/layouts.ts';
import { removeOwnPage } from '../../../server/src/personal/pages.ts';
import {
  readScheduleSettings,
  ScheduleSettingsConflictError,
  setScheduleSettings,
} from '../../../server/src/schedule/settings.ts';
import { SettingConflictError } from '../../../server/src/settings-module/errors.ts';
import { readTenantValues, setTenantValue } from '../../../server/src/settings-module/store.ts';
import { contextOf } from '../../../server/test/files/jobs-support.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { APPLIED_ACTION, RUN_OBJECT } from '../../src/restore/swap.ts';
import {
  EMPTY_FORMS,
  HARMLESS_KEYS,
  liveVersions,
  loggedVersions,
  REMOVALS,
  versionedTables,
} from '../../src/restore/versions.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, backendOf, onTenant, VERSIONED, waiterOf } from './swap-support.ts';

const kit = restoreKit('admin-restore-record-version');
const HOOK_MS = 120_000;
/** A case with a dry and a real run (a snapshot of copies each), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;

const schema = sampleSchema();
const type = schema.types.find((t) => t.key === 'sample_json') as (typeof schema.types)[number];
const TEXT = type.fields.find((f) => f.key === 'text')?.id as string;
const EMAIL = type.fields.find((f) => f.key === 'email')?.id as string;

let staff: RestoreStaff;
/** A time before any record, the point of the first restore (version N) and of its undo (N+2). */
let emptyPoint: Date;
let point: Date;
let undoPoint: Date;

let ahead = 0;
const engine = (): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs: 20_000,
  };
};

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}

/** Restores the tenant to `at`: a dry run, then the real one, which swapped the rows once. */
async function restoreTo(tenant: RestoreTestTenant, at: Date): Promise<Record<string, number>> {
  const dry = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: 'record version test' },
    staff.actor(),
    { source: kit.source },
  );
  await runToEnd(dry.runId);
  const real = await requestRun(
    {
      previewRunId: dry.runId,
      confirmSubdomain: tenant.subdomain,
      confirmAccessChanges: true,
      confirmDeleted: true,
    },
    staff.actor(),
    { source: kit.source },
  );
  await runToEnd(real.runId);
  const applied = await appliedEntries(tenant.tenantId, real.runId);
  expect(applied).toHaveLength(1);
  return (applied[0] as { versions: Record<string, number> }).versions;
}

/** What a reader sees of a record: its version and its text. */
interface Seen {
  version: number;
  text: unknown;
}
const seenOf = (row: RecordRow | null): Seen => {
  if (row === null) throw new Error('the record is gone');
  return { version: row.version, text: row.values[TEXT] };
};

/** One tenant, its record and two people who write it, each with a record store of their own. */
interface Case {
  tenant: RestoreTestTenant;
  id: string;
  /** The record as `client` reads it now. */
  read(): Promise<Seen>;
  /** Somebody else reads the record and saves `text` at once. */
  change(text: string): Promise<Seen>;
  /** The client saves `text` (or another field) with a version it read earlier. */
  save(
    text: string,
    expectedVersion: number,
    field?: string,
  ): Promise<'accepted' | 'conflict' | 'gone'>;
  /** The client gives the record to its owner again, with a version it read earlier. */
  handOver(expectedVersion: number): Promise<number | 'conflict'>;
  /** Somebody else deletes the record. */
  remove(): Promise<void>;
}

/** The version the entry of a swap names for the table the tenant's records live in. */
async function givenTo(c: Case, versions: Record<string, number>): Promise<number> {
  const layout = await getTenantDb(c.tenant.tenantId).read(async (tx) => tx.storage.records);
  return Number(versions[layout === 'split' ? 'records_v2' : 'records']);
}

async function caseOf(tenant: RestoreTestTenant): Promise<Case> {
  const storeOf = (): RecordStore =>
    createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: tenant.ownerId, staffId: null, requestId: newId() },
    });
  const [client, other] = [storeOf(), storeOf()];
  const { id } = await other.create(type.id, { values: { [TEXT]: 'created' } });
  return {
    tenant,
    id,
    read: async () => seenOf(await client.get(type.id, id)),
    change: async (text) => {
      const { version } = seenOf(await other.get(type.id, id));
      return seenOf(
        await other.update(type.id, id, { expectedVersion: version, values: { [TEXT]: text } }),
      );
    },
    save: async (text, expectedVersion, field = TEXT) => {
      try {
        await client.update(type.id, id, { expectedVersion, values: { [field]: text } });
        return 'accepted';
      } catch (error) {
        if (error instanceof ConflictError) return 'conflict';
        if (error instanceof NotFoundError) return 'gone';
        throw error;
      }
    },
    handOver: async (expectedVersion) => {
      try {
        const row = await setRecordOwner(
          {
            db: getTenantDb(tenant.tenantId),
            schema,
            policy: systemPolicy(),
            actor: { userId: tenant.ownerId, staffId: null, requestId: newId() },
          },
          type.id,
          id,
          { expectedVersion, ownerId: tenant.ownerId },
        );
        return row.version;
      } catch (error) {
        if (error instanceof ConflictError) return 'conflict';
        throw error;
      }
    },
    remove: async () => {
      const { version } = seenOf(await other.get(type.id, id));
      await other.remove(type.id, id, { expectedVersion: version });
    },
  };
}

let a: Case;
let b: Case;
let u: Case;
let d: Case;
let l: Case;
let e: Case;
let f: Case;
let w: Case;
let g: RestoreTestTenant;
let s: RestoreTestTenant;
const oldSource = newId();
/** A legal entity S has at the point. */
const entityOfS = newId();
const [scheduleId, sourceId, registrationId, entityOfG] = [newId(), newId(), newId(), newId()];
const projectId = newId();
const pageId = newId();
/**
 * Who made the page; not the owner, who arranged the menu. Both write `personal.changed`, and the entries
 * that name no version are counted by member (`loggedVersions`).
 */
const pageOwner = newId();
/** G's rows as a client may hold them: table, version and content. */
const removable = (): Promise<Record<string, unknown>[]> =>
  onTenant(g.tenantId, (q) =>
    q(
      `select 'import_schedules' as t, version::int as version, name as content
         from tenant.import_schedules where tenant_id = $1::uuid
       union all select 'intake_projects', version::int, name
         from tenant.intake_projects where tenant_id = $1::uuid
       union all select 'knowledge_playbook_overrides', version::int, content #>> '{}'
         from tenant.knowledge_playbook_overrides where tenant_id = $1::uuid
       union all select 'knowledge_sources', version::int, status
         from tenant.knowledge_sources where tenant_id = $1::uuid
       union all select 'personal_layouts', version::int, layout -> 'root' -> 'order' ->> 0
         from tenant.personal_layouts where tenant_id = $1::uuid
       union all select 'personal_pages', version::int, title
         from tenant.personal_pages where tenant_id = $1::uuid
       union all select 'tax_registrations', version::int, vat_number
         from tenant.tax_registrations where tenant_id = $1::uuid
       order by 1`,
      [g.tenantId],
    ),
  );
/** A menu that begins with `id`. */
const menuFrom = (id: string) => ({ root: { order: [id], hidden: [] } });
/** A change of the owner's own layout with the one entry it writes, which names no version (D11). */
const ownLayout = (apply: (tx: TenantWriteTx) => Promise<unknown>) =>
  commitChange(getTenantDb(g.tenantId), {
    actor: { userId: g.ownerId, staffId: null, requestId: newId() },
    action: 'personal.changed',
    object: { kind: 'personal', id: g.ownerId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'personal.changed', payload: { userId: g.ownerId } }],
  });
async function seedRemovable(): Promise<void> {
  await onTenant(g.tenantId, async (q) => {
    await q(
      `insert into tenant.import_schedules (tenant_id, id, name, connection_id, connection_pin,
         operation, input, rows, mapping, type_id, schedule, owner_user_id, status)
       values ($1::uuid, $2::uuid, 'at the point', $3::uuid, '1:x', 'request',
         '{"method":"GET","path":"/items"}', '{"format":"json","pointer":"/items"}',
         jsonb_build_array(jsonb_build_object('from', '/name', 'fieldId', $3::text)),
         $3::uuid, '{"every":"day","hour":2,"minute":30,"timeZone":"UTC"}', $4::uuid, 'paused')`,
      [g.tenantId, scheduleId, newId(), g.ownerId],
    );
    await q(
      `insert into tenant.intake_projects (tenant_id, id, name, owner_user_id, source_kind, version)
       values ($1::uuid, $2::uuid, 'at the point', $3::uuid, 'files', 1)`,
      [g.tenantId, projectId, g.ownerId],
    );
    await q(
      `insert into tenant.knowledge_playbook_overrides (tenant_id, section, content)
       values ($1::uuid, 'objections', '["at the point"]')`,
      [g.tenantId],
    );
    await q(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status)
       values ($1::uuid, $2::uuid, 'website', 'https://a.example/', 'a.example', 'ready')`,
      [g.tenantId, sourceId],
    );
    await q(
      `insert into tenant.personal_users (tenant_id, user_id, has_layout, has_pages)
       values ($1::uuid, $2::uuid, true, false), ($1::uuid, $3::uuid, false, true)`,
      [g.tenantId, g.ownerId, pageOwner],
    );
    await q(
      `insert into tenant.personal_layouts (tenant_id, user_id, target, layout)
       values ($1::uuid, $2::uuid, 'navigation', $3::text::jsonb)`,
      [g.tenantId, g.ownerId, JSON.stringify(menuFrom('at the point'))],
    );
    await q(
      `insert into tenant.legal_entities (tenant_id, id, code, base_currency, is_default)
       values ($1::uuid, $2::uuid, 'EGTAX', 'USD', false)`,
      [g.tenantId, entityOfG],
    );
    await q(
      `insert into tenant.tax_registrations
         (tenant_id, id, legal_entity_id, country, scheme, vat_number, valid_from)
       values ($1::uuid, $2::uuid, $3::uuid, 'SE', 'vat', 'SE556000000001', '2026-01-01')`,
      [g.tenantId, registrationId, entityOfG],
    );
    await q(
      `insert into tenant.personal_pages (tenant_id, id, user_id, title, screen, position, command_id)
       values ($1::uuid, $2::uuid, $3::uuid, 'at the point', '{}', 0, $4::uuid)`,
      [g.tenantId, pageId, pageOwner, newId()],
    );
    // Deleted below by nobody's change: only the snapshot knows its version.
    await q(
      `insert into tenant.user_groups (tenant_id, id, key, name, version)
       values ($1::uuid, $2::uuid, 'unnamed', '{"en":"At the point"}', 9)`,
      [g.tenantId, newId()],
    );
  });
}
/** Two changes of each row, then the product's own ways to delete it for good. */
async function changeAndRemove(): Promise<void> {
  await onTenant(g.tenantId, async (q) => {
    for (const table of Object.keys(REMOVALS)) {
      // Its versions are counted from its entries, so its changes are the product's own, below.
      if (table === 'personal_layouts') continue;
      await q(`update tenant.${table} set version = version + 2 where tenant_id = $1::uuid`, [
        g.tenantId,
      ]);
    }
    await q('delete from tenant.user_groups where tenant_id = $1::uuid', [g.tenantId]);
  });
  const db = getTenantDb(g.tenantId);
  const actor = { userId: g.ownerId, staffId: null, requestId: newId() };
  await removeSchedule({ db, actor } as Parameters<typeof removeSchedule>[0], scheduleId);
  await removeProject(db, actor, g.ownerId, projectId);
  await runIntakeSweep(contextOf('intake.sweep', db, undefined));
  await resetOverride(db, actor, { section: 'objections' });
  await removeSource(db, actor, { id: sourceId, expectedVersion: 3 });
  await removeRegistration(
    { db, actor, tenant: { id: g.tenantId, name: 'G' }, limits: {} },
    { id: registrationId },
  );
  await removeOwnPage(
    db,
    { ...actor, userId: pageOwner },
    personalUser(g.tenantId, pageOwner),
    pageId,
  );
  const owner = personalUser(g.tenantId, g.ownerId);
  for (const text of ['changed', 'changed twice']) {
    await ownLayout((tx) => writeLayout(tx, owner, 'navigation', menuFrom(text)));
  }
  const versions = (await removable()).map((row) => [row.t, row.version]);
  expect(versions).toEqual([['personal_layouts', 3]]);
  await ownLayout((tx) => dropLayouts(tx, owner, 'navigation'));
}

/** One change of S's website source with its audit entry, as the product writes them. */
const sourceEntry = (action: string, text: string) =>
  commitChange(getTenantDb(s.tenantId), {
    actor: { userId: s.ownerId, staffId: null, requestId: newId() },
    action,
    object: { kind: 'knowledge_source', id: oldSource },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(text, [s.tenantId, oldSource]);
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.source', payload: {} }],
  });
const settingsActor = () => ({ userId: s.ownerId, staffId: null, requestId: newId() });
const DESKTOP = { module: 'shell', key: 'navigation.desktop' };
const desktopRow = async () =>
  (await readTenantValues(getTenantDb(s.tenantId), DESKTOP.module)).find(
    (row) => row.key === DESKTOP.key,
  );

/** What each client read at version N+1, before any restore. */
const kept = new Map<Case, Seen>();

beforeAll(async () => {
  await kit.cleanUp();
  const [owner, ...tenants] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('vl'),
    seedRestoreTenant('va'),
    seedRestoreTenant('vb'),
    seedRestoreTenant('vu'),
    seedRestoreTenant('vd'),
    seedRestoreTenant('ve'),
    seedRestoreTenant('vf'),
    seedRestoreTenant('vw'),
    seedRestoreTenant('vg'),
    seedRestoreTenant('vs'),
  ]);
  staff = owner;
  const now = Date.now();
  emptyPoint = new Date(now - 210_000);
  await kit.capture(new Date(now - 240_000));
  const [tl, ...others] = tenants;
  s = others.pop() as RestoreTestTenant;
  g = others.pop() as RestoreTestTenant;
  await seedRemovable();
  await onTenant(s.tenantId, (q) =>
    q(
      `insert into tenant.legal_entities (tenant_id, id, code, base_currency, is_default)
       values ($1::uuid, $2::uuid, 'ESINV', 'SEK', false)`,
      [s.tenantId, entityOfS],
    ),
  );
  await sourceEntry(
    'knowledge.source.add',
    `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status)
     values ($1::uuid, $2::uuid, 'website', 'https://a.example/', 'a.example', 'ready')`,
  );
  [a, b, u, d, e, f, w] = (await Promise.all(others.map(caseOf))) as [
    Case,
    Case,
    Case,
    Case,
    Case,
    Case,
    Case,
  ];
  const all = [a, b, u, d, e, f, w];
  point = new Date(now - 150_000);
  undoPoint = new Date(now - 90_000);

  // N = 2, the restore point.
  for (const c of all) expect(await c.change('at the point')).toMatchObject({ version: 2 });
  await kit.capture(new Date(now - 180_000));
  // L's record is made after the point.
  l = await caseOf(tl as RestoreTestTenant);
  expect(await l.change('made after the point')).toMatchObject({ version: 2 });
  // N+1, which the client reads and keeps, and N+2.
  for (const c of [...all, l]) {
    await c.change('changed once');
    kept.set(c, await c.read());
    expect(kept.get(c)).toEqual({ version: 3, text: 'changed once' });
    expect(await c.change('changed twice')).toEqual({ version: 4, text: 'changed twice' });
  }
  await kit.capture(new Date(now - 120_000));
  await d.remove();
  await changeAndRemove();
  // S: three more versions of the source, then its removal as it was written before KR3-18.
  for (let n = 0; n < 3; n++) {
    await sourceEntry(
      'knowledge.source.crawled',
      `update tenant.knowledge_sources set version = version + 1
        where tenant_id = $1::uuid and id = $2::uuid`,
    );
  }
  await sourceEntry(
    'knowledge.source.remove',
    'delete from tenant.knowledge_sources where tenant_id = $1::uuid and id = $2::uuid',
  );
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a save with a version read before a tenant restore', () => {
  it('control: without a restore it is refused and the newer content stands', async () => {
    const held = kept.get(b) as Seen;
    const theirs = await b.change('by somebody else');
    const save = await b.save('by the client', held.version);
    expect({ save, record: await b.read() }).toEqual({ save: 'conflict', record: theirs });
  });

  it(
    'after a restore it is refused and the content the client never saw stands',
    async () => {
      const held = kept.get(a) as Seen;
      await restoreTo(a.tenant, point);
      const restored = await a.read();
      expect(restored.text).toBe('at the point');
      const theirs = await a.change('by somebody else');
      // The first stale write after the restore, so nothing but the swap moved the version on.
      expect(await a.handOver(held.version)).toBe('conflict');
      const save = await a.save('by the client', held.version);
      const steps = `held ${JSON.stringify(held)}, restored ${JSON.stringify(restored)}, changed by somebody else ${JSON.stringify(theirs)}`;
      expect({ save, record: await a.read() }, steps).toEqual({ save: 'conflict', record: theirs });
    },
    RUN_CASE_MS,
  );

  it('a hand-over with the version of now is accepted', async () => {
    // The control of the refused one above: the version was its only reason.
    const { version } = await a.read();
    expect(await a.handOver(version)).toBe(version + 1);
  });

  it(
    'after the undo of a restore a version read between the two is refused too',
    async () => {
      await restoreTo(u.tenant, point);
      // Changed twice after the restore, as before it; the client reads the second change.
      await u.change('after the restore');
      await u.change('after the restore, again');
      const held = await u.read();
      await restoreTo(u.tenant, undoPoint);
      const undone = await u.read();
      expect(undone.text).toBe('changed twice');
      expect(undone.version).toBeGreaterThan(held.version);
      const save = await u.save('by the client', held.version);
      const steps = `held ${JSON.stringify(held)}, undone ${JSON.stringify(undone)}`;
      expect({ save, record: await u.read() }, steps).toEqual({ save: 'conflict', record: undone });
    },
    RUN_CASE_MS,
  );

  it(
    'a record deleted since the point comes back above every version it had',
    async () => {
      const held = kept.get(d) as Seen;
      const given = await givenTo(d, await restoreTo(d.tenant, point));
      const restored = await d.read();
      // Deleted at version 5: one above it, no range is burned.
      expect(restored).toEqual({ version: 6, text: 'at the point' });
      expect(given).toBe(6);
      const save = await d.save('by the client', held.version);
      expect({ save, record: await d.read() }).toEqual({ save: 'conflict', record: restored });
    },
    RUN_CASE_MS,
  );

  it(
    'a record made after the point is gone after the restore and comes back above its versions with the undo',
    async () => {
      const held = kept.get(l) as Seen;
      const given = await givenTo(l, await restoreTo(l.tenant, point));
      expect(given).toBe(5);
      expect(await l.save('by the client', held.version)).toBe('gone');
      await restoreTo(l.tenant, undoPoint);
      const undone = await l.read();
      expect(undone).toEqual({ version: 6, text: 'changed twice' });
      for (const version of [held.version, 4, given]) {
        expect([version, await l.save('by the client', version)]).toEqual([version, 'conflict']);
      }
      expect(await l.read()).toEqual(undone);
    },
    RUN_CASE_MS,
  );

  it(
    'a version given by an earlier restore does not come back when the table was empty in between',
    async () => {
      await restoreTo(e.tenant, point);
      const held = await e.change('after the first restore');
      expect(held.version).toBe(6);
      expect(await givenTo(e, await restoreTo(e.tenant, emptyPoint))).toBe(7);
      expect(await e.save('by the client', held.version)).toBe('gone');
      await restoreTo(e.tenant, point);
      const back = await e.read();
      expect(back).toEqual({ version: 8, text: 'at the point' });
      const save = await e.save('by the client', held.version);
      expect({ save, record: await e.read() }).toEqual({ save: 'conflict', record: back });
    },
    3 * RUN_CASE_MS,
  );

  it(
    'a stale save of another field is merged without a restore and refused after one',
    async () => {
      const held = kept.get(f) as Seen;
      expect(await f.save('one@client.test', held.version, EMAIL)).toBe('accepted');
      await restoreTo(f.tenant, point);
      const restored = await f.read();
      expect(await f.save('two@client.test', held.version, EMAIL)).toBe('conflict');
      expect(await f.read()).toEqual(restored);
    },
    RUN_CASE_MS,
  );

  it(
    'a write under way when the swap begins commits first and its version does not come back',
    async () => {
      const { tenantId, ownerId } = w.tenant;
      let release = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let ready = (_pid: number) => {};
      const pid = new Promise<number>((resolve) => {
        ready = resolve;
      });
      // Several versions at once, so an uncounted write is seen whatever the swap gives.
      const write = commitChange(getTenantDb(tenantId), {
        actor: { userId: ownerId, staffId: null, requestId: newId() },
        action: 'test.version',
        object: { kind: 'test', id: w.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const table = tx.storage.records === 'split' ? 'records_v2' : 'records';
          const [row] = await tx.query<{ version: number }>(
            `update tenant.${table} set version = version + 5
              where tenant_id = $1::uuid and id = $2::uuid returning version`,
            [tenantId, w.id],
          );
          ready(await backendOf((text, params) => tx.query(text, params ?? [])));
          await released;
          return Number(row?.version);
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.version', payload: {} }],
      });
      const restored = restoreTo(w.tenant, point);
      restored.catch(() => {});
      try {
        await Promise.race([waiterOf(tenantId, await pid), restored]);
      } finally {
        release();
      }
      expect(await write).toBe(9);
      await restored;
      expect(await w.read()).toEqual({ version: 10, text: 'at the point' });
      expect(await w.save('by the client', 9)).toBe('conflict');
    },
    RUN_CASE_MS,
  );

  it('the hand-over of a record waits for the lock of a swap before it holds a row', async () => {
    const { tenantId } = w.tenant;
    const before = await w.read();
    let hand: Promise<unknown> | undefined;
    await onTenant(tenantId, async (q) => {
      await q(`select pg_advisory_xact_lock(hashtextextended('erp.records:' || $1, 0))`, [
        tenantId,
      ]);
      hand = w.handOver(before.version);
      hand.catch(() => {});
      const waiting = await waiterOf(tenantId, await backendOf(q));
      expect(waiting.written).toEqual([]);
      // It holds no lock of the row either.
      const rows = await q(
        `select id from tenant.records where tenant_id = $1::uuid and id = $2::uuid
           for update nowait`,
        [tenantId, w.id],
      );
      const split = await q(
        `select id from tenant.records_v2 where tenant_id = $1::uuid and id = $2::uuid
           for update nowait`,
        [tenantId, w.id],
      );
      expect(rows.length + split.length).toBe(1);
    });
    expect(await hand).toBe(before.version + 1);
  });

  it(
    'a row the product deleted for good comes back above every version it had',
    async () => {
      expect(await removable()).toEqual([]);
      const given = await restoreTo(g, point);
      const back = await removable();
      expect(back.map((r) => [r.t, r.version])).toEqual(
        Object.keys(REMOVALS).map((table) => [table, 4]),
      );
      for (const table of Object.keys(REMOVALS)) expect([table, given[table]]).toEqual([table, 4]);
      // Above the restored one, when nothing live or remembered is greater.
      expect(given.user_groups).toBe(10);
    },
    RUN_CASE_MS,
  );

  it('a deleted page is never counted below its last version, whatever its member wrote beside it', async () => {
    const applied = { kind: RUN_OBJECT, action: APPLIED_ACTION };
    const counted = () =>
      onTenant(g.tenantId, (q) =>
        loggedVersions(q, g.tenantId, ['personal_pages', 'personal_layouts'], applied),
      );
    const before = await counted();
    // A page with more versions than its member has entries in the log, and a layout of theirs.
    const [id, version] = [newId(), 40];
    await onTenant(g.tenantId, (q) =>
      q(
        `insert into tenant.personal_pages
           (tenant_id, id, user_id, title, screen, position, command_id, version)
         values ($1::uuid, $2::uuid, $3::uuid, 'changed often', '{}', 0, $4::uuid, $5::int)`,
        [g.tenantId, id, g.ownerId, newId(), version],
      ),
    );
    const owner = personalUser(g.tenantId, g.ownerId);
    const actor = { userId: g.ownerId, staffId: null, requestId: newId() };
    await ownLayout((tx) => writeLayout(tx, owner, 'navigation', menuFrom('beside the page')));
    await removeOwnPage(getTenantDb(g.tenantId), actor, owner, id);
    await ownLayout((tx) => dropLayouts(tx, owner, 'navigation'));
    expect(before.versions.get('personal_pages')).toBeLessThan(version);
    // One action, so the number of the page stands for the layout too: too high, which is safe.
    expect([...(await counted()).versions]).toEqual([
      ['personal_pages', version],
      ['personal_layouts', version],
    ]);
  });

  it(
    'a settings row the restore takes away and somebody makes again refuses the version from before',
    async () => {
      const db = getTenantDb(s.tenantId);
      const rules = (meetingMinutes: number, expected: number) =>
        setScheduleSettings(db, settingsActor(), { meetingMinutes }, expected);
      const desktop = (value: string, expectedVersion: number | null) =>
        setTenantValue(db, settingsActor(), { ...DESKTOP, value, expectedVersion });
      const inbox = () =>
        onTenant(s.tenantId, (q) =>
          q(
            `select ai::text, bindings::text, version from tenant.inbox_settings
              where tenant_id = $1::uuid`,
            [s.tenantId],
          ),
        );
      // Before any row: what a tenant without one reads.
      const none = (await readScheduleSettings(db)).rules;
      expect(await desktopRow()).toBeUndefined();
      // Made after the point; the client reads version 1 of each and keeps it.
      const held = await rules(45, 0);
      expect(held.version).toBe(1);
      expect((await desktop('bottom', null)).version).toBe(1);
      await onTenant(s.tenantId, (q) =>
        q(`insert into tenant.inbox_settings (tenant_id, ai) values ($1::uuid, '{"x":1}')`, [
          s.tenantId,
        ]),
      );
      const entityId = newId();
      const tax = () => db.read((tx) => taxSettingsIn(tx, entityId));
      await onTenant(s.tenantId, (q) =>
        q(
          `insert into tenant.tax_entity_settings
             (tenant_id, legal_entity_id, pack_id, default_sales_code)
           values ($1::uuid, $2::uuid, 'se', 'made-after-the-point')`,
          [s.tenantId, entityId],
        ),
      );
      // The company's profile: one row a tenant, saved with the version the client read.
      const profile = (legalName: string, expectedVersion: number | null) =>
        saveProfile(
          db,
          settingsActor(),
          { legalName: { value: legalName, from: 'person' } },
          { expectedVersion },
        );
      expect((await profile('made after the point', null)).version).toBe(1);
      const invoicing = (paymentTermsDays: number, expectedVersion: number) =>
        setInvoicingSettings(
          { db, actor: settingsActor(), tenant: { id: s.tenantId, name: 'S' }, limits: {} },
          { legalEntityId: entityOfS, expectedVersion, patch: { paymentTermsDays } },
        );
      const { updatedAt: _, ...unsaved } = await invoicingSettingsOf(db, entityOfS);
      expect(unsaved.version).toBe(0);
      const heldInvoicing = await invoicing(45, 0);
      expect(heldInvoicing.version).toBe(1);
      const given = await restoreTo(s, point);
      // The defaults again, at a version above the one held.
      expect(await invoicingSettingsOf(db, entityOfS)).toMatchObject({ ...unsaved, version: 2 });
      expect(given.invoicing_settings).toBe(2);
      expect((await invoicing(60, 2)).version).toBe(3);
      await expect(invoicing(10, heldInvoicing.version)).rejects.toBeInstanceOf(InvoicingConflict);
      expect((await invoicingSettingsOf(db, entityOfS)).paymentTermsDays).toBe(60);
      // The profile says nothing, above the version held; neither that one nor "none" saves.
      expect(await readProfile(db)).toEqual({ version: 2, profile: {} });
      expect(given.knowledge_profile).toBe(2);
      for (const old of [1, null]) {
        await expect(profile('stale', old)).rejects.toBeInstanceOf(KnowledgeConflictError);
      }
      expect((await profile('set again', 2)).version).toBe(3);
      // Of no pack, so the entity reads its own pack's defaults; the next save counts on.
      const left = await tax();
      expect(left).toMatchObject({ packId: 'zz', defaultSalesCode: null, version: 2 });
      expect(given.tax_entity_settings).toBe(2);
      const set = { ...(left as NonNullable<typeof left>), packId: 'se' };
      const rewritten = await onTenant(s.tenantId, (query) =>
        writeTaxSettings(
          { query, tenantId: s.tenantId } as unknown as Parameters<typeof writeTaxSettings>[0],
          entityId,
          set,
          null,
        ),
      );
      expect(rewritten.version).toBe(3);
      // The rows read as none, at a version above the one held.
      const back = await readScheduleSettings(db);
      expect(back).toEqual({ rules: none, version: 2 });
      expect(await desktopRow()).toMatchObject({ value: null, cleared: true, version: 2 });
      expect(await inbox()).toEqual([{ ai: '{}', bindings: '{}', version: 2 }]);
      expect(given).toMatchObject({ schedule_settings: 2, module_settings: 2, inbox_settings: 2 });
      // Somebody else sets them again; the client saves with the version it holds.
      await rules(90, back.version);
      await desktop('bottom', 2);
      await expect(rules(30, held.version)).rejects.toBeInstanceOf(ScheduleSettingsConflictError);
      await expect(desktop('side', 1)).rejects.toBeInstanceOf(SettingConflictError);
      expect((await readScheduleSettings(db)).rules.meetingMinutes).toBe(90);
      // The next restore to the point keeps counting.
      expect(await restoreTo(s, point)).toMatchObject({ schedule_settings: 4, module_settings: 4 });
      expect(await readScheduleSettings(db)).toEqual({ rules: none, version: 4 });
    },
    2 * RUN_CASE_MS,
  );

  it('a website source removed by an entry that names no version comes back above every version it had', async () => {
    // It had versions 1 to 4; its five entries are the most it can have had.
    const rows = await onTenant(s.tenantId, (q) =>
      q(
        `select version from tenant.knowledge_sources
          where tenant_id = $1::uuid and id = $2::uuid`,
        [s.tenantId, oldSource],
      ),
    );
    // The first of S's two restores gave 6, the second 7.
    expect(rows).toEqual([{ version: 7 }]);
  });

  it('every restored table with a version and a fixed key has an empty form or a reason why not', async () => {
    const fixed = await onTenant(s.tenantId, async (q) =>
      (
        await q(
          `select c.relname::text as name
             from pg_catalog.pg_class c
             join pg_catalog.pg_index i on i.indrelid = c.oid and i.indisprimary
            where c.relnamespace = 'tenant'::regnamespace and c.relname::text = any($1::text[])
              and not exists (select 1 from pg_catalog.pg_attribute a
                               where a.attrelid = c.oid and a.attname = 'id'
                                 and a.attnum = any(i.indkey::int2[]))
            order by 1`,
          [[...VERSIONED]],
        )
      ).map((r) => String(r.name)),
    );
    expect(fixed).toEqual([...Object.keys(EMPTY_FORMS), ...Object.keys(HARMLESS_KEYS)].sort());
  });

  it('of the two record tables only the one in use is raised, above the number of either', async () => {
    const both = ['records', 'records_v2'];
    await onTenant(e.tenant.tenantId, async (q) => {
      for (const [layout, table] of [
        ['legacy', 'records'],
        ['copying', 'records'],
        ['split', 'records_v2'],
      ] as const) {
        expect(await versionedTables(q, both, layout)).toEqual([table]);
        const held = await liveVersions(q, e.tenant.tenantId, [table], {
          kind: 'tenant_restore_run',
          action: 'tenant.restore.applied',
        });
        // The last swap of E gave 8, whichever table it was.
        expect([table, held.get(table)]).toEqual([table, 8]);
      }
    });
  });

  it('every table whose rows the product deletes for good is in `REMOVALS`', () => {
    const packages = join(import.meta.dirname, '../../../');
    // As a statement, or through `deleteRows` of the intake, which is given the table's name.
    const DELETES =
      /(?:delete\s+from\s+(?:only\s+)?tenant\.|\bdeleteRows\(\s*tx,\s*')([a-z0-9_]+)/gi;
    const found = new Set<string>();
    for (const file of globSync('*/src/**/*.ts', { cwd: packages })) {
      const text = readFileSync(join(packages, file), 'utf8');
      for (const [, table] of text.matchAll(DELETES)) {
        if (VERSIONED.includes(table as string)) found.add(table as string);
      }
    }
    // The two record tables: the move between the old and the new one, never a record's end.
    expect([...found].sort()).toEqual([...Object.keys(REMOVALS), 'records', 'records_v2'].sort());
  });
});
