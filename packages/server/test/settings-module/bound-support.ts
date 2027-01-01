// What the tests of the modules that keep their settings themselves share (design part 60, 4.6): their
// entries in the catalogue a browser reads, by whose names they call, and everything a write of one
// could leave behind in a tenant.

import { withConn } from '@erp/db/testing';
import {
  type CatalogueEntry,
  type CatalogueSettings,
  catalogueProcedures,
} from '@erp/module-registry/catalogue';
import catalogue from '@erp/module-registry/catalogue.json' with { type: 'json' };
import { BOUND_SETTINGS } from '@erp/module-registry/settings';
import {
  BOUND_NAMES,
  type BoundName,
  type Doc,
} from '../../../module-registry/test/bound-documents.ts';
import { asMigrator } from './rows.ts';

export { BOUND_NAMES, type BoundName, type Doc };

const entries = catalogue as unknown as readonly CatalogueEntry[];
/** What `RuntimeApi.call` lets a browser name. */
export const CALLABLE = catalogueProcedures(entries);

export const entryOf = (name: BoundName): CatalogueSettings => {
  const entry = entries.find((one) => one.name === name);
  if (entry?.kind !== 'settings') throw new Error(`${name} has no entry of settings`);
  return entry;
};
export const declaredOf = (name: BoundName) => {
  const found = BOUND_SETTINGS.find(({ module }) => module === name);
  if (!found) throw new Error(`${name} is not declared`);
  return found;
};

/** The two procedures a module stands under when it is called by hand, written out here. */
export const BY_HAND: Readonly<Record<BoundName, { read: string; write: string }>> = {
  device: { read: 'device.settingsGet', write: 'device.settingsSet' },
  email: { read: 'emailSettings.get', write: 'emailSettings.set' },
  schedule: { read: 'schedule.settings.get', write: 'schedule.settings.set' },
};
/** The feature each needs, likewise. */
export const FEATURE_OF: Readonly<Record<BoundName, string>> = {
  device: 'device.copy',
  email: 'email.domains',
  schedule: 'schedule.core',
};
export const FEATURES = Object.values(FEATURE_OF);

const TABLE: Readonly<Record<BoundName, string>> = {
  device: 'device_settings',
  email: 'email_settings',
  schedule: 'schedule_settings',
};
/** The module's own row of the tenant, whole; undefined while nothing was saved. */
export const rowOf = async (tenantId: string, name: BoundName): Promise<Doc | undefined> => {
  const [row] = await asMigrator<{ row: Doc }>(
    tenantId,
    `select to_jsonb(t) as row from tenant.${TABLE[name]} t where tenant_id = $1::uuid`,
    [tenantId],
  );
  return row?.row;
};

/** The three rows with all audit rows and events of the tenant: what "writes nothing" compares. */
export const stateOf = async (tenantId: string) => {
  const ids = (table: string) =>
    asMigrator<{ id: string }>(
      tenantId,
      `select id::text as id from tenant.${table} where tenant_id = $1::uuid order by id`,
      [tenantId],
    );
  return {
    device: await rowOf(tenantId, 'device'),
    email: await rowOf(tenantId, 'email'),
    schedule: await rowOf(tenantId, 'schedule'),
    audit: await ids('audit_log'),
    outbox: await ids('outbox'),
  };
};

/** Starts the non-payment clock of a tenant `days` ago, or ends it (null). */
export const overdueFor = (tenantId: string, days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, days === null ? null : new Date(Date.now() - days * 86_400_000)],
    ),
  );

/** An answer with `mark` in it, which the form then sends as its input: no other tenant's. */
const MARKED: Readonly<Record<BoundName, (answer: Doc, mark: number) => Doc>> = {
  device: (_answer, mark) => ({ mode: mark % 2 === 0 ? 'device' : 'memory' }),
  email: (answer, mark) => ({ ...answer, replyTo: `reply-${mark}@example.test` }),
  schedule: (answer, mark) => ({
    ...answer,
    rules: { ...(answer.rules as Doc), maxDaysAhead: 20 + mark },
  }),
};
/** What the form sends after `answer` was read and `mark` was typed. */
export const inputWith = (name: BoundName, answer: Doc, mark: number): Doc => {
  const { read, write } = declaredOf(name).spec;
  const { values } = read.pick(MARKED[name](answer, mark));
  return write.input(values, read.pick(answer).version, {}, answer) as Doc;
};
