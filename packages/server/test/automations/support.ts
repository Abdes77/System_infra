// Shared by the tests of `withVersion` and its files (TSI1S06): made-up automations with rows on
// the platform, the rows of a tenant, and stand-ins for the platform. The rows of an automation
// belong to no tenant and every worker shares one database, so each case has a key of its own and
// removes nothing.
import { randomBytes } from 'node:crypto';
import { type AutomationDef, type Content, defineAutomation } from '@erp/automations';
import {
  type AutomationStateRow,
  type AutomationTotals,
  type Change,
  commitChange,
  getTenantDb,
  type PlatformApi,
  type Row,
  type TenantWriteTx,
} from '@erp/db';
import { withConn } from '@erp/db/testing';
import {
  type AutomationServer,
  contentSha256,
  type PickedVersion,
  registerAutomation,
  withVersion,
} from '../../src/automations/index.ts';

export const ZERO = '00000000-0000-0000-0000-000000000000';

/** A made-up key: `t<16 random letters>.unit`. */
export const newKey = (): string =>
  `t${[...randomBytes(16)].map((b) => String.fromCharCode(97 + (b % 26))).join('')}.unit`;

/** An automation of this process with the base `{ prompt }`, one limit of each kind, registered. */
export function automation(
  prompt = 'own',
  key = newKey(),
  results: AutomationServer['results'] = async () => [],
): AutomationDef {
  const def = defineAutomation({
    key,
    format: 1,
    unit: 'case',
    parts: [{ key: 'prompt', purpose: 'What is asked', kind: 'text', maxChars: 200 }],
    base: { prompt },
    acts: ['store'],
    limits: [
      {
        code: 'other_page',
        kind: 'never',
        act: 'store',
        fact: 'same',
        op: 'is',
        why: 'Fixed when the run begins.',
        value: { fixed: true },
      },
      {
        code: 'not_on_page',
        kind: 'output',
        act: 'store',
        fact: 'on_page',
        op: 'is',
        value: { fixed: true },
      },
      {
        code: 'too_many',
        kind: 'most',
        act: 'store',
        fact: 'place',
        op: 'at_most',
        value: { fixed: 3 },
      },
    ],
    quietEnds: ['stop', 'taken_over'],
    failureCodes: ['answer_not_readable'],
    figures: [
      { key: 'kept', type: 'ratio', better: 'more', after: 336, names: 'winner' },
      { key: 'opened', type: 'share', better: 'more', after: 24, early: true },
      { key: 'grade', type: 'grade', better: 'more', after: 2 },
    ],
  });
  registerAutomation(def, { results });
  return def;
}

const FINE = { same: true, on_page: true, place: 1 };
export const ACTS = {
  fine: { name: 'store', facts: FINE },
  touch: { name: 'store', facts: { ...FINE, same: false } },
  output: { name: 'store', facts: { ...FINE, on_page: false } },
  most: { name: 'store', facts: { ...FINE, place: 4 } },
  missing: { name: 'store', facts: { same: true, on_page: true } },
  unknown: { name: 'send', facts: FINE },
} as const;

// ---------- the platform ----------

const platform = <R extends Row>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

export interface Planted {
  origin?: 'code' | 'improver' | 'staff';
  state?: string;
  setAside?: boolean;
  format?: number;
}
export async function addVersion(
  key: string,
  number: number,
  content: Content,
  over: Planted = {},
): Promise<void> {
  await platform(
    `insert into platform.automation_versions
       (key, number, origin, format, content, sha256, state, set_aside)
     values ($1, $2::int, $3, $4::int, $5::text::jsonb, $6, $7, $8::boolean)`,
    [
      key,
      number,
      over.origin ?? 'staff',
      over.format ?? 1,
      JSON.stringify(content),
      contentSha256(content),
      over.state ?? 'kept',
      over.setAside ?? false,
    ],
  );
}
export const pointTo = (key: string, inUse: number, previous: number | null = null) =>
  platform(
    `insert into platform.automations (key, in_use, previous) values ($1, $2::int, $3::int)
     on conflict (key) do update set in_use = excluded.in_use, previous = excluded.previous`,
    [key, inUse, previous],
  );
export const setState = (key: string, number: number, state: string) =>
  platform('update platform.automation_versions set state = $3 where key = $1 and number = $2', [
    key,
    number,
    state,
  ]);
/** The switch of the automation, or of one tenant for it. Never the one for all automations. */
export const setSwitch = (
  key: string,
  on: { base?: boolean; freeze?: boolean },
  tenantId?: string,
) =>
  platform(
    `insert into platform.automation_switches (scope, key, tenant_id, base, "freeze")
     values ($1, $2, $3::uuid, $4::boolean, $5::boolean)
     on conflict (scope, key, tenant_id) do update
       set base = excluded.base, "freeze" = excluded."freeze"`,
    [
      tenantId ? 'tenant' : 'automation',
      key,
      tenantId ?? ZERO,
      on.base ?? false,
      on.freeze ?? false,
    ],
  );

/** An automation whose base is version 1, with staff's version 2 in use. */
export async function planted(
  results?: AutomationServer['results'],
  key = newKey(),
): Promise<AutomationDef> {
  const def = automation('own', key, results);
  await pointTo(def.key, 2, 1);
  await addVersion(def.key, 1, def.base, { origin: 'code' });
  await addVersion(def.key, 2, { prompt: 'two' }, { state: 'in_use' });
  return def;
}

export interface TotalsRow extends Omit<AutomationTotals, 'dueAt'>, Record<string, unknown> {
  number: number;
  trial: string;
  stage: number;
  day: string;
  seq: number;
  dueAt: string | null;
}
export const totalsOf = (key: string, tenantId: string) =>
  platform<TotalsRow>(
    `select number, trial_id::text as trial, stage, day::text as day, seq::int as seq, units,
            counted, runs, failures, touches, mosts, quiet, pairs, figures,
            to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "dueAt"
       from platform.automation_totals where key = $1 and tenant_id = $2::uuid
      order by day, number, trial_id, stage`,
    [key, tenantId],
  );

// ---------- the tenant ----------

export interface Unit extends Record<string, unknown> {
  unit: string;
  number: number;
  runs: number;
  failures: number;
  touches: number;
  mosts: number;
  tokens: number;
  quiet: string[];
}
export const unitsOf = (key: string, tenantId: string) =>
  getTenantDb(tenantId).read((tx) =>
    tx.query<Unit>(
      `select unit, number, runs, failures, touches, mosts, tokens::int as tokens, quiet
         from tenant.automation_units where tenant_id = $1::uuid and key = $2
        order by unit, number, trial_id`,
      [tx.tenantId, key],
    ),
  );
export const auditOf = (tenantId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    const rows: { action: string; object_kind: string; object_id: string; detail: unknown }[] = [];
    for (const table of ['tenant.audit_log', 'tenant.audit_log_v2']) {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
      rows.push(
        ...(await c.query<(typeof rows)[number]>(
          `select action, object_kind, object_id, detail from ${table}
            where tenant_id = $1::uuid order by id`,
          [tenantId],
        )),
      );
    }
    return rows;
  });
/** The own records of this part: a run whose failure or touch was not stored with its change. */
export const ownRecords = async (tenantId: string) =>
  (await auditOf(tenantId)).filter((a) => a.action === 'automations.unit.failed');

/** A change of an automation; its audit row says that it was committed. */
export const aChange = <T>(
  apply: (tx: TenantWriteTx) => Promise<T>,
  after: () => void = () => {},
): Change<T> => ({
  actor: { userId: null, staffId: null, requestId: 'test' },
  action: 'test.automation',
  object: { kind: 'test', id: 'x' },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events: () => {
    after();
    return [{ topic: 'test.automation', payload: {} }];
  },
});
export const ownChanges = async (tenantId: string) =>
  (await auditOf(tenantId)).filter((a) => a.action === 'test.automation').length;

/** `withVersion` for a unit with a signal nobody aborts. */
export const runUnit = <T>(
  key: string,
  tenantId: string,
  run: (v: PickedVersion) => Promise<T>,
  unit = 'u1',
) => withVersion({ tenantId, key, unit, signal: new AbortController().signal }, run);
/** The simplest automation: it stores its change and notes that all went well. */
export const goodRun = (key: string, tenantId: string, unit = 'u1') =>
  runUnit(
    key,
    tenantId,
    async (v) => {
      await commitChange(
        getTenantDb(tenantId),
        aChange((tx) => v.noteRun(tx, { ok: true })),
      );
      return v.number;
    },
    unit,
  );

/** An error whose text must never be logged. */
export const secretError = (code = 'ECONNREFUSED') =>
  Object.assign(new Error('a text of a tenant'), { code });

// ---------- stand-ins ----------

export type Platform = Pick<
  PlatformApi,
  'automation_state' | 'automation_content' | 'automation_totals_put'
>;
export interface FakeVersion {
  number: number;
  content: Content;
  origin?: 'code' | 'improver' | 'staff';
  state?: string;
}
export const head = (v: FakeVersion): AutomationStateRow['inUse'] => ({
  number: v.number,
  origin: v.origin ?? 'staff',
  sha256: contentSha256(v.content),
  format: 1,
  state: v.state ?? 'in_use',
  limitsRev: 0,
});
export const stateRow = (
  inUse: FakeVersion,
  previous: FakeVersion | null = null,
  over: Partial<AutomationStateRow> = {},
): AutomationStateRow => ({
  rev: 1,
  inUse: head(inUse),
  previous: previous && head(previous),
  freeze: false,
  base: false,
  returnedBases: [],
  now: '2026-12-24T08:00:00.000Z',
  ...over,
});
export const never = <T>(): Promise<T> => new Promise<T>(() => {});
