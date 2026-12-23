// Whose Page it was at the time of a lead (Q41.1615). A route says who holds a Page here, not whether
// it was sold outside and came back, so a lead is judged by its own time against the proofs of control,
// and a chain of sign-in proofs says which times count. Pure: no clock, no database; the caller gives
// every time as ISO text in UTC, and times are compared as instants, never as text.
import { DAY_MS, MINUTE_MS } from './time.ts';

/** The proof of control over a Page that one account of the tenant holds. */
export interface PageProof {
  /** The first proof of the present hold. */
  from: string;
  /** Since when sign-in proofs follow each other without a gap; null: no sign-in proof now. */
  signedFrom: string | null;
  /** The last proof. */
  until: string;
}

/** The form a lead stands in: whether it is our own by its marker, and whether it is read. */
export interface PageLeadForm {
  ours: boolean;
  reading: boolean;
}

/** The ad a lead names: of this tenant, of somebody else, not known yet, or none at all. */
export type PageLeadAd = 'ours' | 'foreign' | 'unknown' | 'none';

export type PageLeadVerdict =
  | { verdict: 'take' }
  | { verdict: 'drop'; why: 'clock' | 'before_hold' | 'not_ours' | 'form_not_read' }
  | { verdict: 'hold'; why: 'newer_than_proof' | 'ad_unknown' };

/** What a scope keeps of the sign-in proofs of its Page. */
export interface ChainState {
  /** The first proof of the chain; null when there is no chain. */
  chainFrom: string | null;
  /**
   * The last proof of the chain. While `chainFrom` is null it proves nothing: it is then the last round
   * of lists without the Page, so that a proof asked for before that round is known as overtaken.
   */
  chainUntil: string | null;
  /** Since when every sign-in's complete list has lacked the Page; null: it is not missing. */
  missingSince: string | null;
}

/** What one working sign-in said when its list of Pages was asked for. */
export type ListAnswer = 'has' | 'lacks' | 'broken';

export type ChainEvent =
  /** An answer to a request with the Page's own token, or the naming of the Page from a list. */
  | { kind: 'proved'; at: string }
  /** One round of lists: one answer per working sign-in of the tenant on that platform. */
  | { kind: 'lists'; at: string; answers: readonly ListAnswer[] };

export type NextChain = ChainState & {
  /** Every sign-in lacked the Page twice, 60 minutes or more apart: the caller gives it up. */
  lost: boolean;
};

/** A lead this far ahead of `now`, and no further, is a difference of clocks. */
const CLOCK_SLACK_MS = 10 * MINUTE_MS;
/** A break between two proofs of more than this is a gap. */
const GAP_MS = 48 * 60 * MINUTE_MS;
/** How long after the first round without the Page a second one gives it up. */
const LOST_AFTER_MS = 60 * MINUTE_MS;
/** How long, from the lead's own time, an own form waits for its ad to become known. */
const AD_WAIT_MS = 7 * DAY_MS;

const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/;

/** The instant in milliseconds; the error names the member and never repeats its value. */
function instant(value: string, member: string): number {
  const ms = INSTANT.test(value) ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(ms)) throw new TypeError(`${member} is no instant in UTC`);
  return ms;
}

/**
 * Whether a lead of the time `at` is taken, dropped or held back. `proofs` has one entry, or two when
 * a connected and a managed account of the tenant are on one Page; an empty list is a `TypeError`,
 * since no lead is judged without a proof.
 */
export function judgePageLead(input: {
  proofs: readonly PageProof[];
  at: string;
  now: string;
  form: PageLeadForm;
  ad: PageLeadAd;
}): PageLeadVerdict {
  const { form, ad } = input;
  const at = instant(input.at, 'at');
  const now = instant(input.now, 'now');
  const proofs = input.proofs.map((proof) => ({
    from: instant(proof.from, 'from'),
    signedFrom: proof.signedFrom === null ? null : instant(proof.signedFrom, 'signedFrom'),
    until: instant(proof.until, 'until'),
  }));
  if (proofs.length === 0) throw new TypeError('proofs is empty');

  if (at - now > CLOCK_SLACK_MS) return { verdict: 'drop', why: 'clock' };
  if (proofs.every((proof) => at < proof.from)) return { verdict: 'drop', why: 'before_hold' };

  // Only sign-in proofs sign a time: the word of staff signs none, whatever its `until` says.
  const signed = proofs.flatMap(({ signedFrom, until }) =>
    signedFrom === null ? [] : [{ signedFrom, until }],
  );
  if (signed.some((chain) => at >= chain.signedFrom && at <= chain.until)) {
    return form.reading ? { verdict: 'take' } : { verdict: 'drop', why: 'form_not_read' };
  }
  if (signed.length > 0 && signed.every((chain) => at > chain.until)) {
    return { verdict: 'hold', why: 'newer_than_proof' };
  }

  // Nobody proves this time: only an answer to the tenant's own advertisement is taken.
  if (form.ours && ad === 'ours') return { verdict: 'take' };
  if (form.ours && ad === 'unknown' && now - at <= AD_WAIT_MS) {
    return { verdict: 'hold', why: 'ad_unknown' };
  }
  return { verdict: 'drop', why: 'not_ours' };
}

/**
 * The chain of sign-in proofs after one more event. Any `has` of a round is a proof; a round in which
 * every sign-in lacks the Page ends the chain; any other round says nothing. An event older than the
 * state is ignored, and at one instant a round without the Page beats a proof, which then only makes
 * the 60 minutes begin again.
 */
export function nextChain(state: ChainState, event: ChainEvent): NextChain {
  const { chainFrom, chainUntil, missingSince } = state;
  const same: NextChain = { chainFrom, chainUntil, missingSince, lost: false };
  const at = instant(event.at, 'at');
  const until = chainUntil === null ? null : instant(chainUntil, 'chainUntil');
  const missing = missingSince === null ? null : instant(missingSince, 'missingSince');
  if ((until !== null && at < until) || (missing !== null && at < missing)) return same;

  if (event.kind === 'proved' || event.answers.includes('has')) {
    if (missing !== null && at <= Math.max(missing, until ?? missing)) {
      return { ...same, chainFrom: null, missingSince: chainUntil ?? missingSince };
    }
    const goesOn = chainFrom !== null && missing === null && until !== null && at - until <= GAP_MS;
    return {
      chainFrom: goesOn ? chainFrom : event.at,
      chainUntil: event.at,
      missingSince: null,
      lost: false,
    };
  }

  const allLack = event.answers.length > 0 && event.answers.every((answer) => answer === 'lacks');
  if (!allLack) return same;
  return {
    chainFrom: null,
    chainUntil: event.at,
    missingSince: missingSince ?? event.at,
    lost: missing !== null && at - missing >= LOST_AFTER_MS,
  };
}
