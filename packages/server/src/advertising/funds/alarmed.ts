/**
 * Which alarms of invoices stand (track TADY, contract section 7): an invoice is read many times, by
 * tries, events and the jobs, and each reading finds the same fault again. Staff are told once of one
 * invoice and one cause; a cause that was gone and comes back is told of again.
 *
 * `ads_funding.alarms` keeps it, not the ledger: an invoice that does not match writes nothing there.
 */
import {
  getTenantDb,
  type TenantDb,
  TenantNotFoundError,
  type TenantWriteTx,
  WrongRegionError,
} from '@erp/db';
import type { FundsAlarmCode } from './alarm.ts';
import { lockFunding, type Reader } from './book.ts';
import { chargeOfInvoice } from './charges.ts';
import { changeFunds, fundsActor } from './deps.ts';

const STANDING = 'select alarms from tenant.ads_funding where tenant_id = $1::uuid';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const keyOf = (code: FundsAlarmCode, invoiceId: string): string => `${code}:${invoiceId}`;

async function standing(db: Reader): Promise<string[]> {
  const [row] = await db.query<{ alarms: string[] }>(STANDING, [db.tenantId]);
  return row?.alarms ?? [];
}

/** An alarm of an invoice that stands: staff were told of it, and nothing has put it right. */
export interface StandingAlarm {
  code: 'invoice_mismatch' | 'paid_without_money';
  invoiceId: string;
}

/** What stands now, by invoice. */
export async function standingAlarms(db: Reader): Promise<StandingAlarm[]> {
  return (await standing(db))
    .map((key) => {
      const [code, invoiceId = ''] = key.split(':');
      return { code: code as StandingAlarm['code'], invoiceId };
    })
    .sort((a, b) => a.invoiceId.localeCompare(b.invoiceId));
}

/**
 * Remembers what is wrong with the invoice now (null: nothing) in place of what was. True when staff
 * have not been told of it: raise it after the commit. Call it under the lock on `ads_funding`.
 */
export async function noteAlarm(
  tx: TenantWriteTx,
  invoiceId: string,
  code: FundsAlarmCode | null,
): Promise<boolean> {
  const before = await standing(tx);
  const ofOthers = before.filter((key) => !key.endsWith(`:${invoiceId}`));
  const after = code === null ? ofOthers : [...ofOthers, keyOf(code, invoiceId)];
  const isNew = code !== null && !before.includes(keyOf(code, invoiceId));
  if (isNew || after.length < before.length) {
    await tx.query(
      `update tenant.ads_funding set alarms = $2::text[], updated_at = now()
        where tenant_id = $1::uuid`,
      [tx.tenantId, after],
    );
  }
  return isNew;
}

/**
 * The tenant that remembers the alarm of an invoice whose customer leads to none: the one whose
 * charge holds it. The metadata only says where to look, since it can be edited at Stripe; it can also
 * name a tenant that was deleted since, or one that another region serves.
 */
async function holderOf(
  invoiceId: string,
  namedTenantId: string | undefined,
): Promise<TenantDb | null> {
  if (!namedTenantId || !UUID.test(namedTenantId)) return null;
  const db = getTenantDb(namedTenantId.toLowerCase());
  try {
    return (await db.read((tx) => chargeOfInvoice(tx, invoiceId, undefined))) && db;
  } catch (error) {
    if (error instanceof TenantNotFoundError || error instanceof WrongRegionError) return null;
    throw error;
  }
}

/**
 * Whether staff must be told that an invoice belongs to no charge, and remembers it. One that names
 * no tenant of ours can be remembered nowhere: it is told of at each event.
 */
export async function isNewStranger(
  db: TenantDb | null,
  invoiceId: string,
  namedTenantId: string | undefined,
): Promise<boolean> {
  const keeper = db ?? (await holderOf(invoiceId, namedTenantId));
  if (!keeper) return true;
  const key = keyOf('invoice_mismatch', invoiceId);
  // First without the lock, so that a repeated call writes no audit row.
  if ((await keeper.read(standing)).includes(key)) return false;
  return changeFunds(keeper, fundsActor(), {
    action: 'advertising.funds.alarm_noted',
    apply: async (tx) => {
      await lockFunding(tx);
      return noteAlarm(tx, invoiceId, 'invoice_mismatch');
    },
    audit: () => ({ invoiceId, alarm: 'invoice_mismatch' }),
  });
}
