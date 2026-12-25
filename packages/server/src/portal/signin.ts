// The portal's sign-in by emailed code (docs/design/part-20.md 2.5, 4.2): the start. A portal user
// asks for a code on the portal host; only an `invited` or `active` portal user of the host's
// tenant, whose portal is on, gets one, within the limits of 60 minutes: the user's and the
// tenant's, and what one network may use up of each (C-3). The code is six digits from
// `crypto.randomInt`; only the SHA-256 of `<challengeId>:<code>` is stored.
//
// The start and the verify each run as exactly one write transaction, also for an address or a
// challenge nobody has: the `commitChange` finds the user (or the code row) in its `authorize`,
// after the tenant's database let the write in (`hosting.enter`, design part 30, 2.4), and is
// rolled back when there is none. So whatever refuses a write of the tenant (a move's `read_only`
// window, `moved`, `incoming`, `restored`, the cap on database work) refuses every well-formed
// request alike, before anything is known about the address. A lookup in a transaction of its own
// would tell the two apart: the read is served in the `read_only` window, the write is not. The
// refusal of a move is thrown (`503 TENANT_MOVING`); the cap's answers as for an unknown address or
// an invented challenge (T20CS03).
//
// Every write is one `commitChange` whose `apply` re-reads the
// portal settings row `for update` (the member API that switches the portal off runs in another
// process, so only this read is current; the row lock serialises every start of the tenant, so
// the counts hold under concurrent requests and in every process) and the user's row. Both limits
// count the codes issued, also those whose rows are gone (`ISSUED`, T20CS03). The answer is always
// `{ challengeId }`, or the one refusal of the tenant's database, and never comes before the floor,
// whatever the address; its id is made before anything is read, because an id tells the time it was
// made.
//
// The verify (2.5 rule 4, 2.7): a malformed input or a code row the guarded read does not find
// (unknown, another tenant's, used, expired, out of tries) writes nothing. Otherwise the
// `commitChange` locks the settings row `for share` and the user's row (the lock order of every
// portal write: settings, user, codes and sessions), counts the try with the guarded `update` (two
// verifies of one code wait for each other, so the second sees `used_at` set), compares
// the hashes in constant time and, on a match, marks the code used, makes the session, makes the
// user `active` and deletes the user's expired sessions. A wrong code returns `{ ok: false }`
// from `apply`, so its counted try is committed.
import { createHash, randomInt } from 'node:crypto';
import type { LocalizedText } from '@erp/config';
import {
  commitChange,
  isWriteHeldUp,
  OUTBOX_SOURCE,
  TenantBusyError,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { scrubError } from '../adapters/scrub.ts';
import { brandingOf } from '../branding.ts';
import { sameHash } from '../hash.ts';
import type { TenantInfo } from '../middleware/context.ts';
import { type PortalCodeEmail, sendPortalCode, withoutSecrets } from './emails.ts';
import { newPortalToken, portalTokenHash } from './session.ts';

/** Seconds a sign-in code is valid. */
export const PORTAL_CODE_TTL_S = 600;
/** Wrong tries a code allows (T20AS09). */
export const PORTAL_CODE_TRIES = 5;
/** Codes one portal user may get in 60 minutes. */
export const PORTAL_CODES_PER_HOUR = 5;
/** Codes the portal users of one tenant may get together in 60 minutes. */
export const PORTAL_TENANT_CODES_PER_HOUR = 200;
/**
 * Codes one network may have issued to one portal user in 60 minutes, and to all of the tenant's
 * together (C-3): whoever asks from one place leaves the person two codes, and the tenant 170.
 */
export const PORTAL_NETWORK_CODES_PER_HOUR = 3;
export const PORTAL_NETWORK_TENANT_CODES_PER_HOUR = 30;
/** Resets of one portal user in 60 minutes (`portalUsers.resetSignIn`): each gives the codes of an hour again. */
export const PORTAL_RESETS_PER_HOUR = 3;
/** The least time the start takes to answer, from the beginning of the request. */
export const PORTAL_START_MIN_MS = 800;

/** The audit action and event topic of an issued code. */
export const PORTAL_CODE_ACTION = 'portal.signin.code';
export const PORTAL_CODE_EVENT = 'portal.signin.code_issued';

/** The audit action and event topic of a reset by a member; the event is what the start counts. */
export const PORTAL_RESET_EVENT = 'portal.user.signin_reset';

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
  /** The tag of the network that asks (`countedNetwork`); null: not counted by network. */
  network: string | null;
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
  /** The code row's id when a code was made, else an id without a row. */
  challengeId: string;
}

/** A refusal found inside the transaction: it rolls back, nothing is written. */
class StartRefused extends Error {
  constructor() {
    super('portal sign-in start refused');
    this.name = 'StartRefused';
  }
}

/**
 * Whether the tenant's database had no room for the write, so nothing of it ran: the cap on its
 * work refused it, or its locks held it up past its time (a restore or a move of the tenant).
 */
const tenantBusy = (error: unknown): boolean =>
  error instanceof TenantBusyError || isWriteHeldUp(error);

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

/**
 * The codes of the last 60 minutes by the event each one wrote. A code row goes with its user's
 * access (disabled, removed, given another address, the portal switched off), its event stays: by
 * the rows alone a member who disables and enables a user would get them five more codes each time
 * (T20CS03). Both outbox tables are read (`OUTBOX_SOURCE`); `$4`, an id older than any of these
 * events, lets the key of the table find them.
 */
const ISSUED = `select
    count(*) filter (where o.topic = $3 and o.payload ->> 'portalUserId' = $2)::int as user_codes,
    count(*) filter (where o.topic = $3)::int as tenant_codes,
    count(*) filter (where o.topic = $3 and o.payload ->> 'portalUserId' = $2
                       and o.payload ->> 'network' = $5::text)::int as user_network_codes,
    count(*) filter (where o.topic = $3
                       and o.payload ->> 'network' = $5::text)::int as tenant_network_codes,
    count(*) filter (where o.topic = $6 and o.payload ->> 'portalUserId' = $2)::int as resets
  from ${OUTBOX_SOURCE} o
  where o.tenant_id = $1::uuid and o.topic in ($3, $6) and o.id >= $4::uuid
    and o.created_at > now() - interval '60 minutes'`;

type IssuedCounts = Counts & {
  user_network_codes: number;
  tenant_network_codes: number;
  resets: number;
};

/**
 * The limits by the events. Each reset of the hour adds one more hour's codes to what the user, and
 * a network for the user, may have: a sum, so it does not matter whether a start that waited for the
 * user's row wrote its event before or after the reset's. The tenant's limits know no reset.
 */
const underIssuedLimits = (c: IssuedCounts | undefined): boolean =>
  c !== undefined &&
  c.user_codes < PORTAL_CODES_PER_HOUR * (1 + c.resets) &&
  c.user_network_codes < PORTAL_NETWORK_CODES_PER_HOUR * (1 + c.resets) &&
  c.tenant_codes < PORTAL_TENANT_CODES_PER_HOUR &&
  c.tenant_network_codes < PORTAL_NETWORK_TENANT_CODES_PER_HOUR;

/** The least id of version 7 made at `ms`: ids are in the order of their time. */
function firstIdAt(ms: number): string {
  const time = Math.max(0, Math.floor(ms)).toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}-7000-8000-000000000000`;
}

/** Two hours: the hour counted, and an hour for a clock that differs from the database's. */
const ISSUED_IDS_MS = 2 * 60 * 60 * 1000;

/**
 * Whether the database cannot hold the text as it was sent (a NUL character, half a surrogate
 * pair), so it is nobody's address.
 */
const unstorable = (value: string): boolean => value.includes('\u0000') || /\p{Cs}/u.test(value);

/**
 * The portal user who may get a code, under both limits (no lock, no write); `StartRefused`:
 * nobody, or a limit is reached.
 */
async function findCandidate(tx: TenantWriteTx, email: string): Promise<string> {
  if (unstorable(email)) throw new StartRefused();
  const [user] = await tx.query<{ id: string }>(
    `select id from tenant.portal_users
      where tenant_id = $1::uuid and email = $2 and status in ('invited', 'active')`,
    [tx.tenantId, email],
  );
  if (!user) throw new StartRefused();
  const [counts] = await tx.query<Counts>(COUNTS, [tx.tenantId, user.id]);
  if (!underLimits(counts)) throw new StartRefused();
  return user.id;
}

interface Issued {
  code: string;
  title: LocalizedText | null;
}

/** The checks and writes of the change, under the settings row's and the user's locks. */
async function issue(
  tx: TenantWriteTx,
  challengeId: string,
  portalUserId: string,
  email: string,
  network: string | null,
): Promise<Issued> {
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
  const [issued] = await tx.query<IssuedCounts>(ISSUED, [
    tx.tenantId,
    portalUserId,
    PORTAL_CODE_EVENT,
    firstIdAt(Date.now() - ISSUED_IDS_MS),
    network,
    PORTAL_RESET_EVENT,
  ]);
  if (!underIssuedLimits(issued)) throw new StartRefused();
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
  return { code, title: settings.title };
}

/**
 * One `commitChange` that issues a code, or null when the transaction found a refusal. Null too
 * when the tenant's cap on database work refused it (T20CS03), whatever the address: only a portal
 * user's start goes on to wait for the settings row with a database place taken, so starts of one
 * address that fill the places, and a `429 TENANT_BUSY` for it, would tell that it is one (tenancy
 * §7.4). And null when the tenant's locks held the write up past its time (T20C-F13), which happens
 * before the address is looked up. The person asks again, as after a send that failed.
 */
async function commitCode(
  db: TenantDb,
  challengeId: string,
  email: string,
  network: string | null,
  requestId: string,
): Promise<Issued | null> {
  // The user is found inside the transaction (`authorize`), before anything reads its id.
  const user = { kind: 'portal_user', id: '' };
  try {
    return await commitChange(db, {
      actor: { userId: null, staffId: null, requestId },
      action: PORTAL_CODE_ACTION,
      object: user,
      authorize: async (tx) => {
        user.id = await findCandidate(tx, email);
      },
      validate: async () => {},
      apply: (tx) => issue(tx, challengeId, user.id, email, network),
      audit: () => ({ portalUserId: user.id }),
      events: () => [
        {
          topic: PORTAL_CODE_EVENT,
          payload: { portalUserId: user.id, ...(network === null ? {} : { network }) },
        },
      ],
    });
  } catch (error) {
    if (error instanceof StartRefused || tenantBusy(error)) return null;
    throw error;
  }
}

/** The portal's name in the code email: the title's English text, else the branding's name. */
async function portalNameOf(tenant: TenantInfo, title: LocalizedText | null): Promise<string> {
  const en = title?.en?.trim();
  if (en) return en;
  return (await brandingOf(tenant)).name;
}

/**
 * The start (design 2.5 rules 1 to 3): issues and sends a code when the address is an `invited`
 * or `active` portal user of the tenant under both limits and the portal is on; otherwise writes
 * and sends nothing. Answers the same shape either way, not before `minMs` since `began`; an
 * error (the tenant's database refuses the write) is thrown for every address, not before it either;
 * a refusal of the database cap is answered as for an unknown address, whatever the address.
 */
export async function startSignIn(input: StartSignInInput): Promise<StartSignInResult> {
  const began = input.began ?? performance.now();
  const floor = async (): Promise<void> => {
    const left = input.minMs - (performance.now() - began);
    if (left > 0) await input.sleep(left);
  };
  // One id for every address, made here: an id of version 7 holds its time, so one made after the
  // floor for an unknown address and before it for a portal user told the two apart (T20CS03).
  const challengeId = newId();
  const email = input.email.trim().toLowerCase();
  let issued: Issued | null;
  try {
    issued = await commitCode(input.db, challengeId, email, input.network, input.requestId);
  } catch (error) {
    await floor();
    throw error;
  }
  if (issued === null) {
    await floor();
    return { challengeId };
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
  return { challengeId };
}

/** The audit action and event topic of a counted verify. */
export const PORTAL_VERIFY_ACTION = 'portal.signin.verify';
export const PORTAL_VERIFY_EVENT = 'portal.signin.verified';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIX_DIGITS = /^\d{6}$/;

export interface VerifySignInInput {
  /** `getTenantDb(<the host's tenant>)`. */
  db: TenantDb;
  requestId: string;
  /** As sent; checked here (a UUID). */
  challengeId: unknown;
  /** As sent; checked here (six digits). */
  code: unknown;
  /** As sent; a boolean or absent. */
  remember?: unknown;
  /** The session row's `host`: the request's hostname, lower case, no port, no trailing dot. */
  host: string;
  /** The session row's `user_agent`, at most 300 characters. */
  userAgent: string | null;
}

/** A verify's outcome: the session's token and the cookie's `Max-Age` (null: none), or a refusal. */
export type VerifySignInResult =
  | { ok: true; portalUserId: string; token: string; expiresAt: Date; maxAgeS: number | null }
  | { ok: false };

/** What `apply` returns: the counted try's outcome. */
type Verified =
  | { ok: true; portalUserId: string; token: string; expiresAt: Date; maxAgeS: number | null }
  | { ok: false; portalUserId: string };

/** No row to count: the transaction rolls back, nothing is written. */
class VerifyRefused extends Error {
  constructor() {
    super('portal sign-in verify refused');
    this.name = 'VerifyRefused';
  }
}

/**
 * The user of the code row the verify may count: the full guard of the `update` (no lock, no
 * write); `VerifyRefused`: there is none.
 */
async function findChallenge(tx: TenantWriteTx, challengeId: string): Promise<string> {
  const [row] = await tx.query<{ portal_user_id: string }>(
    `select portal_user_id from tenant.portal_codes
      where tenant_id = $1::uuid and id = $2::uuid and used_at is null
        and expires_at > now() and attempts < ${PORTAL_CODE_TRIES}`,
    [tx.tenantId, challengeId],
  );
  if (!row) throw new VerifyRefused();
  return row.portal_user_id;
}

/** The checks and writes of one counted try (inside `commitChange`). */
async function verifyTry(
  tx: TenantWriteTx,
  portalUserId: string,
  input: {
    challengeId: string;
    code: string;
    remember: boolean;
    host: string;
    userAgent: string | null;
  },
): Promise<Verified> {
  const refused: Verified = { ok: false, portalUserId };
  // The lock order of every portal write is the settings row, the user row, then their code and
  // session rows (the start, `portalSettings.set`, `portalUsers.*`): a verify that took the code
  // row first deadlocked with a portal switched off or a user disabled or re-addressed at the same
  // moment (T20AS15). The member API that switches the portal off runs in another process: only
  // this read is current. `for share` lets concurrent verifies through and waits for a write of
  // the row; the user row's lock makes the verifies of one user wait for each other.
  const [settings] = await tx.query<{
    enabled: boolean;
    session_hours: number;
    remember_days: number | null;
  }>(
    `select enabled, session_hours, remember_days from tenant.portal_settings
      where tenant_id = $1::uuid for share`,
    [tx.tenantId],
  );
  await tx.query(
    `select 1 from tenant.portal_users where tenant_id = $1::uuid and id = $2::uuid
        for no key update`,
    [tx.tenantId, portalUserId],
  );
  const [counted] = await tx.query<{ code_hash: string; portal_user_id: string }>(
    `update tenant.portal_codes set attempts = attempts + 1
      where tenant_id = $1::uuid and id = $2::uuid and used_at is null and expires_at > now()
        and attempts < ${PORTAL_CODE_TRIES}
      returning code_hash, portal_user_id`,
    [tx.tenantId, input.challengeId],
  );
  // Used, expired, out of tries or deleted since the read (another verify, a disabling, a new
  // address or the portal switched off committed first).
  if (!counted || counted.portal_user_id !== portalUserId) throw new VerifyRefused();
  if (!settings?.enabled) return refused;
  if (!sameHash(counted.code_hash, portalCodeHash(input.challengeId, input.code))) return refused;
  const [user] = await tx.query<{ id: string }>(
    `update tenant.portal_users
        set status = 'active', activated_at = coalesce(activated_at, now()),
            last_signin_at = now(), version = version + 1, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid and status in ('invited', 'active')
      returning id`,
    [tx.tenantId, portalUserId],
  );
  if (!user) return refused;
  await tx.query(
    `update tenant.portal_codes set used_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, input.challengeId],
  );
  await tx.query(
    `delete from tenant.portal_sessions
      where tenant_id = $1::uuid and portal_user_id = $2::uuid and expires_at <= now()`,
    [tx.tenantId, portalUserId],
  );
  const remember = input.remember && settings.remember_days !== null;
  const token = newPortalToken();
  const [session] = await tx.query<{ expires_at: Date }>(
    `insert into tenant.portal_sessions
       (tenant_id, id, portal_user_id, token_hash, host, remember, user_agent, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::boolean, $7,
             now() + case when $6::boolean then make_interval(days => $8::int)
                          else make_interval(hours => $9::int) end)
     returning expires_at`,
    [
      tx.tenantId,
      newId(),
      portalUserId,
      portalTokenHash(token),
      input.host,
      remember,
      input.userAgent,
      settings.remember_days ?? 0,
      settings.session_hours,
    ],
  );
  return {
    ok: true,
    portalUserId,
    token,
    expiresAt: new Date((session as { expires_at: Date }).expires_at),
    maxAgeS: remember ? (settings.remember_days as number) * 86_400 : null,
  };
}

/**
 * The verify (design 2.5 rule 4, 2.7): `{ ok: true, token, ... }` when the code is right, its row
 * unused, unexpired and under its tries, the user `invited` or `active` and the portal on; else
 * `{ ok: false }`. A malformed input or a code row the guarded read does not find writes nothing;
 * every other try is counted in the `commitChange`, also when it fails. An error (the tenant's
 * database refuses the write) is thrown for every well-formed input, whether its code row exists;
 * a refusal of the database cap is `{ ok: false }` for every one.
 */
export async function verifySignIn(input: VerifySignInInput): Promise<VerifySignInResult> {
  const { challengeId, code, remember } = input;
  if (typeof challengeId !== 'string' || !UUID.test(challengeId)) return { ok: false };
  if (typeof code !== 'string' || !SIX_DIGITS.test(code)) return { ok: false };
  if (remember !== undefined && typeof remember !== 'boolean') return { ok: false };
  const id = challengeId.toLowerCase();
  // The user is found inside the transaction (`authorize`), before anything reads its id.
  const user = { kind: 'portal_user', id: '' };
  try {
    const result = await commitChange(input.db, {
      actor: { userId: null, staffId: null, requestId: input.requestId },
      action: PORTAL_VERIFY_ACTION,
      object: user,
      authorize: async (tx) => {
        user.id = await findChallenge(tx, id);
      },
      validate: async () => {},
      apply: (tx) =>
        verifyTry(tx, user.id, {
          challengeId: id,
          code,
          remember: remember === true,
          host: input.host,
          userAgent: input.userAgent,
        }),
      audit: (r) => ({ portalUserId: user.id, ok: r.ok }),
      events: () => [{ topic: PORTAL_VERIFY_EVENT, payload: { portalUserId: user.id } }],
    });
    if (!result.ok) return { ok: false };
    return result;
  } catch (error) {
    // The tenant's cap on database work refused the write: verifies of a real challenge wait for its
    // rows with a database place taken, so a `429 TENANT_BUSY` would come sooner for them and tell
    // that the address is a portal user (T20CS03). A write held up by the tenant's locks is answered
    // alike (T20C-F13). No try was counted: the same code works again.
    if (error instanceof VerifyRefused || tenantBusy(error)) return { ok: false };
    throw error;
  }
}
