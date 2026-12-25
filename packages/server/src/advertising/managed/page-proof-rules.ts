// Since when and until when a Page is proven to be the tenant's (autobuild/specs/TADM/SPEC.md
// Q41.1234). Pure: from the columns of a request and an instant. The chain, the gap of 48 hours, the
// 180 days and "each proof is judged alone" stand here and nowhere else.
//
// A proof has the instant at which its list was **asked for**, or staff answered. The `after…`
// functions answer the columns to write, `{}` when there is nothing to write; whoever writes them
// does so `where identity_id =` the id the list was asked for (TADMS16b). That another Page, or
// "Lost", clears everything is the store's (TADMS16d).
//
// Answers may arrive in any order. Where the columns cannot tell what the right order would have
// proved, they prove less, never more: another company's leads must not reach this tenant.
import { DAY_MS, HOUR_MS, instant, millis } from './look-times.ts';
import type { RequestRow } from './request.ts';

export interface PageProof {
  /** The first proof of the present hold. */
  from: string;
  /** Since when sign-in proofs follow each other without a gap; null: no sign-in proof now. */
  signedFrom: string | null;
  /** The last proof. */
  until: string;
}

export type ProofColumns = Pick<
  RequestRow,
  | 'identityId'
  | 'identityProvedFrom'
  | 'identitySignedFrom'
  | 'identitySignedAt'
  | 'identityStaffAt'
  | 'identityMissingAt'
  | 'identityChangedAt'
>;

/** A sign-in proof counts so long, and a longer time without one is a gap. */
const SIGNED_MS = 48 * HOUR_MS;
/** An answer of staff counts so long, and is asked for again so long before its end. */
const STAFF_MS = 180 * DAY_MS;
const STAFF_AGAIN_MS = 30 * DAY_MS;
/** How much older than what stands an answer may be and still be one that only arrived late. */
const LATE_MS = HOUR_MS;
/** A clock may be so much behind the one that dated what stands; further ahead nothing counts. */
const AHEAD_MS = HOUR_MS;
const ASK_EVERY_MS = 20 * HOUR_MS;
const RETRY_MS = HOUR_MS;
/** The second list without the Page counts so long after the first. */
const SECOND_LIST_MS = HOUR_MS;
const UNPROVEN_MS = 30 * DAY_MS;
const UNANSWERED_MS = 14 * DAY_MS;

/** Null is before everything. */
const at = (value: string | null): number => (value === null ? -Infinity : millis(value));
const text = (ms: number): string => new Date(ms).toISOString();

/**
 * A list of one of the tenant's connections, asked for at `askedAt`, has the Page. It moves the
 * proof that stands only forward. One asked for at most an hour before what stands arrived late: it
 * belongs to the run it joins without a gap, so it may move the start of the chain and of the hold
 * back. Any other older one changes nothing.
 */
export function afterSignIn(columns: ProofColumns, askedAt: string): Partial<ProofColumns> {
  const asked = millis(askedAt);
  if (columns.identityId === null || asked <= at(columns.identityChangedAt)) return {};
  const proved = at(columns.identityProvedFrom);
  const signed = at(columns.identitySignedAt);
  const start = at(columns.identitySignedFrom);
  const staff = at(columns.identityStaffAt);
  const missing = at(columns.identityMissingAt);
  const patch: Partial<ProofColumns> = {};
  const value = instant(askedAt);
  if (proved === -Infinity || (asked < proved && Math.max(signed, staff) - asked <= LATE_MS)) {
    patch.identityProvedFrom = value;
  }
  if (asked > signed) {
    // 48 hours without one, or a list without the Page or an answer of staff after the last
    // sign-in proof. Also when that is later than this one: it may have replaced an earlier one.
    patch.identitySignedAt = value;
    if (asked - signed > SIGNED_MS || missing > signed || staff > signed) {
      patch.identitySignedFrom = value;
    }
  } else if (asked < start && signed - asked <= LATE_MS && missing < asked && staff < asked) {
    patch.identitySignedFrom = value;
  }
  return patch;
}

/** The columns that end a chain which a list or an answer of this instant turns out to lie in. */
function cut(columns: ProofColumns, instantMs: number): Partial<ProofColumns> {
  const inside =
    columns.identitySignedFrom !== null &&
    instantMs >= at(columns.identitySignedFrom) &&
    instantMs <= at(columns.identitySignedAt);
  return inside ? { identitySignedFrom: columns.identitySignedAt } : {};
}

/** Whether an answer from before the last change belongs to the hold that stands: its chain says so. */
const inHold = (columns: ProofColumns, instantMs: number): boolean =>
  columns.identitySignedFrom !== null && instantMs >= at(columns.identitySignedFrom);

/**
 * Staff answered `allow` on `page_check` at `answeredAt`. An answer from before the last change
 * proves nothing, but in the hold that stands it still ends the chain.
 */
export function afterStaff(columns: ProofColumns, answeredAt: string): Partial<ProofColumns> {
  const answered = millis(answeredAt);
  if (columns.identityId === null) return {};
  if (!inHold(columns, answered) && answered <= at(columns.identityChangedAt)) return {};
  const proved = at(columns.identityProvedFrom);
  const staff = at(columns.identityStaffAt);
  const stands = Math.max(staff, at(columns.identitySignedAt));
  const patch: Partial<ProofColumns> = cut(columns, answered);
  const value = instant(answeredAt);
  if (proved === -Infinity || (answered < proved && stands - answered <= LATE_MS)) {
    patch.identityProvedFrom = value;
  }
  if (answered > staff) patch.identityStaffAt = value;
  return patch;
}

/**
 * A complete list without the Page: every working connection gave a complete list and none had it.
 * `identity_missing_at` keeps the first one since the last proof, from which the 60 minutes run. A
 * later one of that run is kept in `identity_changed_at`: no proof asked for before it counts, also
 * when that proof arrives after it. One asked for before the last change counts only when it lies in
 * or after the chain that stands, so never for an earlier hold.
 */
export function afterListWithout(columns: ProofColumns, askedAt: string): Partial<ProofColumns> {
  const asked = millis(askedAt);
  if (columns.identityId === null) return {};
  if (!inHold(columns, asked) && asked <= at(columns.identityChangedAt)) return {};
  const missing = at(columns.identityMissingAt);
  const patch = cut(columns, asked);
  const proof = Math.max(at(columns.identitySignedAt), at(columns.identityStaffAt));
  if (missing === -Infinity || (asked > missing && proof > missing)) {
    patch.identityMissingAt = instant(askedAt);
  } else if (asked > missing && asked > at(columns.identityChangedAt)) {
    patch.identityChangedAt = instant(askedAt);
  }
  return patch;
}

/**
 * A change of Q41.1234 for the same Page. No proof that stands counts after it, also when the clock
 * went back and the change has an earlier instant than they.
 */
export function afterChange(columns: ProofColumns, changedAt: string): Partial<ProofColumns> {
  const changed = Math.max(
    millis(changedAt),
    at(columns.identitySignedAt),
    at(columns.identityStaffAt),
  );
  return changed > at(columns.identityChangedAt) ? { identityChangedAt: text(changed) } : {};
}

/** Each proof is judged alone: later than the last change and the last list without the Page. */
function counts(columns: ProofColumns, value: string | null, lasts: number, now: number) {
  return (
    value !== null &&
    at(value) > at(columns.identityChangedAt) &&
    at(value) > at(columns.identityMissingAt) &&
    now - at(value) <= lasts &&
    at(value) - now <= AHEAD_MS
  );
}

/** The proof of the Page at `now`; null: none, and nothing is read. */
export function proofOf(columns: ProofColumns, now: string): PageProof | null {
  const time = millis(now);
  if (columns.identityId === null || columns.identityProvedFrom === null) return null;
  const from = instant(columns.identityProvedFrom);
  const { identitySignedFrom: start, identitySignedAt: signed, identityStaffAt: staff } = columns;
  if (signed !== null && counts(columns, signed, SIGNED_MS, time)) {
    return { from, signedFrom: start === null ? null : instant(start), until: instant(signed) };
  }
  if (staff !== null && counts(columns, staff, STAFF_MS, time)) {
    return { from, signedFrom: null, until: instant(staff) };
  }
  return null;
}

export interface ProofFacts {
  /** A connection of the tenant can list Pages; false: only staff can vouch. */
  canSignIn: boolean;
  /** When a list was last asked for, or should have been sent, whatever became of it. */
  lastTriedAt: string | null;
  /** When the `page_check` that is open was opened; null: none is open. */
  pageCheckSince: string | null;
  /** The last **complete** list without the Page was asked for then; one that broke off is none. */
  lastCompleteWithoutAt: string | null;
  /** Staff answered `refuse` then, for the hold that stands: one of an earlier hold is null here. */
  refusedAt: string | null;
}

/**
 * `page_choose`: the sign-in does not prove the Page at the moment, ask the customer to sign in
 * again and look within the hour. `page_check`: open the task, or leave the open one.
 */
export type NextProof =
  | { do: 'ask' | 'page_check' | 'page_choose' | 'lost' }
  | { do: 'wait'; until: string };

/** Two complete lists without the Page, 60 minutes apart and no proof between them. */
function goneTwice(columns: ProofColumns, lastWithoutAt: string | null): boolean {
  const missing = at(columns.identityMissingAt);
  return (
    columns.identityMissingAt !== null &&
    at(columns.identitySignedAt) <= missing &&
    at(columns.identityStaffAt) <= missing &&
    at(lastWithoutAt) - missing >= SECOND_LIST_MS
  );
}

/** When the next list is to be asked for; `now` or earlier: at once. */
function askAt(columns: ProofColumns, facts: ProofFacts, now: number): number {
  const tried = at(facts.lastTriedAt);
  // Never tried, a try that the clock does not allow yet, a change, or an answer of staff since.
  if (
    tried === -Infinity ||
    tried - now > AHEAD_MS ||
    at(columns.identityChangedAt) > tried ||
    at(columns.identityStaffAt) > tried
  ) {
    return now;
  }
  if (at(columns.identitySignedAt) >= tried) return tried + ASK_EVERY_MS;
  const missing = at(columns.identityMissingAt);
  if (at(facts.lastCompleteWithoutAt) >= tried && missing > at(columns.identitySignedAt)) {
    return missing + SECOND_LIST_MS;
  }
  return tried + RETRY_MS;
}

/** What is to be done now about the proof of the Page of a request. */
export function nextProof(columns: ProofColumns, facts: ProofFacts, now: string): NextProof {
  const time = millis(now);
  if (columns.identityId === null) return { do: 'page_choose' };
  if (at(facts.refusedAt) !== -Infinity || goneTwice(columns, facts.lastCompleteWithoutAt)) {
    return { do: 'lost' };
  }
  if (!facts.canSignIn) {
    // Only staff can prove it: never lost for lack of a proof, however slow they are.
    const staff = columns.identityStaffAt;
    const again = at(staff) + STAFF_MS - STAFF_AGAIN_MS;
    return counts(columns, staff, STAFF_MS, time) && time < again
      ? { do: 'wait', until: text(again) }
      : { do: 'page_check' };
  }
  // The 30 days run from the last proof or change: a sign-in that is new has all of them.
  const since = Math.max(
    at(columns.identitySignedAt),
    at(columns.identityStaffAt),
    at(columns.identityChangedAt),
  );
  const unproven = since === -Infinity ? Infinity : since + UNPROVEN_MS;
  const lostAt =
    facts.pageCheckSince === null
      ? Infinity
      : Math.max(millis(facts.pageCheckSince), unproven) + UNANSWERED_MS;
  const proven = proofOf(columns, now) !== null;
  // An answer of staff holds 180 days: while a proof counts, the Page is not lost for lack of one.
  if (time >= lostAt && !proven) return { do: 'lost' };
  if (facts.pageCheckSince === null && time >= unproven) return { do: 'page_check' };
  const ask = askAt(columns, facts, time);
  if (ask <= time) return { do: 'ask' };
  if (!proven) return { do: 'page_choose' };
  const check = facts.pageCheckSince === null ? unproven : Infinity;
  return { do: 'wait', until: text(Math.min(ask, check)) };
}
