// What the tests of the journal's entrance share (TADSS15b): the tenants, accounts, campaigns and plans of
// the standard world (../attacks/cases.ts), changes in the kernel's form, and what the journal then holds.
import {
  type AdsPlatform,
  type Change,
  type ChangeAction,
  type ChangeBasis,
  changeKey,
  objectMarker,
  type PlanAd,
} from '@erp/ads';
import type { Json, TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { ChangeState } from '../../../src/advertising/changes/journal.ts';
import { MANAGED, put, putAccount } from '../figures-setup.ts';
import { inTx, tenant } from '../limits/setup.ts';

export const DAY = '2027-02-10';
export const BEFORE = '2027-02-10T11:00:00.000Z';
export const LATER = '2027-02-10T13:00:00.000Z';

export interface Account {
  id: string;
  platform: AdsPlatform;
}

const account = async (
  db: TenantDb,
  platform: AdsPlatform,
  managed: boolean,
): Promise<Account> => ({
  id: (await putAccount(db, { platform, status: 'active', ...(managed ? MANAGED : {}) })).id,
  platform,
});

/** An object of `account`, ours and active unless `over` says else; answers its id. */
export const putObject = async (
  db: TenantDb,
  { id }: Account,
  over: Record<string, Json> = {},
): Promise<string> =>
  (await put(db, 'ads_objects', { account_id: id, ours: true, ...over })).id as string;

/** A plan with a saved version; `version` is its newest. */
export const putPlan = async (db: TenantDb, version = 1): Promise<string> =>
  (await put(db, 'ads_plans', { current_version: version })).id as string;

/** T1 with a1 (Google, managed), a2 (Meta, managed), a3 (Google, connected), x1 and x3 and the plan q1. */
export async function firstTenant() {
  const db = await tenant();
  const a1 = await account(db, 'google', true);
  const a2 = await account(db, 'meta', true);
  const a3 = await account(db, 'google', false);
  const x1 = await putObject(db, a1);
  const x3 = await putObject(db, a3);
  return { db, a1, a2, a3, x1, x3, q1: await putPlan(db, 2) };
}

/** T2 with b1 (Google, managed), x2 and the plan q2. */
export async function secondTenant() {
  const db = await tenant();
  const b1 = await account(db, 'google', true);
  return { db, b1, x2: await putObject(db, b1), q2: await putPlan(db) };
}

/** A change with the key that belongs to it, but for what `over` says. */
export const changeOf = (
  { id: accountId, platform }: Account,
  basis: ChangeBasis,
  action: ChangeAction,
  over: Partial<Change> = {},
): Change => ({
  key: changeKey(accountId, basis, action),
  accountId,
  platform,
  action,
  basis,
  reason: { code: 'test', figures: {} },
  ...over,
});

export const setStatus = (
  objectId: string,
  status: 'active' | 'paused' | 'removed',
): ChangeAction => ({ kind: 'set_status', objectId, planKey: null, status });
export const setBudget = (objectId: string, fromMinor = 1_000, toMinor = 2_000): ChangeAction => ({
  kind: 'set_budget',
  objectId,
  fromMinor,
  toMinor,
});
export const planBasis = (planId: string, version = 1): ChangeBasis => ({
  kind: 'plan',
  planId,
  version,
});
export const staffBasis = (): ChangeBasis => ({ kind: 'staff', requestId: newId() });
export const testBasis = (n?: number | string): ChangeBasis => ({
  kind: 'test',
  testId: n === undefined ? newId() : `${newId()}:${n}`,
});

export const createCampaign = (
  { id, platform }: Account,
  planId: string,
  over: { planKey?: string; dailyMinor?: number } = {},
): Extract<ChangeAction, { kind: 'create_campaign' }> => {
  const { planKey = 'c1', dailyMinor = 1_000 } = over;
  const nowhere = { places: [], excludedPlaces: [], languages: ['en'], ageMin: null, ageMax: null };
  return {
    kind: 'create_campaign',
    planKey,
    marker: objectMarker(id, planId, planKey, null),
    endDay: '2027-03-05',
    campaign: {
      key: planKey,
      accountId: id,
      platform,
      kind: 'search',
      name: 'One',
      dailyMinor,
      startDay: DAY,
      endDay: null,
      bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 200 },
      targeting: { ...nowhere, gender: 'all', targets: [] },
      categories: [],
      localServices: false,
      negativeKeywords: ['free'],
    },
  };
};
export const createGroup = ({ id }: Account, planId: string, key = 'g1'): ChangeAction => ({
  kind: 'create_ad_group',
  planKey: `c1/${key}`,
  marker: objectMarker(id, planId, `c1/${key}`, null),
  parentKey: 'c1',
  endDay: '2027-03-05',
  group: { key, name: 'Group' },
});
export const createAd = (
  { id }: Account,
  planId: string,
  leadFormKey: string | null = null,
): ChangeAction => {
  const texts = { headlines: ['One'], longHeadlines: [], descriptions: ['Two'], primaryTexts: [] };
  const ad: PlanAd = {
    key: 'a1',
    finalUrl: 'https://example.com/',
    businessName: 'Example',
    ...texts,
    paths: [],
    callToAction: 'learn_more',
    images: [],
    logos: [],
    videos: [],
    leadFormKey,
    phone: null,
    productIds: [],
  };
  const marker = objectMarker(id, planId, 'c1/g1/a1', 'content');
  return { kind: 'create_ad', planKey: 'c1/g1/a1', marker, parentKey: 'c1/g1', ad };
};
export const createForm = ({ id }: Account, planId: string): ChangeAction => ({
  kind: 'create_lead_form',
  planKey: 'f1',
  marker: objectMarker(id, planId, 'f1', null),
  form: {
    key: 'f1',
    accountId: id,
    name: 'Form',
    headline: 'One',
    description: 'Two',
    privacyUrl: 'https://example.com/privacy',
    thankYouUrl: 'https://example.com/thanks',
    fields: ['email'],
  },
});

export interface Row {
  id: string;
  account_id: string;
  plan_id: string | null;
  key: string;
  action: ChangeAction;
  basis: ChangeBasis;
  reason: Change['reason'];
  raising: boolean;
  state: ChangeState;
  wait_reason: string | null;
  cancel_reason: string | null;
  next_at: Date | null;
  approved_by: string | null;
  undo_of: string | null;
  updated_at: Date;
}
/** The journal of the tenant, in the order it was written. */
export const journal = (db: TenantDb): Promise<Row[]> =>
  db.read((tx) =>
    tx.query<Row>(
      `select id, account_id, plan_id, change_key as key, action, basis, reason, raising, state,
              wait_reason, cancel_reason, next_at, approved_by, undo_of, updated_at
         from tenant.ads_changes where tenant_id = $1::uuid order by id`,
      [tx.tenantId],
    ),
  );

/** Puts a change into `state` as if the runner had brought it there. */
export async function bring(
  db: TenantDb,
  id: string,
  state: ChangeState,
  over: Record<string, Json> = {},
): Promise<void> {
  const sent = ['sending', 'unknown', 'applied', 'failed'].includes(state);
  const at = sent ? { sent_at: BEFORE, first_sent_at: BEFORE, attempt: 1 } : {};
  const set: Record<string, Json> = {
    state,
    wait_reason: state === 'waiting' ? 'funds' : null,
    cancel_reason: state === 'cancelled' ? 'stopped' : null,
    ...at,
    ...over,
  };
  const names = Object.keys(set);
  await inTx(db, (tx) =>
    tx.query(
      `update tenant.ads_changes c set (${names.join(', ')}) = (
         select ${names.map((name) => `r.${name}`).join(', ')}
           from jsonb_populate_record(c, $3::jsonb) r)
        where c.tenant_id = $1::uuid and c.id = $2::uuid`,
      [tx.tenantId, id, JSON.stringify(set)],
    ),
  );
}

export const setObject = (db: TenantDb, id: string, status: string): Promise<unknown> =>
  inTx(db, (tx) =>
    tx.query(
      'update tenant.ads_objects set status = $3 where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, id, status],
    ),
  );

/** How often each job of advertising was queued for the tenant, from whichever outbox holds it. */
export async function queued(db: TenantDb): Promise<Record<string, number>> {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const of = (table: string) =>
      `select topic from tenant.${table} where tenant_id = $1::uuid and topic like 'job.advertising.%'`;
    return c.query<{ topic: string; n: number }>(
      `select topic, count(*)::int as n from (${of('outbox')} union all ${of('outbox_v2')}) o
        group by topic`,
      [db.tenantId],
    );
  });
  return Object.fromEntries(rows.map(({ topic, n }) => [topic.replace('job.advertising.', ''), n]));
}
