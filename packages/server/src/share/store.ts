// The store of shared screens (docs/design/part-46.md, step TAS5S04): the only code that writes
// and reads `tenant.shared_screens` and `tenant.shared_screen_opens`.
//
// - One share for one command, however often and however parallel it is sent, and at most
//   `SHARE_LIMITS.perDay` a person and UTC day: `createShare` locks the person's shares, then
//   claims the command, then counts, all in the transaction that writes the row.
// - The title, the note, the addresses and the screen stand in the row and nowhere else. An event
//   carries the share's id only; an audit row carries ids, counts, domains and fingerprints; an
//   error names a code. PostgreSQL's own refusal of a row quotes the row, so it is never passed on.
// - An id that is no UUID is an unknown share, never a database error.
// - A mail is sent by the one run that holds the recipient's lease: every step of a recipient is a
//   change under the row's lock (`takeRecipient`, `recordRecipient`, `releaseRecipient`,
//   `giveUpRecipient`), and `endShare` is the one end of a mailed share. A share whose sending
//   never came to that end is ended by the daily `expireShares`, in the same way.
// - The stored screen can be 64 KB: only `readShare` and `openableShare` read it. A list, a lock and
//   a close work on `ShareFacts`, which has no `screen`.
// - A statement compares the `owner_id` of a share with the value first: the records scan of who
//   assigns a record's owner reads the other order as an assignment.
import {
  type Actor,
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  type Json,
  platformApi,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, jobEvent } from '@erp/jobs';
import { decodeCursor, EmailLogRefused, encodeCursor } from '../email/log.ts';
import { SCREEN_SHARE_NOT_SENT, SCREEN_SHARE_RIGHTS_CHANGED } from '../notifications/kinds.ts';
import { notify } from '../notifications/notify.ts';
import { isMember } from '../notifications/people.ts';
import { addressFacts, SHARE_EMAILS_MAX, shareAddresses } from './addresses.ts';

export const SHARE_LIMITS = {
  /** Shares of one person in one UTC day. */
  perDay: 50,
  emails: SHARE_EMAILS_MAX,
  /** Characters, as the column's check counts them. */
  title: 120,
  note: 500,
  linkDays: 90,
  copyDays: 30,
  addressDays: 30,
} as const;
/** The page size of `listShares` when the caller gives none, and its largest value. */
export const SHARES_DEFAULT_LIMIT = 20;
export const SHARES_MAX_LIMIT = 50;

/** The job that mails a queued share; its payload is `{ shareId }`. */
export const SCREENS_SHARE_SEND_JOB = 'screens.share.send';

export type ShareKind = 'link' | 'copy';
export type ShareState = 'ready' | 'queued' | 'done' | 'rights_changed' | 'failed';
export type RecipientState =
  | 'queued'
  | 'sending'
  | 'sent'
  | 'held'
  | 'limited'
  | 'suppressed'
  | 'paused'
  | 'invalid'
  | 'failed'
  | 'cancelled'
  | 'unconfirmed';

/** What `screens.sharedList` calls a share and one of its recipients (`publicState`). */
export type PublicShareState =
  | 'open'
  | 'sending'
  | 'sent'
  | 'partly_sent'
  | 'not_sent'
  | 'rights_changed'
  | 'taken_back'
  | 'expired';
export type PublicRecipientState = 'waiting' | 'sent' | 'not_sent' | 'unconfirmed';

export interface ShareRecipient {
  /** 1 to 5; never changes, so a mail's idempotency key can name it. */
  n: number;
  address: string;
  state: RecipientState;
  audience?: 'member' | 'external';
  messageId?: string;
  /** The first claim; never moved. */
  claimedAt?: string;
  leaseId?: string;
  leaseUntil?: string;
  tries?: number;
  /**
   * An attempt ended without an answer, so the mail may be out: it ends as `sent` or `unconfirmed`
   * (`outcomeOf`). Never taken away, and in no answer, audit row or event.
   */
  unanswered?: true;
  /** When the state last changed. */
  at?: string;
}

/** A row of `tenant.shared_screens` without its screen; times are ISO texts in UTC. */
export interface ShareFacts {
  id: string;
  ownerId: string;
  kind: ShareKind;
  title: string | null;
  note: string | null;
  permissionsVersion: number | null;
  lang: string;
  timeZone: string;
  state: ShareState;
  code: string | null;
  recipients: ShareRecipient[];
  createdAt: string;
  sentAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
}
/** The row with the screen that is shared. */
export interface ShareRow extends ShareFacts {
  screen: Json;
}

export interface NewShare {
  kind: ShareKind;
  title: string | null;
  note: string | null;
  /**
   * Stored as given: whoever calls `createShare` has checked it for the sender before (the
   * procedure `screens.share`). Nothing here looks at what it holds.
   */
  screen: Json;
  /** The record types the screen names, for the audit row: ids only. */
  typeIds: string[];
  permissionsVersion: number | null;
  lang: string;
  timeZone: string;
  /** Empty for a link the sender passes on alone. */
  addresses: string[];
  commandId: string;
}

export interface CreatedShare {
  id: string;
  kind: ShareKind;
  state: ShareState;
}
export interface RevokedShare {
  id: string;
  revokedAt: string;
  /** Recipients whose mail has gone out or is going out at this moment. */
  alreadySent: number;
}
/** `now` is the moment the call counts from; the clock when absent. */
export interface ShareClock {
  now?: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);
/** The UTC day of a moment, `YYYY-MM-DD`. */
const dayOf = (at: Date): string => at.toISOString().slice(0, 10);
/** The object of the audit rows about one share. */
const shareObject = (id: string) => ({ kind: 'shared_screen', id });

/** Ends a change with an answer and nothing written: the transaction rolls back. */
class Answered extends Error {
  constructor(readonly answer: unknown) {
    super('share: answered without a change');
    this.name = 'Answered';
  }
}

/** Commits a change: `commitChange` of a database, or the `commit` of a job's run. */
export type CommitShare = <T>(change: Change<T>) => Promise<T>;

/** Runs the change; an `Answered` thrown in it is what the call resolves to. */
async function changeOrAnswer<T>(to: TenantDb | CommitShare, change: Change<T>): Promise<T> {
  try {
    return await (typeof to === 'function' ? to(change) : commitChange(to, change));
  } catch (error) {
    if (error instanceof Answered) return error.answer as T;
    throw error;
  }
}

// ---------- create ----------

const FIRST = `select id::text as id, kind, state, $3::uuid = owner_id as mine,
    revoked_at is null and expires_at > $4::timestamptz as live
  from tenant.shared_screens where tenant_id = $1::uuid and command_id = $2::uuid`;
type FirstShare = { id: string; kind: ShareKind; state: ShareState; mine: boolean; live: boolean };
const COUNT_DAY = `select count(*)::int as n from tenant.shared_screens
  where tenant_id = $1::uuid and $2::uuid = owner_id and created_at >= $3::timestamptz`;
const INSERT = `insert into tenant.shared_screens
  (tenant_id, id, owner_id, kind, title, note, screen, permissions_version, lang, time_zone,
   state, recipients, command_id, created_at, expires_at)
  values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb, $8::int, $9, $10,
   $11, $12::jsonb, $13::uuid, $14::timestamptz, $15::timestamptz)`;

/** Refuses the texts and addresses the row could not hold, naming the member and never its text. */
function checkedShare(share: NewShare): NewShare {
  const issues: { path: string; code: string }[] = [];
  for (const key of ['title', 'note'] as const) {
    const text = share[key];
    if (text !== null && [...text].length > SHARE_LIMITS[key]) {
      issues.push({ path: key, code: 'too_long' });
    }
  }
  let addresses: string[] = [];
  // A copy is only ever mailed: without an address nobody could get it.
  if (share.kind === 'copy' || share.addresses.length > 0) {
    const checked = shareAddresses(share.addresses);
    if ('issues' in checked) issues.push(...checked.issues);
    else addresses = checked.addresses;
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return { ...share, addresses };
}

/**
 * Inserts the row. A refusal of the data by PostgreSQL (SQLSTATE class 22 or 23) carries the whole
 * row in its `detail`, so only its code and the constraint's name go on.
 */
async function insertShare(tx: TenantWriteTx, params: readonly unknown[]): Promise<void> {
  try {
    await tx.query(INSERT, params);
  } catch (error) {
    const { code, constraint_name: constraint } = error as Record<string, unknown>;
    if (typeof code !== 'string' || !/^2[23][0-9A-Z]{3}$/.test(code)) throw error;
    if (constraint === 'shared_screens_screen_size') throw refuse('screen', 'too_large');
    throw new Error(
      `createShare: the row was refused (${code}${constraint ? ` ${String(constraint)}` : ''})`,
    );
  }
}

/**
 * Creates one share of the person who acts and, with addresses, the job that mails it. The same
 * command again (the person, the kind, and mailed or not) answers the first share and writes
 * nothing; the command id used for anything else is `{ path: 'commandId', code: 'key_reused' }`,
 * and so is that of a share that was taken back or has expired: nobody could open the answer.
 * More than `SHARE_LIMITS.perDay` in a UTC day is `{ path: 'screen', code: 'share_day' }`.
 */
export async function createShare(
  db: TenantDb,
  actor: Actor,
  share: NewShare,
  o: ShareClock = {},
): Promise<CreatedShare> {
  const ownerId = actor.userId;
  if (ownerId === null) throw new TypeError('createShare: a share needs a person as its owner');
  const { kind, addresses, commandId, ...row } = checkedShare(share);
  const now = o.now ?? new Date();
  const id = newId();
  const mailed = addresses.length > 0;
  const state: ShareState = mailed ? 'queued' : 'ready';
  const days = kind === 'link' ? SHARE_LIMITS.linkDays : SHARE_LIMITS.copyDays;
  const recipients: ShareRecipient[] = addresses.map((address, i) => ({
    n: i + 1,
    address,
    state: 'queued',
  }));
  return changeOrAnswer<CreatedShare>(db, {
    actor,
    action: 'screen.share',
    object: shareObject(id),
    authorize: async () => {},
    validate: async (tx) => {
      // Until the transaction ends: two shares of one person cannot both be the last of the day.
      await tx.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
        `screens.share:${tx.tenantId}:${ownerId}`,
      ]);
      const claim = await claimCommand(tx, {
        commandId,
        actor,
        action: 'screen.share',
        object: { kind: 'shared_screen', id: `${kind}:${mailed ? 'email' : 'link'}` },
      });
      // The log forgets a command after 14 days and the row lives up to 90, so the row is asked
      // too: what refuses a late repeat is this, never the unique index.
      const [first] = await tx.query<FirstShare>(FIRST, [
        tx.tenantId,
        commandId,
        ownerId,
        now.toISOString(),
      ]);
      if (first) {
        // `ready` is a link without mail; every other state had mail.
        const same = first.mine && first.kind === kind && (first.state !== 'ready') === mailed;
        // A dead share as the answer would be shown as a new one that works.
        if (!same || !first.live) throw refuse('commandId', 'key_reused');
        throw new Answered({ id: first.id, kind: first.kind, state: first.state });
      }
      // The log knows the command and its share is gone: there is nothing left to answer.
      if (claim.replay) throw refuse('commandId', 'key_reused');
      const [day] = await tx.query<{ n: number }>(COUNT_DAY, [
        tx.tenantId,
        ownerId,
        `${dayOf(now)}T00:00:00.000Z`,
      ]);
      if (Number(day?.n ?? 0) >= SHARE_LIMITS.perDay) throw refuse('screen', 'share_day');
    },
    apply: async (tx) => {
      await insertShare(tx, [
        tx.tenantId,
        id,
        ownerId,
        kind,
        row.title,
        row.note,
        JSON.stringify(row.screen),
        row.permissionsVersion,
        row.lang,
        row.timeZone,
        state,
        JSON.stringify(recipients),
        commandId,
        now.toISOString(),
        new Date(now.getTime() + days * DAY_MS).toISOString(),
      ]);
      // A share has no record type: its own id stands for the `typeId` the log asks for.
      await completeCommand(tx, commandId, { typeId: id, id, version: 1 });
      return { id, kind, state };
    },
    audit: () => ({
      shareId: id,
      kind,
      typeIds: row.typeIds,
      ...addressFacts(db.tenantId, addresses),
    }),
    events: () => [
      { topic: 'screen.share', payload: { shareId: id } },
      ...(mailed ? [jobEvent(SCREENS_SHARE_SEND_JOB, { shareId: id })] : []),
    ],
  });
}

// ---------- read ----------

const FACT_COLUMNS = `id::text as id, owner_id::text as owner_id, kind, title, note,
  permissions_version, lang, time_zone, state, code, recipients, created_at, sent_at, expires_at,
  revoked_at`;
const ROW_COLUMNS = `${FACT_COLUMNS}, screen`;

type StoredFacts = {
  id: string;
  owner_id: string;
  kind: ShareKind;
  title: string | null;
  note: string | null;
  permissions_version: number | null;
  lang: string;
  time_zone: string;
  state: ShareState;
  code: string | null;
  recipients: ShareRecipient[];
  created_at: Date;
  sent_at: Date | null;
  expires_at: Date;
  revoked_at: Date | null;
};
type StoredShare = StoredFacts & { screen: Json };

const toFacts = (r: StoredFacts): ShareFacts => ({
  id: r.id,
  ownerId: r.owner_id,
  kind: r.kind,
  title: r.title,
  note: r.note,
  permissionsVersion: r.permissions_version,
  lang: r.lang,
  timeZone: r.time_zone,
  state: r.state,
  code: r.code,
  recipients: r.recipients,
  createdAt: r.created_at.toISOString(),
  sentAt: r.sent_at?.toISOString() ?? null,
  expiresAt: r.expires_at.toISOString(),
  revokedAt: r.revoked_at?.toISOString() ?? null,
});
const toRow = (r: StoredShare): ShareRow => ({ ...toFacts(r), screen: r.screen });

/** The row of a share of the tenant, whoever owns it and whatever its state; null for none. */
export async function readShare(db: TenantDb, id: string): Promise<ShareRow | null> {
  if (!isId(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<StoredShare>(
      `select ${ROW_COLUMNS} from tenant.shared_screens
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return row ? toRow(row) : null;
}

/**
 * The share a viewer may open now. No row, a copy, an expired one, one taken back and one whose
 * owner is no member any more are the same `null`: the answer never says which.
 */
export async function openableShare(
  db: TenantDb,
  id: string,
  o: ShareClock = {},
): Promise<ShareRow | null> {
  const share = await readShare(db, id);
  if (share === null || share.kind !== 'link' || share.revokedAt !== null) return null;
  if (Date.parse(share.expiresAt) <= (o.now ?? new Date()).getTime()) return null;
  return (await isMember(db.tenantId, share.ownerId)) ? share : null;
}

/** The position a cursor of `listShares` names; anything else is a refused input. */
function positionOf(cursor: string): { at: string; id: string } {
  try {
    const position = decodeCursor(cursor);
    // The form alone lets through a moment that does not exist, which PostgreSQL would refuse.
    const at = new Date(position.at);
    const real = !Number.isNaN(at.getTime()) && at.getUTCFullYear() > 0;
    if (real && at.toISOString().slice(0, 19) === position.at.slice(0, 19)) return position;
  } catch (error) {
    if (!(error instanceof EmailLogRefused)) throw error;
  }
  throw refuse('cursor', 'invalid_cursor');
}

/** What the sender is told of one address: whether its mail went out, never why it did not. */
const RECIPIENT_WORDS = {
  queued: 'waiting',
  sending: 'waiting',
  sent: 'sent',
  held: 'not_sent',
  limited: 'not_sent',
  suppressed: 'not_sent',
  paused: 'not_sent',
  invalid: 'not_sent',
  failed: 'not_sent',
  cancelled: 'not_sent',
  unconfirmed: 'unconfirmed',
} as const satisfies Record<RecipientState, PublicRecipientState>;

/** The state of a share in the words of `screens.sharedList`; `sent` counts confirmed mails only. */
function shareWord(share: ShareFacts, now: Date): PublicShareState {
  if (share.revokedAt !== null) return 'taken_back';
  if (Date.parse(share.expiresAt) <= now.getTime()) return 'expired';
  if (share.state === 'rights_changed') return 'rights_changed';
  if (share.state === 'queued') return 'sending';
  // The addresses are emptied after 30 days: the link still works, and of its mails nothing is known.
  const mailless = share.kind === 'link' && share.recipients.length === 0;
  if (share.state === 'ready' || mailless) return 'open';
  const sent = share.recipients.filter((r) => r.state === 'sent').length;
  if (sent === 0) return 'not_sent';
  return sent === share.recipients.length ? 'sent' : 'partly_sent';
}

/** What the sender sees of a share's state and of its recipients: no reason, no audience, no id. */
export function publicState(
  share: ShareFacts,
  o: ShareClock = {},
): {
  state: PublicShareState;
  recipients: { address: string; state: PublicRecipientState }[];
} {
  return {
    state: shareWord(share, o.now ?? new Date()),
    recipients: share.recipients.map((r) => ({
      address: r.address,
      state: RECIPIENT_WORDS[r.state],
    })),
  };
}

/** One page of a person's own shares, ended ones too, newest first by `(created_at desc, id)`. */
export async function listShares(
  db: TenantDb,
  ownerId: string,
  q: { cursor?: string | undefined; limit?: number | undefined },
): Promise<{ items: ShareFacts[]; nextCursor: string | null }> {
  const position = q.cursor === undefined ? null : positionOf(q.cursor);
  if (!isId(ownerId)) return { items: [], nextCursor: null };
  const limit = Math.min(Math.max(q.limit ?? SHARES_DEFAULT_LIMIT, 1), SHARES_MAX_LIMIT);
  const rows = await db.read((tx) =>
    tx.query<StoredFacts & { stamp: string }>(
      `select ${FACT_COLUMNS},
              to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as stamp
         from tenant.shared_screens
        where tenant_id = $1::uuid and $2::uuid = owner_id
          ${
            position
              ? `and (created_at < $4::timestamptz
                  or (created_at = $4::timestamptz and id > $5::uuid))`
              : ''
          }
        order by created_at desc, id
        limit $3::int`,
      [tx.tenantId, ownerId, limit + 1, ...(position ? [position.at, position.id] : [])],
    ),
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(toFacts),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.stamp, id: last.id }) : null,
  };
}

// ---------- take back ----------

/**
 * Takes a share of `ownerId` back at once: from now on nobody opens it, and a mail that was not
 * begun is not sent. Null for a share that is not this person's. A second call answers the first
 * time and writes nothing.
 */
export function revokeShare(
  db: TenantDb,
  actor: Actor,
  ownerId: string,
  id: string,
  o: ShareClock = {},
): Promise<RevokedShare | null> {
  if (!isId(id) || !isId(ownerId)) return Promise.resolve(null);
  const at = (o.now ?? new Date()).toISOString();
  let recipients: ShareRecipient[] = [];
  let alreadySent = 0;
  return changeOrAnswer<RevokedShare | null>(db, {
    actor,
    action: 'screen.share_revoke',
    object: shareObject(id),
    authorize: async () => {},
    validate: async (tx) => {
      // The row lock: the sending job takes a recipient under the same one, so a recipient is
      // either begun before this or cancelled by it.
      const [row] = await tx.query<Pick<StoredFacts, 'recipients' | 'revoked_at'>>(
        `select recipients, revoked_at from tenant.shared_screens
          where tenant_id = $1::uuid and id = $2::uuid and $3::uuid = owner_id for update`,
        [tx.tenantId, id, ownerId],
      );
      if (!row) throw new Answered(null);
      recipients = row.recipients;
      alreadySent = recipients.filter((r) => r.state === 'sending' || r.state === 'sent').length;
      if (row.revoked_at !== null) {
        throw new Answered({ id, revokedAt: row.revoked_at.toISOString(), alreadySent });
      }
    },
    apply: async (tx) => {
      const left = recipients.map((r) =>
        r.state === 'queued' ? { ...r, state: 'cancelled' as const, at } : r,
      );
      await tx.query(
        `update tenant.shared_screens set revoked_at = $3::timestamptz, recipients = $4::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, at, JSON.stringify(left)],
      );
      return { id, revokedAt: at, alreadySent };
    },
    audit: () => ({ shareId: id, alreadySent }),
    events: () => [{ topic: 'screen.share_revoke', payload: { shareId: id } }],
  });
}

// ---------- send ----------

/** How often a recipient is taken at most: `again` of the queue starts its own count anew. */
export const SHARE_TRIES_MAX = 8;
/** The provider forgets a key after 24 hours; an hour before, the mail is not sent again. */
export const SHARE_KEY_MS = 23 * 60 * 60 * 1000;

/** The idempotency key of one mail: the same for every attempt. */
export const shareMailKey = (id: string, n: number): string => `screen-share:${id}:${n}`;

const MAIL_STATES = ['sent', 'held', 'limited', 'suppressed', 'paused', 'invalid'] as const;
/** What a mail that was tried ends as. */
export type MailState = (typeof MAIL_STATES)[number] | 'failed' | 'unconfirmed';

/**
 * What became of a recipient's mail as the message log knows it: the status of the row of its key
 * (a mail that went out is `sent`, whatever became of it later), `unconfirmed` without a row.
 */
export async function confirmedState(tx: TenantReadTx, id: string, n: number): Promise<MailState> {
  const [row] = await tx.query<{ status: string }>(
    `select status from tenant.email_messages
      where tenant_id = $1::uuid and idempotency_key = $2`,
    [tx.tenantId, shareMailKey(id, n)],
  );
  if (!row) return 'unconfirmed';
  if (row.status === 'failed') return 'failed';
  // `delayed`, `delivered`, `bounced` and `complained` are told of a mail that is out.
  return MAIL_STATES.find((state) => state === row.status) ?? 'sent';
}

/**
 * What a recipient ends as when its last attempt or the message log says `state`: after an attempt
 * nobody answered for, a refusal speaks of a later attempt only, and the mail may be out.
 */
export function outcomeOf(r: { unanswered?: boolean }, state: MailState): MailState {
  return r.unanswered && state !== 'sent' ? 'unconfirmed' : state;
}

/**
 * What a run may do with a recipient now: `claim` a queued one; `take_up` one whose run is dead or
 * gave its lease up; `give_up` such a one that may not be sent again; `wait` while a lease runs;
 * nothing with a `final` one.
 */
export type RecipientTurn = 'claim' | 'take_up' | 'give_up' | 'wait' | 'final';
export function recipientTurn(r: ShareRecipient, now: Date): RecipientTurn {
  if (r.state === 'queued') return 'claim';
  if (r.state !== 'sending') return 'final';
  if (r.leaseUntil !== undefined && Date.parse(r.leaseUntil) > now.getTime()) return 'wait';
  // Without a readable first claim the age is unknown: not sent again.
  const keyHolds = now.getTime() - Date.parse(r.claimedAt ?? '') < SHARE_KEY_MS;
  return keyHolds && (r.tries ?? 0) < SHARE_TRIES_MAX ? 'take_up' : 'give_up';
}

/** Why nothing may be sent for a share any more, whoever asks; null while it may. */
export function overCode(
  share: Pick<ShareFacts, 'revokedAt' | 'expiresAt'>,
  now: Date,
): 'revoked' | 'expired' | null {
  if (share.revokedAt !== null) return 'revoked';
  return Date.parse(share.expiresAt) <= now.getTime() ? 'expired' : null;
}

/** The share under its row lock until the transaction ends; null for none. */
async function lockShare(tx: TenantWriteTx, id: string): Promise<ShareFacts | null> {
  const [row] = await tx.query<StoredFacts>(
    `select ${FACT_COLUMNS} from tenant.shared_screens
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
  return row ? toFacts(row) : null;
}

/** The recipient without its lease, in `state` since `at`. */
function settled(r: ShareRecipient, state: RecipientState, at: string): ShareRecipient {
  const { leaseId: _id, leaseUntil: _until, ...rest } = r;
  return { ...rest, state, at };
}

/** One recipient of a share. */
export interface RecipientRef {
  id: string;
  n: number;
}

/**
 * Changes one recipient in a change of its own. `decide` gets the row under its lock and answers
 * what the recipient becomes, or throws `Answered` to write nothing.
 */
function changeRecipient<T>(
  db: TenantDb,
  actor: Actor,
  { id, n }: RecipientRef,
  action: string,
  none: T,
  decide: (
    tx: TenantWriteTx,
    share: ShareFacts,
    recipient: ShareRecipient,
  ) => Promise<{ to: ShareRecipient; answer: T; detail?: { [key: string]: Json } }>,
): Promise<T> {
  let recipients: ShareRecipient[] = [];
  let made: Awaited<ReturnType<typeof decide>> | undefined;
  return changeOrAnswer<T>(db, {
    actor,
    action,
    object: shareObject(id),
    authorize: async () => {},
    validate: async (tx) => {
      const share = await lockShare(tx, id);
      const recipient = share?.recipients.find((r) => r.n === n);
      if (!share || !recipient) throw new Answered(none);
      const decided = await decide(tx, share, recipient);
      recipients = share.recipients.map((r) => (r.n === n ? decided.to : r));
      made = decided;
    },
    apply: async (tx) => {
      await tx.query(
        `update tenant.shared_screens set recipients = $3::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, JSON.stringify(recipients)],
      );
      return made?.answer as T;
    },
    audit: () => ({ shareId: id, n, ...made?.detail }),
    events: () => [{ topic: action, payload: { shareId: id } }],
  });
}

export type TakenRecipient =
  | {
      taken: true;
      /** An earlier run took it before: its mail may be out. */
      takeUp: boolean;
      /** One of the attempts before had no answer (`outcomeOf`). */
      unanswered: boolean;
      leaseId: string;
      messageId: string;
      audience: 'member' | 'external';
    }
  /** `gone`: no share waits for mails any more; `later`: nothing to do with this one now. */
  | { taken: false; why: 'gone' | 'revoked' | 'expired' | 'later' };

/**
 * Takes a recipient for one attempt of `leaseMs`, in which nobody else sends to it. The first claim
 * fixes when it was, the audience (`o.audience`) and the id of the message; a take-up keeps them.
 * A take-up from an attempt that neither gave its lease back nor left a row in the message log
 * marks the recipient `unanswered`.
 */
export function takeRecipient(
  db: TenantDb,
  actor: Actor,
  ref: RecipientRef,
  o: { audience: 'member' | 'external'; leaseMs: number },
): Promise<TakenRecipient> {
  const not = (why: 'gone' | 'revoked' | 'expired' | 'later'): TakenRecipient => ({
    taken: false,
    why,
  });
  return changeRecipient<TakenRecipient>(
    db,
    actor,
    ref,
    'screen.share_claimed',
    not('gone'),
    async (tx, share, r) => {
      // The clock after the lock: a lease counts from the moment it is given.
      const now = new Date();
      if (share.state !== 'queued') throw new Answered(not('gone'));
      const over = overCode(share, now);
      if (over) throw new Answered(not(over));
      const turn = recipientTurn(r, now);
      if (turn !== 'claim' && turn !== 'take_up') throw new Answered(not('later'));
      const at = now.toISOString();
      const audience = r.audience ?? o.audience;
      const messageId = r.messageId ?? newId();
      const leaseId = newId();
      // A row is the truth about the attempt that wrote it, so that one was answered for.
      const unanswered =
        r.unanswered === true ||
        (turn === 'take_up' &&
          r.leaseId !== undefined &&
          (await confirmedState(tx, ref.id, ref.n)) === 'unconfirmed');
      const to: ShareRecipient = {
        ...r,
        ...(unanswered ? { unanswered } : {}),
        state: 'sending',
        audience,
        messageId,
        claimedAt: r.claimedAt ?? at,
        leaseId,
        leaseUntil: new Date(now.getTime() + o.leaseMs).toISOString(),
        tries: (r.tries ?? 0) + 1,
        at: turn === 'claim' ? at : (r.at ?? at),
      };
      return {
        to,
        answer: {
          taken: true,
          takeUp: turn === 'take_up',
          unanswered,
          leaseId,
          messageId,
          audience,
        },
        detail: { audience },
      };
    },
  );
}

/** The recipient is this lease's own to write; anything else writes nothing and answers false. */
function ownLease(r: ShareRecipient, leaseId: string): void {
  if (r.state !== 'sending' || r.leaseId !== leaseId) throw new Answered(false);
}

/** Writes what became of the mail; false, and nothing written, when the lease is not its own. */
export function recordRecipient(
  db: TenantDb,
  actor: Actor,
  ref: RecipientRef,
  o: { leaseId: string; state: MailState },
): Promise<boolean> {
  return changeRecipient(db, actor, ref, 'screen.share_sent', false, async (_tx, _share, r) => {
    ownLease(r, o.leaseId);
    const to = settled(r, o.state, new Date().toISOString());
    return { to, answer: true, detail: { status: o.state } };
  });
}

/**
 * Gives the lease up, so that the next run may act at once; false when it is not its own. Unless
 * the provider `tookNothing` for certain, the recipient is `unanswered` from now on.
 */
export function releaseRecipient(
  db: TenantDb,
  actor: Actor,
  ref: RecipientRef,
  o: { leaseId: string; tookNothing?: boolean },
): Promise<boolean> {
  return changeRecipient(db, actor, ref, 'screen.share_released', false, async (_tx, _share, r) => {
    ownLease(r, o.leaseId);
    const to = settled(r, 'sending', r.at ?? new Date().toISOString());
    return { to: o.tookNothing ? to : { ...to, unanswered: true }, answer: true };
  });
}

/**
 * Ends a recipient that may not be sent to again (`recipientTurn` `give_up`) as the message log
 * knows it (`outcomeOf`); null, and nothing written, when it is not at that point.
 */
export function giveUpRecipient(
  db: TenantDb,
  actor: Actor,
  ref: RecipientRef,
): Promise<MailState | null> {
  return changeRecipient<MailState | null>(
    db,
    actor,
    ref,
    'screen.share_sent',
    null,
    async (tx, _share, r) => {
      const now = new Date();
      if (recipientTurn(r, now) !== 'give_up') throw new Answered(null);
      const state = outcomeOf(r, await confirmedState(tx, ref.id, ref.n));
      return { to: settled(r, state, now.toISOString()), answer: state, detail: { status: state } };
    },
  );
}

/** How a mailed share ends; `code` is null when every recipient was tried. */
export interface ShareEnd {
  state: Exclude<ShareState, 'ready' | 'queued'>;
  code: string | null;
}

/**
 * The recipients of a share that ends at `at`: a queued one is `cancelled`, one at `sending` (its
 * run is dead) becomes what the message log knows of its mail (`outcomeOf`), a final one stays.
 */
async function endedRecipients(
  tx: TenantReadTx,
  share: Pick<ShareFacts, 'id' | 'recipients'>,
  at: string,
): Promise<ShareRecipient[]> {
  const ended: ShareRecipient[] = [];
  for (const r of share.recipients) {
    if (r.state === 'queued') ended.push(settled(r, 'cancelled', at));
    else if (r.state !== 'sending') ended.push(r);
    else ended.push(settled(r, outcomeOf(r, await confirmedState(tx, share.id, r.n)), at));
  }
  return ended;
}

/** How many of the mails went out for certain, and how many did not. */
function sentCounts(recipients: ShareRecipient[]): { sent: number; notSent: number } {
  const sent = recipients.filter((r) => r.state === 'sent').length;
  return { sent, notSent: recipients.length - sent };
}

/**
 * Writes the end of a share whose row lock the transaction holds, and tells the owner when a mail
 * did not go out (nobody when the owner is the reason, `member_missing`). `o.forget` leaves no
 * address in the row; `o.features` are the tenant's, when the caller has them.
 */
async function writeEnd(
  tx: TenantWriteTx,
  share: Pick<ShareFacts, 'id' | 'ownerId' | 'recipients'>,
  end: ShareEnd,
  at: string,
  o: { forget?: boolean; features?: readonly string[] } = {},
): Promise<void> {
  await tx.query(
    `update tenant.shared_screens
        set state = $3, code = $4, sent_at = $5::timestamptz, note = null, recipients = $6::jsonb
      where tenant_id = $1::uuid and id = $2::uuid`,
    [
      tx.tenantId,
      share.id,
      end.state,
      end.code,
      at,
      JSON.stringify(o.forget ? [] : share.recipients),
    ],
  );
  const { sent, notSent } = sentCounts(share.recipients);
  if (notSent === 0 || end.code === 'member_missing') return;
  const kind = end.state === 'rights_changed' ? SCREEN_SHARE_RIGHTS_CHANGED : SCREEN_SHARE_NOT_SENT;
  await notify(
    tx,
    {
      kind: kind.key,
      userIds: [share.ownerId],
      subject: { shareId: share.id, sent, notSent },
      dedupeKey: `share:${share.id}`,
    },
    o.features ? { features: o.features } : {},
  );
}

/**
 * The one end of a mailed share, in one change: every queued recipient is `cancelled`, one at
 * `sending` whose run is dead ends as the message log knows it, the note goes, and the owner is
 * told when a mail did not go out (nobody when the owner is the reason, `member_missing`). Null
 * when the share has ended, by this call or before; while a lease still runs nothing is written
 * and the answer is when it ends. `o.features` are the tenant's (`tenant_runtime`): without them
 * `notify` asks the platform for them while the share's row is locked.
 */
export function endShare(
  commit: CommitShare,
  actor: Actor,
  id: string,
  end: ShareEnd,
  o: { features?: readonly string[] } = {},
): Promise<{ waitUntil: string } | null> {
  let ended: Pick<ShareFacts, 'id' | 'ownerId' | 'recipients'> = {
    id,
    ownerId: '',
    recipients: [],
  };
  let at = '';
  return changeOrAnswer<{ waitUntil: string } | null>(commit, {
    actor,
    action: 'screen.share_finished',
    object: shareObject(id),
    authorize: async () => {},
    validate: async (tx) => {
      const share = await lockShare(tx, id);
      if (share?.state !== 'queued') throw new Answered(null);
      const now = new Date();
      at = now.toISOString();
      const waits = share.recipients.filter((r) => recipientTurn(r, now) === 'wait');
      const waitUntil = waits.map((r) => r.leaseUntil ?? at).sort()[0];
      if (waitUntil !== undefined) throw new Answered({ waitUntil });
      ended = { ...share, recipients: await endedRecipients(tx, share, at) };
    },
    apply: async (tx) => {
      await writeEnd(tx, ended, end, at, o);
      return null;
    },
    audit: () => ({
      shareId: id,
      state: end.state,
      code: end.code,
      ...sentCounts(ended.recipients),
    }),
    events: () => [{ topic: 'screen.share_finished', payload: { shareId: id } }],
  });
}

// ---------- opened ----------

// Only for a share that exists, so no row is left behind that no share would ever clear away: the
// key lock makes the daily job wait with the share until this row is there to go with it.
const NOTE_OPEN = `insert into tenant.shared_screen_opens
  (tenant_id, share_id, user_id, opened_on, opened_at)
  select s.tenant_id, s.id, $3::uuid, $4::date, $5::timestamptz
    from tenant.shared_screens s where s.tenant_id = $1::uuid and s.id = $2::uuid
    for key share of s
  on conflict do nothing
  returning 1 as noted`;

/**
 * Notes that `viewerId` opened the share, once a UTC day: true when this call wrote it (with the
 * audit row, the viewer as its actor), false when the day has it already or there is no share.
 */
export async function noteOpen(
  db: TenantDb,
  actor: Actor,
  shareId: string,
  viewerId: string,
  o: ShareClock = {},
): Promise<boolean> {
  if (!isId(shareId) || !isId(viewerId)) return false;
  const now = o.now ?? new Date();
  // Read first: every further opening of the day needs no write transaction.
  const seen = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.shared_screen_opens
        where tenant_id = $1::uuid and share_id = $2::uuid and user_id = $3::uuid
          and opened_on = $4::date`,
      [tx.tenantId, shareId, viewerId, dayOf(now)],
    ),
  );
  if (seen.length > 0) return false;
  return changeOrAnswer<boolean>(db, {
    actor: { ...actor, userId: viewerId },
    action: 'screen.share_open',
    object: shareObject(shareId),
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const noted = await tx.query(NOTE_OPEN, [
        tx.tenantId,
        shareId,
        viewerId,
        dayOf(now),
        now.toISOString(),
      ]);
      // Another request of the same person was first.
      if (noted.length === 0) throw new Answered(false);
      return true;
    },
    audit: () => ({ shareId }),
    events: () => [{ topic: 'screen.share_open', payload: { shareId } }],
  });
}

// ---------- expire ----------

/** The most shares one run of the daily job changes, over its three rules. */
export const SHARES_EXPIRE_SLICE = 1000;
/** The most shares of these it closes: each takes several statements of its own. */
export const SHARES_CLOSE_SLICE = 100;
/**
 * The most openings one run removes: 100 links opened by 200 people on 90 days have 1.8 million,
 * more than one statement can remove in its time.
 */
export const SHARE_OPENS_SLICE = 10_000;
/** A share still `queued` this long after it was made is closed. */
export const SHARE_STUCK_MS = DAY_MS;
/** A share is left alone until this long after the end of a lease: its run may still be at work. */
export const SHARE_LEASE_REST_MS = 60 * 60 * 1000;
/** The code of a share whose sending never ended. */
export const SHARE_TIMEOUT_CODE = 'timeout';

// The rules, once: a change is guarded by the very words its rows were found with. $1 is the
// tenant, $2 now; a share past its end belongs to the first rule alone.
const ENDED = 'tenant_id = $1::uuid and expires_at < $2::timestamptz';
const STANDS = 'tenant_id = $1::uuid and expires_at >= $2::timestamptz';
// $3: 30 days ago. A share still `queued` loses its addresses when it is closed, never under a run.
// It is never sent before it is made, so `created_at` has the same bound: that is the one
// `shared_screens_recipients_idx` can use.
const ADDRESSES_OLD = `${STANDS} and state <> 'queued' and recipients <> '[]'::jsonb
  and created_at < $3::timestamptz and coalesce(sent_at, created_at) < $3::timestamptz`;
// $3: 24 hours ago, $4: an hour ago, as the text a lease holds (ISO in UTC, so it sorts as time).
const STUCK = `${STANDS} and state = 'queued' and created_at < $3::timestamptz
  and not exists (
    select 1 from jsonb_array_elements(recipients) as r(value)
     where (r.value->>'leaseUntil') collate "C" > $4::text)`;

// Two runs of one moment: the second waits here, and then sees which openings the first has left.
// So does whoever writes an opening (`noteOpen`): none comes while the openings are counted.
const LOCK_ENDED = `select id::text as id from tenant.shared_screens
  where ${ENDED} and id = any($3::uuid[]) order by id for update`;
// The last opening of a full slice in the order of the primary key; no row when there are fewer.
// Read share by share, so that nothing after the slice is touched.
const LAST_OPENING = `select o.share_id::text as share, o.user_id::text as viewer,
    o.opened_on::text as day
  from unnest($2::uuid[]) as s(id)
 cross join lateral (
   select share_id, user_id, opened_on from tenant.shared_screen_opens
    where tenant_id = $1::uuid and share_id = s.id
    order by user_id, opened_on limit ${SHARE_OPENS_SLICE}) o
 offset ${SHARE_OPENS_SLICE - 1} limit 1`;
const REMOVE_OPENINGS = `with gone as (
    delete from tenant.shared_screen_opens
     where tenant_id = $1::uuid and share_id = any($2::uuid[])
       and (share_id, user_id, opened_on) <= ($3::uuid, $4::uuid, $5::date)
    returning 1)
  select count(*)::int as n from gone`;

/**
 * Removes a slice of the openings of the shares `ids` that are past their end, and locks these
 * shares; 0, and nothing removed, when their openings do not fill the slice. A range and not a list
 * of openings: a join with one is slow by the square when the planner knows no figures of a tenant.
 */
async function removeOpenings(tx: TenantWriteTx, ended: unknown[], ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const locked = await tx.query<{ id: string }>(LOCK_ENDED, [...ended, ids]);
  const shares = locked.map((r) => r.id);
  const [last] = await tx.query<{ share: string; viewer: string; day: string }>(LAST_OPENING, [
    tx.tenantId,
    shares,
  ]);
  if (!last) return 0;
  // An id sorts as text as PostgreSQL sorts it: only the shares the slice reaches are named.
  const reached = shares.filter((id) => id <= last.share);
  const [gone] = await tx.query<{ n: number }>(REMOVE_OPENINGS, [
    tx.tenantId,
    reached,
    last.share,
    last.viewer,
    last.day,
  ]);
  return gone?.n ?? 0;
}

/** How many shares a run of the daily job changed, by rule. */
export interface SharesExpired {
  /** Only of a run whose slice of openings was full: so many went, and their shares not yet. */
  openings?: number;
  /** Past their end: gone, with their openings. */
  removed: number;
  /** Their addresses and note are gone. */
  emptied: number;
  /** Their sending never ended: `failed`, `timeout`. */
  closed: number;
}

/**
 * One slice of the daily clearing of a tenant's shares at `now`, in one `ctx.commit` that writes
 * counts only: shares past their end are removed with their openings; addresses and note go 30 days
 * after sending; a share still `queued` after a day ends `failed` with code `timeout`, as `endShare`
 * would end it. While the openings of the shares past their end fill `SHARE_OPENS_SLICE`, a slice of
 * them goes and these shares wait for the next run; the other two rules then have the whole
 * `SHARES_EXPIRE_SLICE`. Nothing is written when nothing is due. True when more may be left.
 */
export async function expireShares(
  ctx: Pick<JobContext, 'tenantId' | 'db' | 'actor' | 'commit'>,
  now: Date,
): Promise<boolean> {
  const at = now.toISOString();
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const ended = [ctx.tenantId, at];
  const old = [ctx.tenantId, at, before(SHARE_LIMITS.addressDays * DAY_MS)];
  const stuck = [ctx.tenantId, at, before(SHARE_STUCK_MS), before(SHARE_LEASE_REST_MS)];

  const due = await ctx.db.read(async (tx) => {
    const idsOf = async (rule: string, params: unknown[], order: string, limit: number) => {
      const rows = await tx.query<{ id: string }>(
        `select id::text as id from tenant.shared_screens where ${rule}
          order by ${order}, id limit ${limit}`,
        params,
      );
      return rows.map((r) => r.id);
    };
    return {
      remove: await idsOf(ENDED, ended, 'expires_at', SHARES_EXPIRE_SLICE),
      close: await idsOf(STUCK, stuck, 'created_at', SHARES_CLOSE_SLICE),
      empty: await idsOf(ADDRESSES_OLD, old, 'created_at', SHARES_EXPIRE_SLICE),
    };
  });
  if (due.remove.length + due.close.length + due.empty.length === 0) return false;
  // Read once here, not for each share that is closed.
  const features =
    due.close.length > 0
      ? ((await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [])
      : [];

  let more = false;
  await changeOrAnswer<SharesExpired | null>((change) => ctx.commit(change), {
    actor: ctx.actor,
    action: 'screen.share_expired',
    object: shareObject(ctx.tenantId),
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const counts: SharesExpired = { removed: 0, emptied: 0, closed: 0 };
      const openings = await removeOpenings(tx, ended, due.remove);
      const full = openings > 0;
      if (full) counts.openings = openings;
      // What of the shares found this run changes: the three rules share the slice in this order.
      const remove = full ? [] : due.remove;
      const close = due.close.slice(0, SHARES_EXPIRE_SLICE - remove.length);
      const empty = due.empty.slice(0, SHARES_EXPIRE_SLICE - remove.length - close.length);
      more =
        full ||
        remove.length + close.length + empty.length >= SHARES_EXPIRE_SLICE ||
        close.length >= SHARES_CLOSE_SLICE;
      if (remove.length > 0) {
        const gone = await tx.query<{ id: string }>(
          `delete from tenant.shared_screens where ${ENDED} and id = any($3::uuid[])
            returning id::text as id`,
          [...ended, remove],
        );
        counts.removed = gone.length;
        // What openings they had left: fewer than the slice.
        await tx.query(
          `delete from tenant.shared_screen_opens
            where tenant_id = $1::uuid and share_id = any($2::uuid[])`,
          [tx.tenantId, gone.map((r) => r.id)],
        );
      }
      if (empty.length > 0) {
        const emptied = await tx.query(
          `update tenant.shared_screens set recipients = '[]'::jsonb, note = null
            where ${ADDRESSES_OLD} and id = any($4::uuid[])
            returning 1 as emptied`,
          [...old, empty],
        );
        counts.emptied = emptied.length;
      }
      if (close.length > 0) {
        // The row locks: a run that sends claims a recipient under the same one, so its claim is
        // seen here and the share left alone, or it finds that the share waits for no mail.
        const rows = await tx.query<StoredFacts>(
          `select ${FACT_COLUMNS} from tenant.shared_screens where ${STUCK} and id = any($5::uuid[])
            order by id for update`,
          [...stuck, close],
        );
        for (const row of rows) {
          const share = toFacts(row);
          const forget =
            Date.parse(share.createdAt) < now.getTime() - SHARE_LIMITS.addressDays * DAY_MS;
          await writeEnd(
            tx,
            { ...share, recipients: await endedRecipients(tx, share, at) },
            { state: 'failed', code: SHARE_TIMEOUT_CODE },
            at,
            { forget, features },
          );
          counts.closed += 1;
          if (forget) counts.emptied += 1;
        }
      }
      // Another change was first with every one of them.
      if (openings + counts.removed + counts.emptied + counts.closed === 0)
        throw new Answered(null);
      return counts;
    },
    audit: (c) => ({ ...c }),
    events: (c) => [{ topic: 'screen.share_expired', payload: { ...c } }],
  });
  return more;
}
