// Who a single sign-on is (docs/design/part-12.md 2.17, step T12ES07a), for every protocol: the
// caller has verified the identity provider's answer and gives its claims. The rules:
//
// 1. The address must be of a verified domain of the tenant (`isVerifiedAddress`).
// 2. A known identity is found by connection and subject, never by address; a changed address
//    changes `sso_identities.email` only.
// 3. A new subject whose address belongs to an existing person is linked only after the six-digit
//    code mailed to that address (`resolveIdentity` answers `confirm`, then `confirmLink`). Whom the
//    tenant's directory names by the address goes first, and the code is mailed to the address of
//    their account (`directoryPerson`).
// 4. An address neither of them has makes a person (`findOrCreatePerson`), but only an address the
//    identity provider proves (`emailProven`, ./oidc.ts): else the sign-in is refused.
// 5. Nothing here changes an existing person: not their name, their address or their credentials.
//
// Every write of an identity or a link code locks the connection's row and is refused when the
// connection is no longer active or was changed since the sign-in began (`openConnection`), so a
// subject of an earlier identity provider never leaves a link behind.
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import {
  type Actor,
  authDb,
  commitChange,
  type Json,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { sendEmail } from '../adapters/email.ts';
import { afterAnswer } from '../auth/after-answer.ts';
import { type ClientAuth, createAuth, isMember } from '../auth/index.ts';
import { instanceOf } from '../auth/instance.ts';
import { countCodeRequest } from '../auth/rate-limit.ts';
import { cleanName } from '../email/sender.ts';
import { plausibleAddress, ssoLinkCodeMessage } from '../emails/index.ts';
import { openConnection, type SignInConnection, type SsoConnection } from './connections.ts';
import { isVerifiedAddress } from './domains.ts';
import { SsoRefused } from './refusal.ts';
import { type Assertion, spendAssertion } from './replay.ts';

/** How long a link code is valid. */
export const LINK_CODE_SECONDS = 10 * 60;
/** The tries one link code has. */
export const LINK_CODE_TRIES = 5;

/** The longest subject an identity keeps (OpenID Connect allows 255 characters, SAML names more). */
const SUBJECT_MAX = 1024;
/** The longest name a new person gets. */
const NAME_MAX = 100;
/** The longest tenant name the code's email shows. */
const TENANT_NAME_MAX = 60;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What the identity provider says of the person, already verified by the protocol. */
export interface IdentityClaims {
  subject: string;
  email: string;
  /** Whether it proves that the address is the person's; else it makes nobody (rule 4). */
  emailProven: boolean;
  name?: string | undefined;
  /** The SAML assertion they come from: the write of this sign-in uses it up. */
  assertion?: Assertion | undefined;
}

/** What a sign-in writes of the claims; `email` in lower case. */
type Proven = Pick<IdentityClaims, 'subject' | 'email' | 'assertion'>;

/** `user`: the person is known; `confirm`: a code was mailed, `confirmLink` takes it. */
export type ResolvedIdentity =
  | { kind: 'user'; userId: string }
  | { kind: 'confirm'; linkId: string };

const actorOf = (userId: string | null): Actor => ({
  userId,
  staffId: null,
  requestId: newId(),
});

const isSubject = (value: string): boolean =>
  value.trim() !== '' && value.length <= SUBJECT_MAX && !/[\p{Cc}\p{Cs}]/u.test(value);

function sameTenant(db: TenantDb, tenantId: string): void {
  if (db.tenantId !== tenantId) throw new TypeError('sso: the database is of another tenant');
}

/** Locks the connection for this transaction; refuses when the sign-in may not go on with it. */
async function lockConnection(tx: TenantWriteTx, began: SignInConnection): Promise<SsoConnection> {
  const connection = await openConnection(tx, began, 'for share');
  if (!connection) throw new SsoRefused('sso_connection_changed');
  return connection;
}

// ---------- the person ----------

/** The person who has this address, or undefined. */
export async function findPerson(email: string, auth?: ClientAuth): Promise<string | undefined> {
  const { internalAdapter } = await instanceOf(auth ?? createAuth()).$context;
  return (await internalAdapter.findUserByEmail(email.trim().toLowerCase()))?.user.id;
}

/**
 * The person of an address, found through the sign-in library or made with a verified address (the
 * caller has proven that the address is the tenant's to give out). A found person is never changed,
 * whatever `name` says.
 */
export async function findOrCreatePerson(
  person: { email: string; name?: string | undefined },
  auth?: ClientAuth,
): Promise<{ userId: string; created: boolean }> {
  const { internalAdapter } = await instanceOf(auth ?? createAuth()).$context;
  const email = person.email.trim().toLowerCase();
  const find = () => findPerson(email, auth);
  const found = await find();
  if (found !== undefined) return { userId: found, created: false };
  try {
    const made = await internalAdapter.createUser(
      { email, name: cleanName(person.name ?? '', NAME_MAX), emailVerified: true },
      { method: 'sso' },
    );
    return { userId: made.id, created: true };
  } catch (error) {
    // Made by another request in the meantime: that person is an existing one.
    const other = await find();
    if (other !== undefined) return { userId: other, created: false };
    throw error;
  }
}

/**
 * The account of the person the tenant's directory names by this address, or undefined. Also of one it
 * deactivated or deleted, who must not come back as somebody new; but such a row does not stand in the
 * way of a member whose own account has the address. At most one row has an address.
 */
async function directoryPerson(
  db: TenantDb,
  email: string,
  auth: ClientAuth | undefined,
): Promise<{ userId: string; email: string } | undefined> {
  const [row] = await db.read((tx) =>
    tx.query<{ user_id: string; removed: boolean }>(
      `select user_id::text as user_id, (not active or deleted_at is not null) as removed
         from tenant.directory_users
        where tenant_id = $1::uuid and user_name = $2`,
      [tx.tenantId, email],
    ),
  );
  if (!row) return undefined;
  if (row.removed) {
    const holder = await findPerson(email, auth);
    if (
      holder !== undefined &&
      holder !== row.user_id &&
      (await isMember(db.tenantId, holder, auth))
    )
      return undefined;
  }
  const { internalAdapter } = await instanceOf(auth ?? createAuth()).$context;
  const person = await internalAdapter.findUserById(row.user_id);
  return person ? { userId: person.id, email: person.email } : undefined;
}

// ---------- the identity ----------

/**
 * The person this single sign-on is, or a pending confirmation. Throws `SsoRefused`
 * (`sso_domain_not_verified`, `sso_claims_invalid`, `sso_email_unproven`, `sso_connection_changed`,
 * `sso_code_limit`, `saml_replayed`).
 * `connection` is the one the sign-in began with, at its version then.
 */
export async function resolveIdentity(
  db: TenantDb,
  tenantId: string,
  connection: Pick<SsoConnection, 'id' | 'version'>,
  claims: IdentityClaims,
  auth?: ClientAuth,
): Promise<ResolvedIdentity> {
  sameTenant(db, tenantId);
  const { subject } = claims;
  if (!(await isVerifiedAddress(db, claims.email))) throw new SsoRefused('sso_domain_not_verified');
  if (!isSubject(subject) || !plausibleAddress(claims.email)) {
    throw new SsoRefused('sso_claims_invalid');
  }
  const email = claims.email.toLowerCase();
  const proven: Proven = { subject, email, assertion: claims.assertion };

  const known = await db.read(async (tx) => {
    if (!(await openConnection(tx, connection))) throw new SsoRefused('sso_connection_changed');
    const [row] = await tx.query<{ user_id: string }>(
      `select user_id::text as user_id from tenant.sso_identities
        where tenant_id = $1::uuid and connection_id = $2::uuid and subject = $3`,
      [tx.tenantId, connection.id, subject],
    );
    return row?.user_id;
  });
  if (known !== undefined) {
    await writeIdentity(db, connection, proven, known, 'known');
    return { kind: 'user', userId: known };
  }

  const listed = await directoryPerson(db, email, auth);
  if (listed) {
    // `confirmLink` asks this too: no code is mailed that could not be used.
    if (!(await isVerifiedAddress(db, listed.email))) {
      throw new SsoRefused('sso_domain_not_verified');
    }
    const their = { ...proven, email: listed.email };
    return { kind: 'confirm', linkId: await sendLinkCode(db, connection, their, listed.userId) };
  }
  if (!claims.emailProven) {
    // The mailed code proves the address of somebody who exists; nobody is made on this word alone.
    const holder = await findPerson(email, auth);
    if (holder === undefined) {
      throw new SsoRefused('sso_email_unproven', {
        cause: new Error('the provider does not confirm the address, and nobody has it'),
      });
    }
    return { kind: 'confirm', linkId: await sendLinkCode(db, connection, proven, holder) };
  }
  const person = await findOrCreatePerson({ email, name: claims.name }, auth);
  if (person.created) {
    await writeIdentity(db, connection, proven, person.userId, 'new');
    return { kind: 'user', userId: person.userId };
  }
  return { kind: 'confirm', linkId: await sendLinkCode(db, connection, proven, person.userId) };
}

/** Notes the sign-in and the address of a known identity. */
const SEEN = `update tenant.sso_identities set email = $5, last_sign_in_at = now()
  where tenant_id = $1::uuid and connection_id = $2::uuid and subject = $3 and user_id = $4::uuid
  returning 1`;
/** Links a subject that has no identity. */
const LINK = `insert into tenant.sso_identities
    (tenant_id, connection_id, subject, user_id, email, last_sign_in_at)
  values ($1::uuid, $2::uuid, $3, $4::uuid, $5, now())
  on conflict (tenant_id, connection_id, subject) do nothing returning 1`;

/** Writes one sign-in of a known or a new identity; an existing link is never moved. */
async function writeIdentity(
  db: TenantDb,
  connection: Pick<SsoConnection, 'id' | 'version'>,
  { subject, email, assertion }: Proven,
  userId: string,
  identity: 'known' | 'new',
): Promise<void> {
  const detail = { connectionId: connection.id, identity };
  await commitChange(db, {
    actor: actorOf(userId),
    action: 'sso.sign_in',
    object: { kind: 'user', id: userId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockConnection(tx, connection);
      if (assertion) await spendAssertion(tx, assertion);
      const written = await tx.query(identity === 'known' ? SEEN : LINK, [
        tx.tenantId,
        connection.id,
        subject,
        userId,
        email,
      ]);
      // Unlinked, or linked by another request, since it was read: the sign-in begins again.
      if (written.length === 0) throw new SsoRefused('sso_connection_changed');
    },
    audit: () => detail,
    events: () => [{ topic: 'sso.sign_in', payload: { userId, ...detail } }],
  });
}

// ---------- the link code ----------

const hashOf = (linkId: string, code: string): string =>
  createHash('sha256').update(`${linkId}:${code}`, 'utf8').digest('hex');

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** One change of a link; the person is not proven, so the actor is nobody and the detail names them. */
function linkChange<T>(
  db: TenantDb,
  action: 'sso.link.request' | 'sso.link.confirm',
  linkId: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  detail: (result: T) => { [key: string]: Json },
): Promise<T> {
  return commitChange(db, {
    actor: actorOf(null),
    action,
    object: { kind: 'sso_link', id: linkId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: detail,
    events: (result) => [{ topic: action, payload: { linkId, ...detail(result) } }],
  });
}

/**
 * Stores a new link code (its hash) for the subject and mails the code to `email`, the address of
 * the person's account, once the answer of the request has been sent; the link's id.
 */
async function sendLinkCode(
  db: TenantDb,
  connection: Pick<SsoConnection, 'id' | 'version'>,
  { subject, email, assertion }: Proven,
  userId: string,
): Promise<string> {
  const linkId = newId();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await linkChange(
    db,
    'sso.link.request',
    linkId,
    async (tx) => {
      await lockConnection(tx, connection);
      if (assertion) await spendAssertion(tx, assertion);
      // A subject has one code at a time; codes nobody used go with it.
      await tx.query(
        `delete from tenant.sso_link_codes
          where tenant_id = $1::uuid
            and ((connection_id = $2::uuid and subject = $3) or expires_at <= now())`,
        [tx.tenantId, connection.id, subject],
      );
      await tx.query(
        `insert into tenant.sso_link_codes
           (tenant_id, id, connection_id, subject, user_id, code_hash, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6, now() + make_interval(secs => $7))`,
        [
          tx.tenantId,
          linkId,
          connection.id,
          subject,
          userId,
          hashOf(linkId, code),
          LINK_CODE_SECONDS,
        ],
      );
      // The one count of the codes mailed to an address, whichever way in sends them: without it
      // every new sign-in would give five more tries, and fill the person's mailbox. Last, so that
      // an answer refused above (a replayed one, a changed connection) uses up none of the
      // person's codes; its own refusal takes back what this transaction wrote.
      if (!(await countCodeRequest(authDb(), 'auth', email)).allowed) {
        throw new SsoRefused('sso_code_limit');
      }
    },
    () => ({ connectionId: connection.id, userId }),
  );
  // As every mail that goes to a known address only (../auth/after-answer.ts): nothing of its work,
  // the look-up and the rendering included, is done before the answer has been sent.
  afterAnswer('sso link code not sent', async () => {
    const { name } = await platformApi().email_tenant_info(db.tenantId);
    await sendEmail({
      ...(await ssoLinkCodeMessage(email, {
        code,
        minutes: LINK_CODE_SECONDS / 60,
        tenant: cleanName(name, TENANT_NAME_MAX),
      })),
      platform: true,
      tenantId: db.tenantId,
    });
  });
  return linkId;
}

/**
 * Links the subject of a pending confirmation to its person when `code` is the mailed one: within
 * `LINK_CODE_SECONDS`, at most `LINK_CODE_TRIES` tries. Each try is counted by the statement that
 * reads the code, and stays counted when it is wrong, so parallel tries cannot pass the limit; the
 * last wrong try deletes the code. Answers the person and the connection as it is now (for the
 * membership and the session). Throws `SsoRefused`: `sso_code_invalid`, `sso_connection_changed`, or
 * `sso_domain_not_verified` when the domain lost its verification meanwhile.
 *
 * The connection may have been saved since the code was made: what makes its subjects who they are
 * has not changed, or the save would have deleted the code.
 */
export async function confirmLink(
  db: TenantDb,
  tenantId: string,
  linkId: string,
  code: string,
  auth?: ClientAuth,
): Promise<{ userId: string; connection: SsoConnection }> {
  sameTenant(db, tenantId);
  const link = UUID.test(linkId) ? await readLink(db, linkId) : null;
  if (!link) throw new SsoRefused('sso_code_invalid');
  const { internalAdapter } = await instanceOf(auth ?? createAuth()).$context;
  const person = await internalAdapter.findUserById(link.userId);
  if (!person) throw new SsoRefused('sso_code_invalid');
  // The address the code went to: the one of their account.
  const email = person.email;
  if (!(await isVerifiedAddress(db, email))) throw new SsoRefused('sso_domain_not_verified');

  const { connection, outcome } = await linkChange(
    db,
    'sso.link.confirm',
    link.id,
    async (tx) => {
      const open = await lockConnection(tx, { id: link.connectionId });
      return { connection: open, outcome: await tryCode(tx, link, email, code) };
    },
    (r) => ({ connectionId: link.connectionId, userId: link.userId, outcome: r.outcome }),
  );
  if (outcome !== 'linked') throw new SsoRefused('sso_code_invalid');
  return { userId: link.userId, connection };
}

type Link = { id: string; connectionId: string; subject: string; userId: string };

function readLink(db: TenantDb, linkId: string): Promise<Link | null> {
  return db.read(async (tx) => {
    const [row] = await tx.query<Link>(
      `select id::text as id, connection_id::text as "connectionId", subject,
              user_id::text as "userId"
         from tenant.sso_link_codes where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, linkId],
    );
    return row ?? null;
  });
}

const deleteLink = (tx: TenantWriteTx, link: Link) =>
  tx.query(
    `delete from tenant.sso_link_codes where tenant_id = $1::uuid and id = $2::uuid returning 1`,
    [tx.tenantId, link.id],
  );

/** One try of the code: `linked`, `wrong` (counted), or `spent` (it had expired; now deleted). */
async function tryCode(
  tx: TenantWriteTx,
  link: Link,
  email: string,
  code: string,
): Promise<'linked' | 'wrong' | 'spent'> {
  const [row] = await tx.query<{ code_hash: string; attempts: number }>(
    `update tenant.sso_link_codes set attempts = attempts + 1
      where tenant_id = $1::uuid and id = $2::uuid and attempts < $3::int and expires_at > now()
      returning code_hash, attempts`,
    [tx.tenantId, link.id, LINK_CODE_TRIES],
  );
  if (!row) {
    // Already gone (used or used up by a request beside this one): nothing to write.
    if ((await deleteLink(tx, link)).length === 0) throw new SsoRefused('sso_code_invalid');
    return 'spent';
  }
  if (!sameHash(hashOf(link.id, code), row.code_hash)) {
    if (row.attempts >= LINK_CODE_TRIES) await deleteLink(tx, link);
    return 'wrong';
  }
  // The right code is used once, and with it every other code of the same subject.
  await tx.query(
    `delete from tenant.sso_link_codes
      where tenant_id = $1::uuid and connection_id = $2::uuid and subject = $3`,
    [tx.tenantId, link.connectionId, link.subject],
  );
  const made = await tx.query(LINK, [
    tx.tenantId,
    link.connectionId,
    link.subject,
    link.userId,
    email,
  ]);
  // The subject has an identity already: a code never moves it to another person.
  return made.length > 0 ? 'linked' : 'spent';
}
