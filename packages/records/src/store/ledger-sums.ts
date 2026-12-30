// The sums of the ledger that take the monthly balances (`tenant.ledger_balances`, 1801) and the
// posted lines (`tenant.rt_ledger_line`, 1802) together (docs/design/part-18.md D5, D9, D10;
// docs/contracts/permissions.md §5.2). Each is ONE statement: a transaction is `READ COMMITTED` and
// gives every statement a snapshot of its own, so a posting that commits between two of them would be
// counted once, twice or on one side only.
//
// Nobody's rights are checked here and no rule of a caller is applied. Only `@erp/records/system`
// exports these functions, for `packages/server/src/ledger/balances.ts`, which answers for who asks.
//
// Both read what the posting trigger counts: every live posted line, of whatever record type.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';

type Tx = Pick<TenantReadTx | TenantWriteTx, 'query' | 'tenantId'>;

export interface PostedSumsQuery {
  legalEntityId: string;
  /** First days of the first and the last month taken whole. */
  months: { first: string; last: string } | null;
  /** Days outside those months, both ends included, that do not overlap. */
  edges: readonly { from: string; to: string }[];
  /** Only these accounts; an empty list has no sums. */
  accountIds?: readonly string[];
}
/** The sums of one account in minor units, exact: a sum of `bigint` columns may exceed one. */
export interface PostedSum {
  accountId: string;
  debit: bigint;
  credit: bigint;
}

/**
 * Debit and credit per account: the whole months from the balances, the edge days from the posted
 * lines. By account id; an account without either has no row.
 */
export async function postedSums(tx: Tx, q: PostedSumsQuery): Promise<PostedSum[]> {
  const params: unknown[] = [tx.tenantId, q.legalEntityId];
  const bind = (value: unknown, type: string) => `$${params.push(value)}::${type}`;
  const of = (alias: string) =>
    `${alias}.tenant_id = $1::uuid and ${alias}.legal_entity_id = $2::uuid`;
  const accounts = q.accountIds && bind(q.accountIds, 'uuid[]');
  const own = (alias: string) => (accounts ? ` and ${alias}.account_id = any(${accounts})` : '');

  const parts = q.edges.map(
    ({ from, to }) =>
      `select l.account_id, l.debit, l.credit from tenant.rt_ledger_line l
        where ${of('l')} and l.posted and l.deleted_at is null
          and l.entry_date between ${bind(from, 'date')} and ${bind(to, 'date')}${own('l')}`,
  );
  if (q.months) {
    const { first, last } = q.months;
    parts.push(
      `select b.account_id, b.debit, b.credit from tenant.ledger_balances b
        where ${of('b')} and b.month between ${bind(first, 'date')} and ${bind(last, 'date')}${own('b')}`,
    );
  }
  if (parts.length === 0) return [];
  const rows = await tx.query<{ account: string; debit: string; credit: string }>(
    `select p.account_id::text as account, coalesce(sum(p.debit), 0)::text as debit,
            coalesce(sum(p.credit), 0)::text as credit
       from (${parts.join(' union all ')}) p
      group by p.account_id
     having coalesce(sum(p.debit), 0) <> 0 or coalesce(sum(p.credit), 0) <> 0
      order by p.account_id`,
    params,
  );
  return rows.map((r) => ({
    accountId: r.account,
    debit: BigInt(r.debit),
    credit: BigInt(r.credit),
  }));
}

/** An account and month whose balance is not the sum of its posted lines; `null`: there is none. */
export interface BalanceDifference {
  legalEntityId: string;
  accountId: string;
  /** The month's first day. */
  month: string;
  stored: { debit: bigint; credit: bigint } | null;
  lines: { debit: bigint; credit: bigint } | null;
}

/**
 * Where the monthly balances and the sums of the posted lines differ, for one legal entity or for all
 * of the tenant: other amounts, a balance without lines (one of zero too), lines without a balance.
 * By entity, account and month; none is expected.
 */
export async function balanceDifferences(
  tx: Tx,
  legalEntityId?: string,
): Promise<BalanceDifference[]> {
  const params: unknown[] = [tx.tenantId];
  const entity = legalEntityId === undefined ? null : `$${params.push(legalEntityId)}::uuid`;
  const of = (alias: string) =>
    `${alias}.tenant_id = $1::uuid${entity ? ` and ${alias}.legal_entity_id = ${entity}` : ''}`;
  type Row = Record<'entity' | 'account' | 'month', string> &
    Record<'stored_debit' | 'stored_credit' | 'lines_debit' | 'lines_credit', string | null>;
  const rows = await tx.query<Row>(
    `with s as (
       select b.legal_entity_id, b.account_id, b.month, b.debit, b.credit
         from tenant.ledger_balances b where ${of('b')}
     ), l as (
       select l.legal_entity_id, l.account_id,
              -- As the trigger does it: without the time zone of the session.
              date_trunc('month', l.entry_date::timestamp)::date as month,
              coalesce(sum(l.debit), 0) as debit, coalesce(sum(l.credit), 0) as credit
         from tenant.rt_ledger_line l
        where ${of('l')} and l.posted and l.deleted_at is null
        group by 1, 2, 3
     )
     select coalesce(s.legal_entity_id, l.legal_entity_id)::text as entity,
            coalesce(s.account_id, l.account_id)::text as account,
            to_char(coalesce(s.month, l.month), 'YYYY-MM-DD') as month,
            s.debit::text as stored_debit, s.credit::text as stored_credit,
            l.debit::text as lines_debit, l.credit::text as lines_credit
       from s full join l on l.legal_entity_id = s.legal_entity_id
                         and l.account_id = s.account_id and l.month = s.month
      where s.debit is distinct from l.debit or s.credit is distinct from l.credit
      order by 1, 2, 3`,
    params,
  );
  const sums = (debit: string | null, credit: string | null) =>
    debit === null || credit === null ? null : { debit: BigInt(debit), credit: BigInt(credit) };
  return rows.map((r) => ({
    legalEntityId: r.entity,
    accountId: r.account,
    month: r.month,
    stored: sums(r.stored_debit, r.stored_credit),
    lines: sums(r.lines_debit, r.lines_credit),
  }));
}
