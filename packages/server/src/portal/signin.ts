// The portal's sign-in by emailed code (docs/design/part-20.md 2.5, 4.2): the start. A portal user
// asks for a code on the portal host; only an `invited` or `active` portal user of the host's
// tenant, whose portal is on, gets one, within two limits per 60 minutes (the user's and the
// tenant's). The code is six digits from `crypto.randomInt`; only the SHA-256 of
// `<challengeId>:<code>` is stored. Every write is one `commitChange` whose `apply` re-reads the
// portal settings row `for update` (the member API that switches the portal off runs in another
// process, so only this read is current; the row lock serialises every start of the tenant, so
// both counts hold under concurrent requests and in every process) and the user's row. The answer
// is always `{ challengeId }` and never comes before the floor, whatever the address.
import { createHash, randomInt } from 'node:crypto';
import type { LocalizedText } from '@erp/config';
import { commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from '../adapters/scrub.ts';
import { brandingOf } from '../branding.ts';
import type { TenantInfo } from '../middleware/context.ts';
import { type PortalCodeEmail, sendPortalCode } from './emails.ts';

/** Seconds a sign-in code is valid. */
export const PORTAL_CODE_TTL_S = 600;
/** Wrong tries a code allows (T20AS09). */
export const PORTAL_CODE_TRIES = 5;
/** Codes one portal user may get in 60 minutes. */
export const PORTAL_CODES_PER_HOUR = 5;
/** Codes the portal users of one tenant may get together in 60 minutes. */
export const PORTAL_TENANT_CODES_PER_HOUR = 200;
/** The least time the start takes to answer, from the beginning of the request. */
export const PORTAL_START_MIN_MS = 800;

/** The audit action and event topic of an issued code. */
export const PORTAL_CODE_ACTION = 'portal.signin.code';
export const PORTAL_CODE_EVENT = 'portal.signin.code_issued';

/** The longest address the start reads (the column's limit). */
export const PORTAL_EMAIL_MAX = 254;

export interface StartSignInInput {
  /** The host's tenant. */
  tenant: TenantInfo;
  /** `getTenantDb(tenant.id)`. */
  db: TenantDb;
  requestId: string;
  /** The address as sent; trimmed and lower-cased here. */
  email: string;
  /** The floor of the answer in ms (`PORTAL_START_MIN_MS` in production). */
  minMs: number;
  /** How the floor is waited for. */
  sleep: (ms: number) => Promise<void>;
  /** `performance.now()` when the request began; default: when this call began. */
  began?: number;
  /** Sends the code; default `sendPortalCode`. */
  send?: (input: PortalCodeEmail) => Promise<unknown>;
}

export interface StartSignInResult {
  /** The code row's id when a code was made, else a fresh id. */
  challengeId: string;
}

/** A refusal found inside the transaction: it rolls back, nothing is written. */
class StartRefused extends Error {
  constructor() {
    super('portal sign-in start refused');
    this.name = 'StartRefused';
  }
}

/** A new six-digit code, zero-padded. */
export function newPortalCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** The stored form of a code: lower-case hex SHA-256 of `<challengeId>:<code>`. */
export function portalCodeHash(challengeId: string, code: string): string {
  return createHash('sha256').update(`${challengeId}:${code}`).digest('hex');
}

type Counts = { user_codes: number; tenant_codes: number };

/** Both counts of the last 60 minutes (`portal_codes_user_idx`, `portal_codes_created_idx`). */
const COUNTS = `select
    (select count(*)::int from tenant.portal_codes
      where tenant_id = $1::uuid and portal_user_id = $2::uuid
        and created_at > now() - interval '60 minutes') as user_codes,
    (select count(*)::int from tenant.portal_codes
      where tenant_id = $1::uuid and created_at > now() - interval '60 minutes') as tenant_codes`;

const underLimits = (c: Counts | undefined): boolean =>
  c !== undefined &&
  c.user_codes < PORTAL_CODES_PER_HOUR &&
  c.tenant_codes < PORTAL_TENANT_CODES_PER_HOUR;

/** The portal user who may get a code, with both counts; null: nobody, or a limit is reached. */
async function findCandidate(db: TenantDb, email: string): Promise<string | null> {
  return db.read(async (tx) => {
    const [user] = await tx.query<{ id: string }>(
      `select id from tenant.portal_users
        where tenant_id = $1::uuid and email = $2 and status in ('invited', 'active')`,
      [tx.tenantId, email],
    );
    if (!user) return null;
    const [counts] = await tx.query<Counts>(COUNTS, [tx.tenantId, user.id]);
    return underLimits(counts) ? user.id : null;
  });
}

interface Issued {
  challengeId: string;
  code: string;
  title: LocalizedText | null;
}

/** The checks and writes of the change, under the settings row's and the user's locks. */
async function issue(tx: TenantWriteTx, portalUserId: string, email: string): Promise<Issued> {
  const [settings] = await tx.query<{ enabled: boolean; title: LocalizedText | null }>(
    `select enabled, title from tenant.portal_settings where tenant_id = $1::uuid for update`,
    [tx.tenantId],
  );
  if (!settings?.enabled) throw new StartRefused();
  const [user] = await tx.query<{ status: string }>(
    `select status from tenant.portal_users
      where tenant_id = $1::uuid and id = $2::uuid and email = $3 for update`,
    [tx.tenantId, portalUserId, email],
  );
  if (user?.status !== 'invited' && user?.status !== 'active') throw new StartRefused();
  const [counts] = await tx.query<Counts>(COUNTS, [tx.tenantId, portalUserId]);
  if (!underLimits(counts)) throw new StartRefused();
  const challengeId = newId();
  const code = newPortalCode();
  await tx.query(
    `insert into tenant.portal_codes (tenant_id, id, portal_user_id, code_hash, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, now() + make_interval(secs => $5))`,
    [tx.tenantId, challengeId, portalUserId, portalCodeHash(challengeId, code), PORTAL_CODE_TTL_S],
  );
  // A user's code rows older than 24 hours go when the user gets a new code.
  await tx.query(
    `delete from tenant.portal_codes
      where tenant_id = $1::uuid and portal_user_id = $2::uuid
        and created_at < now() - interval '24 hours'`,
    [tx.tenantId, portalUserId],
  );
  return { challengeId, code, title: settings.title };
}

/** One `commitChange` that issues a code, or null when the transaction found a refusal. */
async function commitCode(
  db: TenantDb,
  portalUserId: string,
  email: string,
  requestId: string,
): Promise<Issued | null> {
  try {
    return await commitChange(db, {
      actor: { userId: null, staffId: null, requestId },
      action: PORTAL_CODE_ACTION,
      object: { kind: 'portal_user', id: portalUserId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => issue(tx, portalUserId, email),
      audit: () => ({ portalUserId }),
      events: () => [{ topic: PORTAL_CODE_EVENT, payload: { portalUserId } }],
    });
  } catch (error) {
    if (error instanceof StartRefused) return null;
    throw error;
  }
}

/** The portal's name in the code email: the title's English text, else the branding's name. */
async function portalNameOf(tenant: TenantInfo, title: LocalizedText | null): Promise<string> {
  const en = title?.en?.trim();
  if (en) return en;
  return (await brandingOf(tenant)).name;
}

/** Removes the address and the code from a log line, whatever the error's text holds. */
function withoutSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) if (secret !== '') out = out.split(secret).join('[redacted]');
  return out;
}

/**
 * The start (design 2.5 rules 1 to 3): issues and sends a code when the address is an `invited`
 * or `active` portal user of the tenant under both limits and the portal is on; otherwise writes
 * and sends nothing. Answers the same shape either way, not before `minMs` since `began`.
 */
export async function startSignIn(input: StartSignInInput): Promise<StartSignInResult> {
  const began = input.began ?? performance.now();
  const floor = async (): Promise<void> => {
    const left = input.minMs - (performance.now() - began);
    if (left > 0) await input.sleep(left);
  };
  const email = input.email.trim().toLowerCase();
  const portalUserId = await findCandidate(input.db, email);
  const issued =
    portalUserId === null ? null : await commitCode(input.db, portalUserId, email, input.requestId);
  if (issued === null) {
    await floor();
    return { challengeId: newId() };
  }
  const send = input.send ?? sendPortalCode;
  const sending = (async () => {
    try {
      await send({
        tenantId: input.tenant.id,
        to: email,
        code: issued.code,
        portalName: await portalNameOf(input.tenant, issued.title),
        minutes: PORTAL_CODE_TTL_S / 60,
      });
    } catch (error) {
      // The answer does not change: the person asks again, within the limits.
      console.error(
        `portal: sign-in code not sent ${withoutSecrets(scrubError(error), [email, issued.code])}`,
      );
    }
  })();
  // The send runs while the floor is waited for, so a send that takes less than the floor adds
  // nothing to the answer's time.
  await Promise.all([sending, floor()]);
  return { challengeId: issued.challengeId };
}
