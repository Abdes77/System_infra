// An answer to the question on visits, stored (track TWS3; autobuild/SPEC.md "Contracts of this
// track", Q45.304): the visitor, the proof in `tenant.site_consents` and what runs with a yes, in one
// change. What a stranger causes here leaves ids and codes in the audit row and the event, and
// neither the visitor's id nor a word of what was sent.
//
// Once by the words: the claim holds the ticket's command and the digest of its words, so the same
// words get the first answer and other ones are asked again. A new visitor's token is made of the
// command, so the same ticket always finds the same visitor: one whose row is gone was taken back,
// and is never made again. `suspect` and the numbers below say what may be ADDED. None of them holds
// up a refusal of somebody who has a visitor, nor the end of advertising: that is taken back (back.ts)
// whatever its ticket did before, also for the visitor of a yes whose reply was lost.
import { createHash } from 'node:crypto';
import {
  type Change,
  claimCommand,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type Answer, WORDING } from '@erp/site';
import { countDoor, type DoorDeps, type SiteRef, type Ticket } from '../door/index.ts';
import { senderOf } from '../door/sender.ts';
import { cutLanding, LANDING_MAX, type SiteVisitor } from '../visitor.ts';
import { referrerHost } from '../visits/message.ts';
import { addConsent, TRIES, takeBack, withTries } from './back.ts';
import { consentGiven } from './given.ts';
import { type Basis, tokenHash, visitorToken } from './visitors.ts';

export interface GivenAnswer {
  site: SiteRef;
  ticket: Ticket;
  /** Who the browser's cookie says it is (`holderOf`); null for somebody without a visitor. */
  visitor: { id: string } | null;
  what: Answer['what'];
  basis: Basis | 'no' | 'signal';
  /** Answered by our script. */
  scripted: boolean;
  /**
   * Whether something may be added: a visitor, the proof of a refusal without one, or a visitor's
   * changed answer. What is taken back is done without it.
   */
  mayAdd: boolean;
  /**
   * The ticket's page is not known to be one visitors may see: then only what takes back is done.
   * Absent: it is known, or nobody asked because all is refused.
   */
  unplaced?: true;
  /** One of the document's. */
  language: string;
  /** Nothing was typed and the first screen not left behind. */
  fresh: boolean;
  /** Path and query of the page, and the address that led to it: a stranger's words. */
  from: string | null;
  ref: string | null;
  country: string | null;
  now: Date;
}

export type GivenState =
  /** `token`: for the cookie of a visitor this ticket made, the same again for the same ticket. */
  | { state: 'given'; answer: Answer; token: string | null }
  /** A yes that may not add a visitor or change an answer: nothing was stored. */
  | { state: 'full' }
  /**
   * Other words with a used ticket: ask again. Nothing of them was stored, but where they refuse, the
   * visitor a lost yes with this ticket had made was taken back.
   */
  | { state: 'reused' };

const HOUR = 3600;
/**
 * New visitors in an hour; those nobody asked and those who said yes are counted apart. `block`: of
 * one IPv6 /48 at all sites of a company. The door lets one network pass unsuspected up to 19,500
 * times in an hour of its own, but its hours and ours do not begin together: a flood across the end
 * of one of the door's would fill the site's number. Twice the block's does not.
 */
export const NEW_VISITORS = {
  block: { window: HOUR, max: 9_500 },
  site: { window: HOUR, max: 20_000 },
  tenant: { window: HOUR, max: 60_000 },
} as const;
/** Refusals without a visitor written down in an hour at a site; above it only the cookie is set. */
export const REFUSALS = { window: HOUR, max: 2_000 } as const;

/** Changed answers of one visitor in an hour; what is taken back is none of them. */
export const CHANGES = { window: HOUR, max: 20 } as const;
/**
 * And of all visitors of one IPv6 /48 at a company: each change is an audit row and a proof, kept for
 * years, and a /48 has 65,536 addresses for the door's 300 and as many visitors as `NEW_VISITORS` gives.
 */
export const NETWORK_CHANGES = { window: HOUR, max: NEW_VISITORS.block.max } as const;

/** Counts one more new visitor; false when there were too many. What many share comes last. */
export async function roomForVisitor(
  { tenantId, siteId }: SiteRef,
  kind: 'yes' | 'unasked',
  ip: string | null,
  deps?: DoorDeps,
): Promise<boolean> {
  const block = senderOf(ip).networks?.block;
  const name = `consent-new:${kind}`;
  const held = async (key: string, rule: { window: number; max: number }): Promise<boolean> =>
    (await countDoor(`${name}:${key}`, rule, deps)).allowed;
  return (
    (block === undefined || (await held(`block:${tenantId}:${block}`, NEW_VISITORS.block))) &&
    (await held(`site:${tenantId}:${siteId}`, NEW_VISITORS.site)) &&
    (await held(`tenant:${tenantId}`, NEW_VISITORS.tenant))
  );
}

/** Counts one more refusal without a visitor; false when its proof is not written any more. */
export async function roomForRefusal(
  { tenantId, siteId }: SiteRef,
  deps?: DoorDeps,
): Promise<boolean> {
  return (await countDoor(`consent-no:${tenantId}:${siteId}`, REFUSALS, deps)).allowed;
}

/** Counts one more changed answer of a visitor; false when there were too many. */
export async function roomForChange(
  { tenantId, siteId }: SiteRef,
  visitorId: string,
  ip: string | null,
  deps?: DoorDeps,
): Promise<boolean> {
  const who = createHash('sha256').update(visitorId).digest('hex');
  const own = await countDoor(`consent-change:${tenantId}:${siteId}:${who}`, CHANGES, deps);
  const block = senderOf(ip).networks?.block;
  if (!own.allowed || block === undefined) return own.allowed;
  const key = `consent-change-block:${tenantId}:${block}`;
  return (await countDoor(key, NETWORK_CHANGES, deps)).allowed;
}

/** `YYYYMMDD` in UTC. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10).replaceAll('-', '');

/** The answer "no" of today. */
export const refusalOf = (now: Date): Answer => ({
  wording: WORDING,
  day: dayOf(now),
  what: 'none',
  basis: 'no',
});

const SAID: Readonly<Record<Basis, Answer['basis']>> = {
  yes: 'yes',
  yes_over_signal: 'over',
  not_asked: 'unasked',
};

/** What a visitor's row says, in the words of the cookie. */
export const answerOf = (row: { basis: Basis; marketing: boolean }, day: string): Answer => ({
  wording: WORDING,
  day,
  what: row.marketing ? 'all' : 'stats',
  basis: SAID[row.basis],
});

/** In place of the host, which a page does not send. */
const HERE = 'https://site.invalid';

/** The landing address as it may be stored: whole only with advertising; null for another site's. */
function landingOf(from: string | null, marketing: boolean): string | null {
  if (from === null) return null;
  let url: URL;
  try {
    url = new URL(from, HERE);
  } catch {
    return null;
  }
  if (url.origin !== HERE) return null;
  const whole = `/${url.pathname.replace(/^\/+/, '')}${url.search}`;
  return marketing && whole.length <= LANDING_MAX ? whole : cutLanding(whole);
}

type Row = { id: string; basis: Basis; marketing: boolean; landing: string | null };

/** The row of a visitor, by the id or by the token, or undefined; `lock`: for update. */
async function rowOf(
  tx: TenantWriteTx,
  siteId: string,
  who: { id: string } | { token: string } | null,
  lock = false,
): Promise<Row | undefined> {
  if (who === null) return undefined;
  const [by, value] =
    'id' in who ? ['id = $3::uuid', who.id] : ['token_hash = $3', tokenHash(who.token)];
  const [row] = await tx.query<Row>(
    `select id::text as id, basis, marketing, landing from tenant.site_visitors
      where tenant_id = $1::uuid and site_id = $2::uuid and ${by} ${lock ? 'for update' : ''}`,
    [tx.tenantId, siteId, value],
  );
  return row;
}

/** Ends the change with this answer and nothing written. */
class Settled extends Error {
  constructor(readonly result: GivenState) {
    super('settled');
  }
}

/** A yes once more: what the row says now, or the refusal when it is gone. */
async function again(tx: TenantWriteTx, input: GivenAnswer): Promise<GivenState> {
  const { site, visitor, ticket, now } = input;
  const token = visitor === null ? visitorToken(site, ticket.command) : null;
  const row = await rowOf(tx, site.siteId, token === null ? visitor : { token });
  return row
    ? { state: 'given', answer: answerOf(row, dayOf(now)), token }
    : { state: 'given', answer: refusalOf(now), token: null };
}

/** Makes the visitor of this ticket. */
async function add(tx: TenantWriteTx, input: GivenAnswer, basis: Basis): Promise<SiteVisitor> {
  const { site, ticket, what, from, ref, now } = input;
  const marketing = what === 'all';
  const landing = landingOf(from, marketing);
  const id = newId();
  const added = await tx.query(
    `insert into tenant.site_visitors
       (tenant_id, id, site_id, token_hash, basis, scripted, marketing, landing, referrer_host,
        landed_at, country)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11)
     on conflict (tenant_id, site_id, token_hash) do nothing
     returning 1 as added`,
    [
      tx.tenantId,
      id,
      site.siteId,
      tokenHash(visitorToken(site, ticket.command)),
      basis,
      input.scripted,
      marketing,
      landing,
      referrerHost(ref, [site.host]),
      now,
      input.country,
    ],
  );
  // The log of commands forgets after days; the visitor of this ticket may still be there.
  if (added.length === 0) throw new Settled(await again(tx, input));
  return { id, marketing, landingUrl: landing };
}

/**
 * Changes the answer of a visitor whose row is locked. Advertising that ends is taken back from
 * whatever keeps a trace. Where nobody was asked, nothing is added to what this visitor had allowed.
 */
async function change(
  tx: TenantWriteTx,
  siteId: string,
  row: Row,
  basis: Basis,
  wanted: boolean,
): Promise<SiteVisitor> {
  const marketing = wanted && (basis !== 'not_asked' || row.marketing);
  const landing = marketing ? row.landing : cutLanding(row.landing);
  if (row.marketing && !marketing) {
    await takeBack(tx, { siteId, visitorId: row.id, all: false });
  }
  await tx.query(
    `update tenant.site_visitors set basis = $4, marketing = $5, landing = $6
      where tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid`,
    [tx.tenantId, siteId, row.id, basis, marketing, landing],
  );
  return { id: row.id, marketing, landingUrl: landing };
}

/** What the log of commands knows of a ticket: `same`, these very words; `other`, other ones. */
type Used = 'never' | 'same' | 'other';

async function claimed(
  tx: TenantWriteTx,
  claim: Parameters<typeof claimCommand>[1],
): Promise<Used> {
  try {
    return (await claimCommand(tx, claim)).replay ? 'same' : 'never';
  } catch (error) {
    // No statement failed: the change may go on.
    if (error instanceof ValidationError && error.issues.some((i) => i.code === 'key_reused')) {
      return 'other';
    }
    throw error;
  }
}

/**
 * Stores an answer once. A refusal takes back the visitor the browser's cookie names, or without one
 * the visitor this very ticket had made. It rejects when the database does not answer, or ended the
 * change `tries` times for another one; the same words sent again then find what was stored, if
 * anything was.
 */
export function giveAnswer(
  db: TenantDb,
  input: GivenAnswer,
  tries: number = TRIES,
): Promise<GivenState> {
  return withTries(() => giveOnce(db, input), tries);
}

async function giveOnce(db: TenantDb, input: GivenAnswer): Promise<GivenState> {
  const { site, ticket, visitor, what, basis, mayAdd, now } = input;
  const { siteId } = site;
  const yes = basis === 'no' || basis === 'signal' ? null : basis;
  if ((yes === null) !== (what === 'none'))
    throw new TypeError('giveAnswer: what and basis differ');
  const refusal: GivenState = { state: 'given', answer: refusalOf(now), token: null };

  const actor = { userId: null, staffId: null, requestId: newId() };
  const action = 'site.consent';
  const consentId = newId();
  /** Codes and the id of the proof: this is kept for years. */
  const detailOf = (answer: Answer): JsonObject => ({ consentId, what: answer.what, basis });
  let used = 'never' as Used;
  /** Whose answer changes, or is taken back. */
  let known: Row | undefined;
  const stored: Change<Answer> = {
    actor,
    action,
    object: { kind: 'site', id: siteId },
    async authorize(tx) {
      const object = { kind: 'site.sending', id: `${siteId}:${ticket.digest}` };
      used = await claimed(tx, { commandId: ticket.command, actor, action, object });
      if (yes === null) {
        const whom = visitor ?? { token: visitorToken(site, ticket.command) };
        known = await rowOf(tx, siteId, whom, true);
        // Before the number and before the ticket: neither keeps anybody from taking back.
        if (known !== undefined) return;
        if (visitor === null && used === 'other') throw new Settled({ state: 'reused' });
        if (visitor !== null || used === 'same' || !mayAdd) throw new Settled(refusal);
        return;
      }
      if (used === 'other') throw new Settled({ state: 'reused' });
      if (used === 'same') throw new Settled(await again(tx, input));
      if (visitor !== null) {
        known = await rowOf(tx, siteId, visitor, true);
        // Taken back since the request was read: this yes came too late.
        if (known === undefined) throw new Settled(refusal);
      }
      const endsAdvertising = known?.marketing === true && what === 'stats';
      if (endsAdvertising) return;
      // Another tab ended it a moment ago: there is nothing left to take back, and nothing is added.
      if (input.unplaced) throw new Settled(await again(tx, input));
      if (!mayAdd) throw new Settled({ state: 'full' });
    },
    validate: async () => {},
    async apply(tx) {
      let who: SiteVisitor | null = null;
      if (yes === null) {
        if (known) await takeBack(tx, { siteId, visitorId: known.id, all: true });
      } else {
        who = known
          ? await change(tx, siteId, known, yes, what === 'all')
          : await add(tx, input, yes);
      }
      await addConsent(tx, {
        id: consentId,
        siteId,
        visitorId: who?.id ?? known?.id ?? null,
        at: now,
        basis,
        statistics: who !== null,
        marketing: who?.marketing ?? false,
        language: input.language,
        country: input.country,
      });
      if (who === null || yes === null) return refusalOf(now);
      if (!input.unplaced) {
        const { versionId, pageKey } = ticket;
        await consentGiven(tx, { visitor: who, siteId, versionId, pageKey, fresh: input.fresh });
      }
      return answerOf({ basis: yes, marketing: who.marketing }, dayOf(now));
    },
    audit: detailOf,
    events: (answer) => [{ topic: 'site.consent', payload: { siteId, ...detailOf(answer) } }],
  };
  try {
    const answer = await commitChange(db, stored);
    // The lost yes is taken back; what the person wants now is still to be asked.
    if (yes === null && visitor === null && used === 'other') return { state: 'reused' };
    const token = yes !== null && visitor === null ? visitorToken(site, ticket.command) : null;
    return { state: 'given', answer, token };
  } catch (error) {
    if (error instanceof Settled) return error.result;
    throw error;
  }
}
