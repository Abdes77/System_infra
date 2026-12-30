// The rows of `tenant.ads_accounts` as the code reads them (Q41.1111). Every id is looked up among the
// rows of the tenant of the transaction, so another tenant's id reads as one that does not exist.

import type { AdsPlatform } from '@erp/ads';
import {
  type Change,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { checkedMinor } from '../limits/money.ts';

export type AccountStatus = 'requested' | 'active' | 'lost_access' | 'closed';

/** All columns. Instants are ISO texts in UTC, days `YYYY-MM-DD`, money whole minor units of `currency`. */
export interface AdsAccountRow {
  tenantId: string;
  id: string;
  origin: 'managed' | 'connected';
  connectionId: string | null;
  platform: AdsPlatform;
  externalId: string | null;
  parentExternalId: string | null;
  identityId: string | null;
  name: string;
  currency: string;
  timeZone: string;
  status: AccountStatus;
  closedAt: string | null;
  mode: 'automatic' | 'approve' | 'suggest' | null;
  usable: boolean;
  payable: boolean | null;
  needs: string | null;
  needsWho: 'tenant' | 'staff' | null;
  needsFrom: string | null;
  stoppedAt: string | null;
  stopCause: string | null;
  pausedUntilFixed: boolean;
  resumePlan: unknown;
  capMinor: number | null;
  /** As it is stored: only `limits/cap.ts` reads and makes what is in it. Never for a customer. */
  capReading: unknown;
  spentArchivedMinor: number;
  openedAt: string | null;
  firstActiveAt: string | null;
  structureReadAt: string | null;
  figuresReadAt: string | null;
  figuresThrough: string | null;
  bookedThrough: string | null;
  accessErrorAt: string | null;
  nextWatchAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const INSTANTS = [
  'closedAt',
  'stoppedAt',
  'openedAt',
  'firstActiveAt',
  'structureReadAt',
  'figuresReadAt',
  'accessErrorAt',
  'nextWatchAt',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof AdsAccountRow)[];

/** What `toAccount` reads, for a `select` or a `returning`. */
export const ACCOUNT_COLUMNS = `tenant_id as "tenantId", id, origin, connection_id as "connectionId", platform,
  external_id as "externalId", parent_external_id as "parentExternalId",
  identity_id as "identityId", name, currency, time_zone as "timeZone", status,
  closed_at as "closedAt", mode, usable, payable, needs, needs_who as "needsWho",
  needs_from as "needsFrom", stopped_at as "stoppedAt", stop_cause as "stopCause",
  paused_until_fixed as "pausedUntilFixed", resume_plan as "resumePlan",
  cap_minor::text as "capMinor", cap_reading as "capReading",
  spent_archived_minor::text as "spentArchivedMinor", opened_at as "openedAt", first_active_at as "firstActiveAt",
  structure_read_at as "structureReadAt", figures_read_at as "figuresReadAt",
  figures_through::text as "figuresThrough", booked_through::text as "bookedThrough",
  access_error_at as "accessErrorAt", next_watch_at as "nextWatchAt",
  created_at as "createdAt", updated_at as "updatedAt"`;

/** A row read with `ACCOUNT_COLUMNS`. */
export function toAccount(row: Record<string, unknown>): AdsAccountRow {
  const cap = row.capMinor;
  return {
    ...row,
    ...Object.fromEntries(
      INSTANTS.map((name) => [name, (row[name] as Date | null)?.toISOString() ?? null]),
    ),
    capMinor: cap === null ? null : checkedMinor(Number(cap), 'a stored cap'),
    spentArchivedMinor: checkedMinor(Number(row.spentArchivedMinor), 'the spending of before'),
  } as AdsAccountRow;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isAccountId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

/** Every account of the tenant inside a transaction, closed ones too, in order of id. */
export async function accountsIn(tx: TenantReadTx | TenantWriteTx): Promise<AdsAccountRow[]> {
  const rows = await tx.query(
    `select ${ACCOUNT_COLUMNS} from tenant.ads_accounts where tenant_id = $1::uuid order by id`,
    [tx.tenantId],
  );
  return rows.map(toAccount);
}

/** One account of the tenant; null for an id that is not its own, or no id at all. */
export async function readAccount(db: TenantDb, id: string): Promise<AdsAccountRow | null> {
  if (!isAccountId(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query(
      `select ${ACCOUNT_COLUMNS} from tenant.ads_accounts
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return row === undefined ? null : toAccount(row);
}

/** The tenant's accounts in order of id: those that are not closed, with `closed` all of them. */
export async function readAccounts(
  db: TenantDb,
  { closed = false }: { closed?: boolean } = {},
): Promise<AdsAccountRow[]> {
  const all = await db.read(accountsIn);
  return closed ? all : all.filter((account) => account.status !== 'closed');
}

/**
 * Locks these accounts for the rest of the transaction, in order of id whatever the order given, and
 * answers them so; an id that is not this tenant's is left out. The caller holds nothing that comes
 * after the accounts, and the tenant's lock (`lockSettings`) when it needs that at all: a page of
 * figures does not (`sync/figures-store.ts`).
 */
export async function lockAccounts(
  tx: TenantWriteTx,
  ids: readonly string[],
): Promise<AdsAccountRow[]> {
  const rows = await tx.query(
    `select ${ACCOUNT_COLUMNS} from tenant.ads_accounts
      where tenant_id = $1::uuid and id = any($2::uuid[]) order by id for update`,
    [tx.tenantId, ids.filter(isAccountId)],
  );
  return rows.map(toAccount);
}

/** Locks one account; `not_found` for an id that is not this tenant's. The locks as `lockAccounts`. */
export async function lockAccount(tx: TenantWriteTx, id: string): Promise<AdsAccountRow> {
  const [row] = await lockAccounts(tx, [id]);
  if (row === undefined) throw new ValidationError([{ path: 'accountId', code: 'not_found' }]);
  return row;
}

/** Thrown in the `apply` of a `commitUnless`: nothing is written, and `value` is the answer. */
export class NoChange<T> extends Error {
  constructor(readonly value: T) {
    super('there is nothing to change');
    this.name = 'NoChange';
  }
}

/**
 * `commitChange` for a change of which only the locked rows say whether there is one. `E` is what
 * `NoChange` carries, where that is no `T`: `null` for "another was first".
 */
export async function commitUnless<T, E = T>(db: TenantDb, change: Change<T>): Promise<T | E> {
  try {
    return await commitChange(db, change);
  } catch (error) {
    if (error instanceof NoChange) return error.value as E;
    throw error;
  }
}
