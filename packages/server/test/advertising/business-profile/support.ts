// What the tests of the jobs of the Business Profile share: the rows and answers of the cases
// (`cases/cases.ts`) as the code has them, a tenant with a row, and what a run left behind.
import { getTenantDb, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { expect } from 'vitest';
import type { BusinessProfileFacts } from '../../../src/advertising/business-profile/facts.ts';
import { googleBusiness } from '../../../src/connectors/index.ts';
import { seedTenant } from '../../../src/testing.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { asMigrator } from '../../schedule/support.ts';
import {
  answerById,
  type ProfileRow as CaseRow,
  type ExpectedRow,
  type GivenAnswer,
  type Operation,
} from './cases/cases.ts';
import { BUSINESS_FEATURES } from './fake-google.ts';

export const JOB_TOPIC = 'job.advertising.business-profile';
export const READ_TOPIC = 'advertising.business_profile.read';
export const actor = { userId: null, staffId: null, requestId: 'business-profile-test' };

/** The facts of a row before a run (`facts: 'stored'` of a case): no text of them is in an answer. */
export const STORED: BusinessProfileFacts = {
  title: 'Zeppelin Cycles before',
  categories: ['Zeppelin category'],
  address: null,
  areas: ['Zeppelin area'],
  phone: null,
  website: null,
  hours: [],
  services: [{ name: 'Zeppelin service', text: null }],
  description: 'Zeppelin description',
  language: 'en',
};

/** What the connector makes of an answer of Google with status 200. */
export function outputOf(operation: Operation, body: unknown): JsonObject {
  const op = googleBusiness.operations.find((o) => o.key === operation);
  if (op === undefined) throw new Error(`no operation ${operation}`);
  const bytes = new Uint8Array(Buffer.from(JSON.stringify(body)));
  const call = { method: 'GET', host: 'x', path: '/' } as const;
  return op.read({ status: 200, headers: {}, body: bytes, ms: 1, call }) as JsonObject;
}

/** The status and body of an answer of a case; null for a code of `callConnector`. */
export function answered(answer: GivenAnswer): { status: number; body: unknown } | null {
  if ('answer' in answer) return answerById(answer.answer);
  return 'status' in answer ? answer : null;
}

// --- Rows ---

/** The columns of a row, times as ISO texts, as the migrator reads them; null when there is none. */
export type Columns = Omit<CaseRow, 'facts'> & {
  connection_id: string;
  facts: BusinessProfileFacts | null;
  version: number;
  created_at: string;
  updated_at: string;
};

export async function columnsOf(tenantId: string): Promise<Columns | null> {
  const [row] = await asMigrator<Record<string, unknown>>(
    tenantId,
    `select *, created_at::text as created_at, updated_at::text as updated_at
       from tenant.ads_business_profiles where tenant_id = $1::uuid`,
    [tenantId],
  );
  if (row === undefined) return null;
  const { tenant_id: _, ...columns } = row;
  for (const [name, value] of Object.entries(columns)) {
    if (value instanceof Date) columns[name] = value.toISOString();
  }
  return columns as unknown as Columns;
}

/** Writes the row in place of the one that is there, as `refresh` or an admin would. */
export async function putRow(tenantId: string, connectionId: string, row: Partial<CaseRow>) {
  const { facts = null, candidates = null, ...plain } = row;
  const values: Record<string, unknown> = {
    tenant_id: tenantId,
    connection_id: connectionId,
    ...plain,
    facts: facts === null ? null : JSON.stringify(STORED),
    candidates: candidates === null ? null : JSON.stringify(candidates),
  };
  const names = Object.keys(values);
  const cast = (name: string) =>
    name === 'facts' || name === 'candidates'
      ? '::jsonb'
      : name.endsWith('_at')
        ? '::timestamptz'
        : '';
  await removeRow(tenantId);
  await asMigrator(
    tenantId,
    `insert into tenant.ads_business_profiles (${names.join(', ')})
     values (${names.map((name, i) => `$${i + 1}${cast(name)}`).join(', ')})`,
    Object.values(values),
  );
}

export const removeRow = (tenantId: string) =>
  asMigrator(tenantId, 'delete from tenant.ads_business_profiles where tenant_id = $1::uuid', [
    tenantId,
  ]);

/** Sets columns of the row as another run would: with the next version. */
export const setRow = (tenantId: string, set: string) =>
  asMigrator(
    tenantId,
    `update tenant.ads_business_profiles set ${set}, version = version + 1, updated_at = now()
      where tenant_id = $1::uuid`,
    [tenantId],
  );

/** When somebody signed in to the connection; null: nobody ever did. */
export const setConnectedAt = (tenantId: string, connectionId: string, at: string | null) =>
  asMigrator(
    tenantId,
    'update tenant.integration_oauth set connected_at = $2::timestamptz where connection_id = $1::uuid',
    [connectionId, at],
  );

/** Compares the columns that a case settles; `read` are the facts of the answer. */
export function expectRow(
  row: Pick<Columns, keyof CaseRow>,
  expected: ExpectedRow,
  read: BusinessProfileFacts | null,
): void {
  const { facts, candidates, next_read_at, ...plain } = expected;
  expect(row).toMatchObject(plain);
  if (facts !== undefined) {
    expect(row.facts).toEqual({ stored: STORED, read, null: null }[String(facts)]);
  }
  if (candidates !== undefined) {
    if (candidates?.cursor === 'kept') {
      expect(row.candidates?.items).toEqual(candidates.items);
      expect(row.candidates?.cursor).toMatchObject({ requests: expect.any(Number) });
    } else {
      expect(row.candidates).toEqual(candidates);
    }
  }
  if (next_read_at === undefined) return;
  // A case that names every column of the row before has it null too.
  if (next_read_at === null) {
    expect(row.next_read_at).toBeNull();
    return;
  }
  const span =
    typeof next_read_at === 'string' ? { from: next_read_at, to: next_read_at } : next_read_at;
  const at = Date.parse(row.next_read_at ?? '');
  expect(at).toBeGreaterThanOrEqual(Date.parse(span.from));
  expect(at).toBeLessThanOrEqual(Date.parse(span.to));
}

// --- A tenant and its runs ---

export interface ProfileTenant {
  tenantId: string;
  db: TenantDb;
}

/** A tenant with the keys of the connector on, and with no connection and no row. */
export async function profileTenant(): Promise<ProfileTenant> {
  const mark = `gbp${newId().replaceAll('-', '').slice(-10)}`;
  const { tenantId } = await seedTenant({
    subdomain: mark,
    plan: 'standard',
    users: [`${mark}@example.test`],
  });
  await overrideFeatures(tenantId, Object.fromEntries(BUSINESS_FEATURES.map((key) => [key, true])));
  return { tenantId, db: getTenantDb(tenantId) };
}

/** Audit rows, or events, of the tenant with this action or topic, the oldest first. */
export async function written(
  tenantId: string,
  what: 'audit' | 'event',
  name = READ_TOPIC,
): Promise<{ id: string; detail: JsonObject; at: string }[]> {
  const from = (table: string) =>
    what === 'audit'
      ? `select id::text, detail, at from ${table} where action = $1`
      : `select id::text, payload as detail, available_at as at from ${table} where topic = $1`;
  const tables =
    what === 'audit'
      ? ['tenant.audit_log', 'tenant.audit_log_v2']
      : ['tenant.outbox', 'tenant.outbox_v2'];
  const rows = await asMigrator<{ id: string; detail: JsonObject; at: Date }>(
    tenantId,
    `${tables.map(from).join(' union all ')} order by id`,
    [name],
  );
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}

// --- Accounts that do not pay ---

/** Days since the payment is overdue, or since a trial without a card has ended. */
export type Unpaid = { overdue: number } | { trialEnded: number };

/** Sets what the billing knows of the tenant and answers the state it computes from that. */
export async function setUnpaid(tenantId: string, unpaid: Unpaid): Promise<string> {
  const [column, days] =
    'overdue' in unpaid ? ['past_due_since', unpaid.overdue] : ['trial_ends_at', unpaid.trialEnded];
  return withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.tenant_billing (tenant_id, ${column})
       values ($1::uuid, now() - make_interval(days => $2::int))
       on conflict (tenant_id) do update set ${column} = excluded.${column}`,
      [tenantId, days],
    );
    const [row] = await c.query('select state from platform_api.billing_state($1::uuid)', [
      tenantId,
    ]);
    return String(row?.state);
  });
}

/**
 * Closes the tenant as the billing closes a trial that ended unpaid: `billing_advance`, which walks
 * over the tenants of every test file. The rows of the others are held meanwhile, and it passes held
 * rows over; what it does is kept only when it did it to this tenant alone.
 */
export async function closeByBilling(tenantId: string): Promise<void> {
  const state = await setUnpaid(tenantId, { trialEnded: 40 });
  if (state !== 'closed') throw new Error(`the trial counts as ${state}, not as closed`);
  for (let left = 20; left > 0; left -= 1) {
    const closed = await withConn('migrator', 'platform', async (others) => {
      await others.query('begin');
      try {
        await others.query(
          `select 1 from platform.tenant_billing where tenant_id <> $1::uuid
            order by tenant_id for update skip locked`,
          [tenantId],
        );
        return await withConn('migrator', 'platform', async (c) => {
          await c.query('begin');
          const rows = await c.query('select * from platform_api.billing_advance(1)');
          const alone = rows.length === 1 && rows[0]?.tenant_id === tenantId;
          await c.query(alone ? 'commit' : 'rollback');
          return alone;
        });
      } finally {
        await others.query('rollback');
      }
    });
    if (closed) return;
  }
  throw new Error('billing_advance did not come to the tenant');
}

export const statusOf = async (tenantId: string): Promise<string> =>
  withConn('migrator', 'platform', async (c) => {
    const [row] = await c.query('select status from platform.tenants where id = $1::uuid', [
      tenantId,
    ]);
    return String(row?.status);
  });

/** The context of a run; `payload` is that of the event that queued it, the schedule has none. */
export function contextOf(
  { tenantId, db }: ProfileTenant,
  commit: JobContext['commit'],
  payload?: JsonObject,
  signal: AbortSignal = new AbortController().signal,
): JobContext {
  const event = { id: newId(), topic: JOB_TOPIC, payload: payload ?? {}, createdAt: new Date() };
  return {
    job: 'advertising.business-profile',
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal,
    db,
    actor,
    idempotencyKey: `business-profile-test:${newId()}`,
    commit,
    ...(payload === undefined ? {} : { event }),
  };
}
