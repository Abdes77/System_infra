// The only way the row of a managed account appears (Q41.1122): an account that was opened below our
// own manager account for this tenant. It is written in a change of its own and not in the caller's,
// because its route is claimed before the commit and given back when that fails (`withRoute`).
import { type Actor, type TenantDb, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { isCurrency, isTimeZone } from '@erp/money';
import { lockSettings } from '../core/settings.ts';
import { budgetRow } from '../limits/share.ts';
import type { AdsPlatform } from '../wire.ts';
import { accountEvent, needsExternalId } from './life.ts';
import { checkAccountId, routeText, withRoute } from './routes.ts';
import {
  ACCOUNT_COLUMNS,
  type AdsAccountRow,
  accountsIn,
  commitUnless,
  isAccountId,
  NoChange,
  readAccount,
  toAccount,
} from './rows.ts';

export interface ManagedAccountInput {
  /** A `newId()` of the caller, who may have claimed a route for it already; made here when left out. */
  accountId?: string;
  platform: AdsPlatform;
  /** Null only for one that is `requested` and has no id at the platform yet. */
  externalId: string | null;
  parentExternalId?: string | null;
  name: string;
  currency: string;
  timeZone: string;
  status: 'requested' | 'active';
  /** Refused: a managed account has none, we reach it with our own sign-in. */
  connectionId?: string | null;
}

const PLATFORMS: ReadonlySet<string> = new Set<AdsPlatform>([
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
  'amazon',
]);
const PARENT = /^[\x21-\x7e]{1,200}$/;

const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);

/** Refuses what is wrong whatever the tenant has. */
function checkInput(db: TenantDb, id: string, input: ManagedAccountInput): void {
  const { platform, externalId, parentExternalId, name, status } = input;
  if ((input.connectionId ?? null) !== null) throw refuse('connectionId', 'not_allowed');
  // The limit of the budget has the tenant's id where that of an account has the account's.
  if (!isAccountId(id) || id === db.tenantId) {
    throw refuse('accountId', 'invalid_value');
  }
  if (!PLATFORMS.has(platform)) throw refuse('platform', 'invalid_value');
  if (status !== 'requested' && status !== 'active') throw refuse('status', 'invalid_value');
  needsExternalId(status, externalId);
  if (externalId !== null) checkAccountId(platform, externalId);
  if ((parentExternalId ?? null) !== null && !PARENT.test(parentExternalId as string)) {
    throw refuse('parentExternalId', 'invalid_value');
  }
  if (typeof name !== 'string' || [...name].length > 200) throw refuse('name', 'invalid_value');
  // Also one whose digits nobody knows: its amounts could not be written for the platform.
  if (!isCurrency(input.currency)) throw refuse('currency', 'currency_unknown');
  if (!isTimeZone(input.timeZone)) throw refuse('timeZone', 'time_zone_unknown');
}

/** The row that has the id already, when it was registered with the same values. */
function sameAccount(row: AdsAccountRow, input: ManagedAccountInput): AdsAccountRow {
  const same =
    row.origin === 'managed' &&
    row.platform === input.platform &&
    row.externalId === input.externalId &&
    row.parentExternalId === (input.parentExternalId ?? null) &&
    row.name === input.name &&
    row.currency === input.currency &&
    row.timeZone === input.timeZone &&
    // It may have gone on from `requested` since; nobody makes it active by registering it again.
    (input.status === 'requested' || row.status !== 'requested');
  if (!same) throw refuse('accountId', 'exists_with_other_values');
  return row;
}

/** Writes the row under the tenant's lock, or throws what stands against it. */
async function writeRow(
  tx: TenantWriteTx,
  id: string,
  input: ManagedAccountInput,
): Promise<AdsAccountRow> {
  const { wanted } = await lockSettings(tx);
  const accounts = await accountsIn(tx);
  const there = accounts.find((a) => a.id === id);
  if (there !== undefined) throw new NoChange(sameAccount(there, input));
  const { platform, externalId, currency } = input;
  const open = accounts.filter((a) => a.platform === platform && a.status !== 'closed');
  if (open.some((a) => a.origin === 'managed')) throw refuse('platform', 'managed_exists');
  const text = (id_: string) =>
    routeText('account', { platform, externalId: id_, namedAs: undefined });
  if (
    externalId !== null &&
    open.some((a) => a.externalId && text(a.externalId) === text(externalId))
  ) {
    throw refuse('externalId', 'already_open');
  }
  const budget = (await budgetRow(tx))?.currency ?? wanted?.currency ?? currency;
  if (budget !== currency) throw refuse('currency', 'not_the_budget_currency');
  const [row] = await tx.query(
    `insert into tenant.ads_accounts
       (tenant_id, id, origin, platform, external_id, parent_external_id, name, currency, time_zone,
        status)
     values ($1::uuid, $2::uuid, 'managed', $3, $4, $5, $6, $7, $8, $9)
     returning ${ACCOUNT_COLUMNS}`,
    [
      tx.tenantId,
      id,
      platform,
      externalId,
      input.parentExternalId ?? null,
      input.name,
      currency,
      input.timeZone,
      input.status,
    ],
  );
  return toAccount(row as Record<string, unknown>);
}

/**
 * Registers a managed account of the tenant and answers its row. The same id again with the same
 * values answers the row that is there; so a caller that got no answer asks again with its id. It is
 * never called inside a transaction.
 *
 * Refused with a `ValidationError`: a connection, an unknown currency or zone, `active` without an id
 * at the platform, a second managed account of the platform that is not closed, an account the tenant
 * has open already, another currency than that of the tenant's budget (the one in force, else the one
 * asked for), an id that is there with other values. `AccountInUse`: another tenant holds it. Its
 * limit is not made here (`openLimit`): without one nothing can be spent.
 */
export async function registerManagedAccount(
  db: TenantDb,
  actor: Actor,
  input: ManagedAccountInput,
): Promise<AdsAccountRow> {
  const id = input.accountId ?? newId();
  checkInput(db, id, input);
  // Before the claim, so that asking again changes nothing at all.
  const there = await readAccount(db, id);
  if (there !== null) return sameAccount(there, input);
  const { platform, externalId, currency, timeZone, status } = input;
  const commit = () =>
    commitUnless<AdsAccountRow>(db, {
      actor,
      action: 'advertising.account.register',
      object: { kind: 'advertising.account', id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => writeRow(tx, id, input),
      audit: () => ({ platform, externalId, currency, timeZone, status }),
      events: (row) => [accountEvent(row)],
    });
  if (externalId === null) return commit();
  return withRoute(db, { platform, kind: 'account', externalId, accountId: id }, commit);
}
