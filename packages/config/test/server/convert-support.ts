// The conversion fixtures (packages/config/fixtures/convert) as tenants in storage 1, and what a
// test compares before and after a move between the storages: every version as the store reads
// it, the published version, the draft, and the stored rows with their row versions (`xmin`), so
// a row that was updated, even to the same value, shows. Shared by convert.test.ts,
// tools/config/test/online.test.ts and the isolation case of the conversion.
import { readdirSync, readFileSync } from 'node:fs';
import { getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import { inTenant } from '../../../db/test/contract/support.ts';
import type { ConfigDoc, Pin, VersionSource } from '../../src/contract.ts';
import { getDraft, getPublished, listVersions } from '../../src/server/index.ts';
import { readVersionDoc } from '../../src/server/object-store.ts';
import { publishFixtures, type Tenant, tenantWith } from '../contract/helpers.ts';

export interface ConvertFixture {
  about: string;
  /** Template fixtures of `fixtures/v1` the pins name. */
  on: string[];
  /** Version 1, 2, ... in order; the last one is published. */
  versions: { pins: Pin[]; source: VersionSource; doc: ConfigDoc }[];
  draft?: { baseVersion: number; pins: Pin[]; rev: number; doc: ConfigDoc };
}

const FOLDER = new URL('../../fixtures/convert/', import.meta.url);

/** The names of the conversion fixtures, without `.json`. */
export const convertFixtureNames = (): string[] =>
  readdirSync(FOLDER)
    .filter((n) => n.endsWith('.json'))
    .map((n) => n.slice(0, -'.json'.length))
    .sort();

/** A fresh copy of one conversion fixture. */
export const convertFixture = (name: string): ConvertFixture =>
  JSON.parse(readFileSync(new URL(`${name}.json`, FOLDER), 'utf8')) as ConvertFixture;

/** Publishes the template fixtures every conversion fixture is on. */
export async function publishConvertTemplates(): Promise<void> {
  const names = new Set(convertFixtureNames().flatMap((n) => convertFixture(n).on));
  await publishFixtures(...[...names].map((n) => n.replace(/\.json$/, '')));
}

/** As erp_admin in the tenant, in a connection that commits. */
export const asTenantAdmin = <T>(t: Tenant, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('admin', t.target, t.tenantId, fn, true);

/** The tenant handle of the migrator, which the online step uses. */
export const migratorDb = (t: Tenant): TenantDb => getTenantDb(t.tenantId, 'migrator');

/**
 * A tenant built in storage 1 with the history of a fixture: its versions as whole documents,
 * the last one published, and its open draft. Written with SQL, as a tenant from before part 4
 * has them.
 */
export async function buildStorage1(fx: ConvertFixture): Promise<Tenant> {
  const t = await tenantWith(null);
  await asTenantAdmin(t, async (c) => {
    for (const [i, v] of fx.versions.entries()) {
      await c.query(
        `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
         values ($1::uuid, $2, $3::jsonb, $4::jsonb, $5)`,
        [t.tenantId, i + 1, JSON.stringify(v.doc), JSON.stringify(v.pins), v.source],
      );
    }
    const { draft } = fx;
    await c.query(
      `insert into tenant.config_state (tenant_id, published_version, storage, draft, draft_pins,
         draft_base_version, draft_rev, draft_updated_at)
       values ($1::uuid, $2, 1, $3::jsonb, $4::jsonb, $5, $6,
         case when $3::jsonb is null then null else now() end)`,
      [
        t.tenantId,
        fx.versions.length,
        draft ? JSON.stringify(draft.doc) : null,
        draft ? JSON.stringify(draft.pins) : null,
        draft?.baseVersion ?? null,
        draft?.rev ?? 0,
      ],
    );
  });
  return t;
}

/** Every version of the tenant as the store reads it (`readVersionDoc`), by number. */
export async function versionDocs(db: TenantDb): Promise<Map<number, ConfigDoc | null>> {
  const list = await listVersions(db);
  return db.read(async (tx) => {
    const docs = new Map<number, ConfigDoc | null>();
    for (const v of [...list].reverse()) docs.set(v.version, await readVersionDoc(tx, v.version));
    return docs;
  });
}

/** What a reader of the tenant's configuration sees: every version, the published one, the draft. */
export async function readsOf(t: Tenant) {
  return {
    versions: await versionDocs(t.db),
    published: await getPublished(t.db),
    draft: await getDraft(t.db),
  };
}

/**
 * The stored rows of the tenant with their row versions: `config_versions` (the document as
 * text), `config_object_revs`, `config_draft_entries`, the state row, and how many config audit
 * rows and events there are.
 */
export async function storedOf(t: Tenant) {
  return asTenantAdmin(t, async (c) => {
    const versions = await c.query(
      `select version, doc::text as doc, pins::text as pins, source, note,
         created_by::text as created_by, created_at::text as created_at, xmin::text as xmin
         from tenant.config_versions where tenant_id = $1::uuid order by version`,
      [t.tenantId],
    );
    const revs = await c.query(
      `select object_id::text as id, from_version as v, format, entry, xmin::text as xmin
         from tenant.config_object_revs where tenant_id = $1::uuid order by from_version, object_id`,
      [t.tenantId],
    );
    const drafts = await c.query(
      `select object_id::text as id, format, entry from tenant.config_draft_entries
        where tenant_id = $1::uuid order by object_id`,
      [t.tenantId],
    );
    const [state] = await c.query(
      `select published_version, storage, draft, draft_pins, draft_base_version, draft_rev,
         xmin::text as xmin from tenant.config_state where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    const [trace] = await c.query(
      `select (select count(*)::int from tenant.audit_log where object_kind = 'config') as audit,
              (select count(*)::int from tenant.outbox where topic like 'config.%') as events`,
    );
    return { versions, revs, drafts, state, trace };
  });
}
