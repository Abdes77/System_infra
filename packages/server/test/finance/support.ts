// Helpers of the finance tests: tenants of the file's own, entities with the pack applied, what a
// change left in the tenant, changed clones of the fixture pack `XA`, and a queue on the tenant's
// entity lock that fixes the order of two changes. A file calls `putBack` in `afterEach` and
// `purgeTenants` in `afterAll`; what it replaced (registry, appliers) and made (tenants) is its own.
import type { CountryPack, PackTaxCode } from '@erp/country-packs';
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { inTenant } from '../../../db/test/contract/support.ts';
import { FinanceConflict, FinanceNotFound } from '../../src/finance/errors.ts';
import {
  createEntity,
  type EntityInput,
  type MoneyCallContext,
  MoneyEntityNotFound,
} from '../../src/money/entities.ts';
import {
  applyPack,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { useXa } from '../packs/support.ts';

export const actor = { userId: newId(), staffId: null, requestId: 'test.finance' };

export interface Fixture {
  t: TestTenant;
  db: TenantDb;
  ctx: MoneyCallContext;
}

const tenants: TestTenant[] = [];
let codes = 0;

/** A new tenant with one entity without a country, the default, so no other entity is it. */
export async function fresh(): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const tenant = { id: t.tenantId, name: 'Workspace Co' };
  const f = { t, db, ctx: { db, actor, tenant, limits: { 'money.entities': 100 } } };
  await entity(f, null);
  return f;
}
export async function purgeTenants(): Promise<void> {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
}
/** Puts the shipped registry and the real list of appliers back. */
export function putBack(): void {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
}

/** A new entity of `country` with a code of its own; answers its id. */
export async function entity(
  f: Fixture,
  country: string | null,
  over: Partial<EntityInput> = {},
): Promise<string> {
  codes += 1;
  const input = { code: `F${codes}`, name: `Entity ${codes}`, baseCurrency: 'EUR', country };
  return (await createEntity(f.ctx, { ...input, ...over })).id;
}
/** A new entity of `country` with the pack of the registry in use applied. */
export async function applied(
  f: Fixture,
  country: string,
  over: Partial<EntityInput> = {},
): Promise<string> {
  const id = await entity(f, country, over);
  await applyPack(f.ctx, { legalEntityId: id });
  return id;
}

/** The error `fn` rejects with, in a form to compare; a text when it did not reject. */
export const refusalOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError
        ? e.issues.map(({ path, code }) => ({ path, code }))
        : e instanceof FinanceConflict
          ? { conflict: e.reason }
          : e instanceof MoneyEntityNotFound || e instanceof FinanceNotFound
            ? 'NOT_FOUND'
            : e,
  );
export const issue = (path: string, code: string) => [{ path, code }];
export const stale = { conflict: 'stale_version' };

// ---------- what a change left ----------

export const sql = <T = Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
  commit = false,
) => inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params), commit) as Promise<T[]>;

export interface StoredSettings {
  pack_id: string;
  offered_codes: string[] | null;
  default_sales_code: string | null;
  default_purchase_code: string | null;
  exemption_options: string[];
  known_codes: string[];
  version: number;
  updated_at: string;
  updated_by: string | null;
}
/** The settings row of an entity as the table holds it, or undefined. */
export const storedSettings = async (f: Fixture, id: string): Promise<StoredSettings | undefined> =>
  (
    await sql<{ row: StoredSettings }>(
      f.t,
      `select to_jsonb(s) - 'tenant_id' - 'legal_entity_id' as row
         from tenant.tax_entity_settings s where legal_entity_id = $1::uuid`,
      [id],
    )
  )[0]?.row;

/** The payloads of the `finance.tax.changed` events of one id, oldest first. */
export const taxEvents = async (f: Fixture, id: string) =>
  (
    await sql<{ payload: Record<string, unknown> }>(
      f.t,
      `select payload from tenant.outbox
        where topic = 'finance.tax.changed' and payload ->> 'id' = $1 order by id`,
      [id],
    )
  ).map((row) => row.payload);

/** The audit rows of `finance.*` of one object, oldest first. */
export const financeAudit = (f: Fixture, id: string) =>
  sql<{ action: string; object_kind: string; actor: string | null; detail: object }>(
    f.t,
    `select action, object_kind, actor_user_id::text as actor, detail from tenant.audit_log
      where object_id = $1 and action like 'finance.%' order by at, id`,
    [id],
  );

/** Everything a finance change or an apply may write in the tenant. */
export const holdings = async (f: Fixture) =>
  (
    await sql(
      f.t,
      `select (select json_agg(s order by legal_entity_id) from tenant.tax_entity_settings s) as settings,
              (select json_agg(r order by id) from tenant.tax_registrations r) as registrations,
              (select json_agg(p order by legal_entity_id) from tenant.country_pack_entities p) as packs,
              (select json_agg(e order by id) from tenant.legal_entities e) as entities,
              (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from tenant.change_log)::int as feed`,
    )
  )[0];

// ---------- changed packs ----------

/** A sales and purchase code for a clone of `XA`. */
export const xaCode = (code: string, over: Partial<PackTaxCode> = {}): PackTaxCode => ({
  code,
  name: { en: `Code ${code}` },
  category: 'S',
  rateClass: 'reduced2',
  appliesTo: 'both',
  rates: [{ validFrom: '2000-01-01', rate: '5' }],
  ...over,
});
/** Makes the registry hold `XA` at `version` with these codes added at the end. */
export const useXaWith = (
  version: string,
  added: readonly PackTaxCode[] = [],
  change: (pack: CountryPack) => void = () => {},
): void =>
  useXa((pack) => {
    pack.version = version;
    pack.tax?.codes.push(...added);
    change(pack);
  });
/** Takes `code` out of a clone, and out of the accounts that name it. */
export function dropCode(pack: CountryPack, code: string): void {
  if (pack.tax) pack.tax.codes = pack.tax.codes.filter((own) => own.code !== code);
  for (const account of pack.chart?.accounts ?? []) {
    if (account.taxCode === code) delete account.taxCode;
  }
}

// ---------- the order of two changes ----------

/**
 * Runs the changes in this order although all are under way at once: the entity lock of the tenant
 * is held until each one waits for it, one after the other (the lock's queue is first come, first
 * served). Answers how each ended.
 */
export async function inOrder(
  f: Fixture,
  changes: readonly (() => Promise<unknown>)[],
): Promise<PromiseSettledResult<unknown>[]> {
  const key = `hashtextextended('tenant.legal_entities:' || $1, 0)`;
  return withConn('admin', f.t.target, async (holder) => {
    const waiting = async (n: number): Promise<void> => {
      const until = Date.now() + 5000;
      for (;;) {
        const [row] = await holder.query<{ n: number }>(
          `select count(*)::int as n from pg_locks
            where locktype = 'advisory' and not granted and objsubid = 1
              and database = (select oid from pg_database where datname = current_database())
              and ((classid::bigint << 32) | objid::bigint) = ${key}`,
          [f.t.tenantId],
        );
        if (row?.n === n) return;
        if (Date.now() > until) throw new Error(`${row?.n} changes wait for the lock, not ${n}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };
    await holder.query(`select pg_advisory_lock(${key})`, [f.t.tenantId]);
    const running: Promise<unknown>[] = [];
    try {
      for (const change of changes) {
        const run = change();
        run.catch(() => {});
        running.push(run);
        await waiting(running.length);
      }
    } finally {
      await holder.query(`select pg_advisory_unlock(${key})`, [f.t.tenantId]);
    }
    return Promise.allSettled(running);
  });
}
