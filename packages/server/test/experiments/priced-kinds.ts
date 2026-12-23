// Kinds of test whose versions say their own price and discount, held to two limits of the staff,
// and the staff's list of such a kind, written straight to the table.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { FactValue, LimitSpec } from '@erp/experiment-rules';
import type { Json, Scope, TestVersion, VersionKey } from '@erp/experiments';
import { goal } from '../../../server-admin/test/experiments/stories/input.ts';
import {
  defineTestKind,
  removeTestKindForTests,
  type TestKind,
} from '../../src/experiments/kinds.ts';

const limit = (
  over: Pick<LimitSpec, 'code' | 'kind' | 'fact' | 'op'>,
  suggested: number,
): LimitSpec => ({ ...over, act: 'use', value: { staff: true, type: 'number', suggested } });
const LIMITS = [
  limit({ code: 'price_floor', kind: 'never', fact: 'price', op: 'at_least' }, 500),
  limit({ code: 'discount_most', kind: 'most', fact: 'discount', op: 'at_most' }, 50),
];

const kinds: string[] = [];
type Known = { price?: number; discount?: number };

/** Defines a kind of its own key; answers the key. */
export function pricedKind(scope: Scope, over: Partial<TestKind> = {}): string {
  const key = over.key ?? `priced.${newId().replaceAll('-', '')}`;
  if (!kinds.includes(key)) kinds.push(key);
  defineTestKind({
    family: 'price',
    scope,
    delivery: 'drawn',
    watchedBy: 'engine',
    confirmsMissing: false,
    acts: ['use'],
    limits: LIMITS,
    goals: () => [goal('booked_14d')],
    minDays: 14,
    maxDays: 60,
    current: async () => null,
    facts: async (_read, { content }) => content as Known,
    ...over,
    key,
  });
  return key;
}

/** The versions `a`, `b`, … with these facts; one without a price costs 1,000. */
export const priced = (...known: Known[]): TestVersion[] =>
  known.map((facts, i) => ({
    key: 'abcd'.charAt(i) as VersionKey,
    ref: `ref-${i}`,
    content: { price: 1_000, discount: 0, ...facts } as Json,
    droppedAt: null,
    dropCode: null,
  }));

const asOwner = <R extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Staff save this whole list; answers its revision. */
export async function saveList(
  kind: string,
  values: Readonly<Record<string, FactValue>>,
): Promise<number> {
  const [row] = await asOwner<{ rev: number }>(
    `insert into platform.experiment_kinds as k
       (kind, limits, limits_rev, rev, confirmed_at, confirmed_by)
     values ($1, $2::text::jsonb, 1, 1, now(), $3::uuid)
     on conflict (kind) do update
       set limits = excluded.limits, limits_rev = k.limits_rev + 1, rev = k.rev + 1
     returning limits_rev as rev`,
    [kind, JSON.stringify(values), newId()],
  );
  return (row as { rev: number }).rev;
}

/** What the platform counted for the kind, over the days. */
export const touchesOf = (kind: string) =>
  asOwner<{ testId: string; tenantId: string | null; version: string; code: string; n: number }>(
    `select test_id::text as "testId", tenant_id::text as "tenantId", version, code,
            sum(count)::int as n
       from platform.experiment_touches where kind = $1
      group by 1, 2, 3, 4 order by 3, 4`,
    [kind],
  );

/** Takes the kinds away again, with their lists, counts and tests of the platform. */
export async function forgetPricedKinds(): Promise<void> {
  for (const kind of kinds) removeTestKindForTests(kind);
  await asOwner(
    `delete from platform.experiment_events e using platform.experiments t
      where t.id = e.test_id and t.kind = any($1::text[])`,
    [kinds],
  );
  for (const table of ['experiments', 'experiment_touches', 'experiment_kinds']) {
    await asOwner(`delete from platform.${table} where kind = any($1::text[])`, [kinds]);
  }
}
