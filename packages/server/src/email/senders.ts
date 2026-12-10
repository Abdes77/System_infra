// The senders of a workspace (design part 9, 2.25 and 4.4): addresses such as
// `invoices@acme.com` on the workspace's verified sending domains, one of them the default.
// Rows live in `tenant.email_senders`; each change is one `commitChange` writing its audit row
// and event (`email_sender.create`, `update`, `remove`). A sender may be created only on a domain
// of this tenant whose platform row is `verified`. Refusals are `EmailSenderRefused` (the issue's
// path and code) and `EmailSenderConflict` (`address_taken`); a sender the tenant does not hold
// is `null` or false. The procedures of `../procedures/email.ts` map them to the API's errors.
import { type Actor, commitChange, getTenantDb, type Json } from '@erp/db';
import { emailDomainsOf, normaliseEmailDomain } from './domains.ts';
import { plausibleAddress } from './sender.ts';

/** The member of the input a refusal names, and its code. */
export type EmailSenderRefusal =
  | { path: 'domain'; code: 'domain_not_verified' }
  | { path: 'localPart'; code: 'invalid_local_part' }
  | { path: 'displayName'; code: 'invalid_display_name' }
  | { path: 'replyTo' | 'alertEmail'; code: 'invalid_address' }
  | { path: 'id'; code: 'invalid_id' | 'id_taken' };

/** A refused sender change: the issue's path and code. */
export class EmailSenderRefused extends Error {
  readonly path: EmailSenderRefusal['path'];
  readonly code: EmailSenderRefusal['code'];
  constructor(refusal: EmailSenderRefusal) {
    super(`email: sender refused (${refusal.path}: ${refusal.code})`);
    this.name = 'EmailSenderRefused';
    this.path = refusal.path;
    this.code = refusal.code;
  }
}

/** The address is another sender's already. */
export class EmailSenderConflict extends Error {
  constructor(readonly reason: 'address_taken') {
    super(`email: sender conflict (${reason})`);
    this.name = 'EmailSenderConflict';
  }
}

/** Thrown inside a change to roll it back when the tenant holds no such sender. */
class NoSuchSender extends Error {}

/** A sender as the API shows it. */
export interface EmailSenderView {
  id: string;
  address: string;
  displayName: string;
  replyTo: string | null;
  isDefault: boolean;
  domainStatus: 'pending' | 'verified' | 'failed' | 'missing';
}

export interface NewEmailSender {
  id: string;
  localPart: string;
  domain: string;
  displayName: string;
  replyTo?: string | null | undefined;
  isDefault?: boolean | undefined;
}

export interface EmailSenderPatch {
  displayName?: string | undefined;
  replyTo?: string | null | undefined;
  isDefault?: boolean | undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The check of `email_senders.local_part` (migration 0911). */
const LOCAL_PART = /^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$/;
/** The longest display name (the column's check). */
export const SENDER_NAME_MAX = 80;
/** C0 and C1 control characters (U+0085 NEXT LINE among them) and the Unicode line separators. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** True for a sender id the table takes: a UUID in any case is read as lower case. */
export const senderIdOf = (id: unknown): string | null =>
  typeof id === 'string' && UUID.test(id.toLowerCase()) ? id.toLowerCase() : null;

function cleanName(value: string): string {
  const name = value.trim();
  if (name.length === 0 || name.length > SENDER_NAME_MAX || CONTROL.test(name)) {
    throw new EmailSenderRefused({ path: 'displayName', code: 'invalid_display_name' });
  }
  return name;
}

/** A reply address trimmed and checked like the tenant path's; null clears it. */
export function cleanReplyTo(
  value: string | null,
  path: 'replyTo' | 'alertEmail' = 'replyTo',
): string | null {
  if (value === null) return null;
  const address = value.trim();
  if (!plausibleAddress(address)) throw new EmailSenderRefused({ path, code: 'invalid_address' });
  return address;
}

interface SenderRow {
  id: string;
  local_part: string;
  domain: string;
  display_name: string;
  reply_to: string | null;
  is_default: boolean;
}

const COLUMNS = `id::text as id, local_part, domain, display_name, reply_to, is_default`;

/** The tenant's senders by address, each with the status of its domain. */
export async function listEmailSenders(tenantId: string): Promise<EmailSenderView[]> {
  const [rows, domains] = await Promise.all([
    getTenantDb(tenantId).read((tx) =>
      tx.query<SenderRow & Record<string, unknown>>(
        `select ${COLUMNS} from tenant.email_senders where tenant_id = $1::uuid
          order by domain, local_part`,
        [tx.tenantId],
      ),
    ),
    emailDomainsOf(tenantId),
  ]);
  const status = new Map(domains.map((d) => [d.domain, d.status]));
  return rows.map((r) => ({
    id: r.id,
    address: `${r.local_part}@${r.domain}`,
    displayName: r.display_name,
    replyTo: r.reply_to,
    isDefault: r.is_default,
    domainStatus: status.get(r.domain) ?? 'missing',
  }));
}

/** True when the tenant holds a sender of this id. */
export async function emailSenderExists(tenantId: string, id: string): Promise<boolean> {
  const key = senderIdOf(id);
  if (!key) return false;
  const rows = await getTenantDb(tenantId).read((tx) =>
    tx.query(`select 1 from tenant.email_senders where tenant_id = $1::uuid and id = $2::uuid`, [
      tx.tenantId,
      key,
    ]),
  );
  return rows.length > 0;
}

/**
 * Serialises the default changes of one tenant for the rest of the transaction: two changes that
 * each clear the other default and set their own would otherwise both pass the clearing, and the
 * second would break the one-default index.
 */
async function lockDefault(
  tx: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  tenantId: string,
) {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `email_senders.default:${tenantId}`,
  ]);
}

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/**
 * Adds a sender on one of the tenant's verified domains. `domain_not_verified` for a domain the
 * tenant does not hold or one that is not verified; `EmailSenderConflict` when the address is
 * another sender's. `isDefault` clears the other default in the same change. A repeat of the id
 * with the same address changes nothing and answers the same id.
 */
export async function createEmailSender(
  tenantId: string,
  actor: Actor,
  input: NewEmailSender,
): Promise<{ id: string }> {
  const id = senderIdOf(input.id);
  if (!id) throw new EmailSenderRefused({ path: 'id', code: 'invalid_id' });
  const localPart = input.localPart.trim().toLowerCase();
  if (!LOCAL_PART.test(localPart)) {
    throw new EmailSenderRefused({ path: 'localPart', code: 'invalid_local_part' });
  }
  const displayName = cleanName(input.displayName);
  const replyTo = input.replyTo == null ? null : cleanReplyTo(input.replyTo);
  const domain = normaliseEmailDomain(input.domain);
  const held = (await emailDomainsOf(tenantId)).find(
    (d) => d.domain === domain && d.tenantId === tenantId,
  );
  if (held?.status !== 'verified') {
    throw new EmailSenderRefused({ path: 'domain', code: 'domain_not_verified' });
  }
  const isDefault = input.isDefault === true;
  try {
    return await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'email_sender.create',
      object: { kind: 'email_sender', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const same = await tx.query<SenderRow & Record<string, unknown>>(
          `select ${COLUMNS} from tenant.email_senders
            where tenant_id = $1::uuid and (id = $2::uuid or (local_part = $3 and domain = $4))`,
          [tx.tenantId, id, localPart, domain],
        );
        const byAddress = same.find((r) => r.local_part === localPart && r.domain === domain);
        const byId = same.find((r) => r.id === id);
        if (byId && byId === byAddress) {
          return {
            id,
            address: `${localPart}@${domain}`,
            isDefault: byId.is_default,
            repeat: true,
          };
        }
        if (byAddress) throw new EmailSenderConflict('address_taken');
        if (byId) throw new EmailSenderRefused({ path: 'id', code: 'id_taken' });
        if (isDefault) {
          await lockDefault(tx, tx.tenantId);
          await tx.query(
            `update tenant.email_senders set is_default = false
              where tenant_id = $1::uuid and is_default`,
            [tx.tenantId],
          );
        }
        await tx.query(
          `insert into tenant.email_senders
             (tenant_id, id, local_part, domain, display_name, reply_to, is_default, created_by)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid)`,
          [tx.tenantId, id, localPart, domain, displayName, replyTo, isDefault, actor.userId],
        );
        return { id, address: `${localPart}@${domain}`, isDefault, repeat: false };
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'email_sender.create', payload: result }],
    }).then((r) => ({ id: r.id }));
  } catch (error) {
    // Two creates of one address at once: the unique index decides.
    if (isUniqueViolation(error)) throw new EmailSenderConflict('address_taken');
    throw error;
  }
}

/** Changes a sender's name, reply address or default flag; false when the tenant holds none. */
export async function updateEmailSender(
  tenantId: string,
  actor: Actor,
  rawId: string,
  patch: EmailSenderPatch,
): Promise<boolean> {
  const id = senderIdOf(rawId);
  if (!id) return false;
  const displayName = patch.displayName === undefined ? undefined : cleanName(patch.displayName);
  const replyTo = patch.replyTo === undefined ? undefined : cleanReplyTo(patch.replyTo);
  try {
    await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'email_sender.update',
      object: { kind: 'email_sender', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        if (patch.isDefault === true) await lockDefault(tx, tx.tenantId);
        const [row] = await tx.query<SenderRow & Record<string, unknown>>(
          `select ${COLUMNS} from tenant.email_senders
            where tenant_id = $1::uuid and id = $2::uuid for update`,
          [tx.tenantId, id],
        );
        if (!row) throw new NoSuchSender();
        if (patch.isDefault === true) {
          await tx.query(
            `update tenant.email_senders set is_default = false
              where tenant_id = $1::uuid and is_default and id <> $2::uuid`,
            [tx.tenantId, id],
          );
        }
        await tx.query(
          `update tenant.email_senders
              set display_name = $3, reply_to = $4, is_default = $5
            where tenant_id = $1::uuid and id = $2::uuid`,
          [
            tx.tenantId,
            id,
            displayName ?? row.display_name,
            replyTo === undefined ? row.reply_to : replyTo,
            patch.isDefault ?? row.is_default,
          ],
        );
        const changed: Record<string, Json> = { id };
        if (displayName !== undefined) changed.displayName = true;
        if (replyTo !== undefined) changed.replyTo = true;
        if (patch.isDefault !== undefined) changed.isDefault = patch.isDefault;
        return changed;
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'email_sender.update', payload: result }],
    });
    return true;
  } catch (error) {
    if (error instanceof NoSuchSender) return false;
    throw error;
  }
}

/** Removes a sender; false when the tenant holds none. */
export async function removeEmailSender(
  tenantId: string,
  actor: Actor,
  rawId: string,
): Promise<boolean> {
  const id = senderIdOf(rawId);
  if (!id) return false;
  try {
    await commitChange(getTenantDb(tenantId), {
      actor,
      action: 'email_sender.remove',
      object: { kind: 'email_sender', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ local_part: string; domain: string }>(
          `delete from tenant.email_senders where tenant_id = $1::uuid and id = $2::uuid
           returning local_part, domain`,
          [tx.tenantId, id],
        );
        if (!row) throw new NoSuchSender();
        return { id, address: `${row.local_part}@${row.domain}` };
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'email_sender.remove', payload: result }],
    });
    return true;
  } catch (error) {
    if (error instanceof NoSuchSender) return false;
    throw error;
  }
}
