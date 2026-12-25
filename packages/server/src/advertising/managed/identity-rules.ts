// The Page of a request (Q41.1230 to Q41.1233; TADM contract section 6, points 27 and 34): which
// identity a managed account may have, the text of its route, and what follows from an answer about
// our access. Pure: asking the platform, the route, the tasks and the stop are the caller's, and
// whether the Page is still theirs is judged in `page-proof-rules.ts` alone.
import { DAY_MS, HOUR_MS, millis } from './look-times.ts';
import type { RequestRow } from './request.ts';
import { type ManagedPlatform, PLATFORM_RULES } from './rules.ts';

/** `unreadable`: also a list that breaks off, and an answer that never came. */
export type Access = 'none' | 'pending' | 'granted' | 'unreadable';

/**
 * The text by which the route `page` is claimed, given back and looked for, so that two spellings
 * of one identity are one route. `namedAs` is the binding's, where it has one.
 */
export function routeText(
  platform: ManagedPlatform,
  identityId: string,
  namedAs?: (text: string) => readonly string[],
): string {
  if (namedAs) {
    const [text, ...more] = namedAs(identityId);
    if (!text || more.length > 0) throw new RangeError('an identity has one name');
    return text;
  }
  // `<type>:<id>`, or `<type>:<id>:<Business Center>`.
  return (platform === 'tiktok' && identityId.split(':')[1]) || identityId;
}

/** What `identity_id` holds. */
const LONGEST = 100;
/** The one spelling of a Page of Meta and of an organisation of LinkedIn. */
const NUMBER = /^[1-9]\d*$/;
/** An id inside an identity of TikTok; the wire has the same form (`ads-wire-tiktok`). */
const TIKTOK_ID = /^[^\s:]+$/;

/**
 * Whether a managed account may have this identity. At TikTok only an account that is linked to our
 * own Business Center; null: we have none, so nothing can be linked to it.
 */
export function identityAllowed(
  platform: ManagedPlatform,
  text: string,
  ourCenterId: string | null,
): boolean {
  if (PLATFORM_RULES[platform].identity === 'none' || text.length > LONGEST) return false;
  if (platform !== 'tiktok') return NUMBER.test(text);
  if (ourCenterId === null || !NUMBER.test(ourCenterId)) return false;
  const id = text.split(':')[1] ?? '';
  return TIKTOK_ID.test(id) && text === `BC_AUTH_TT:${id}:${ourCenterId}`;
}

const WITHDRAWN_MS = HOUR_MS;
const LOST_MS = 30 * DAY_MS;

/**
 * Whether we ever had access to the Page that stands in the row, also when it was withdrawn since:
 * the fact `wasGranted`. It reads what `noteAccess` writes: a Page that was looked at is `none` only
 * when it was withdrawn. One that never was ours is `asked` from its first answer on, whoever asked
 * for it; that this round did stands in `identity_asked_at` alone.
 */
export const wasGranted = (row: Pick<RequestRow, 'identityState' | 'identityLookedAt'>): boolean =>
  row.identityState === 'granted' ||
  (row.identityState === 'none' && row.identityLookedAt !== null);

export type AccessStep =
  /** `requestIdentity`, then the customer's task `page_access`. */
  | 'ask_once'
  /** The task `page_access` stands; only the customer or staff who press for it make us ask again. */
  | 'wait'
  /** Somebody else may have asked or given: staff say whose it is, and it is not used until then. */
  | 'page_check'
  /** We may use it, but nothing proves now whose it is: nothing starts before a new proof. */
  | 'prove'
  | 'use'
  /** Stop, `lost_access`, the task `page_access`. The same answer again until it changes. */
  | 'withdrawn'
  /** The Page is given up. */
  | 'lost'
  /** The answer changes nothing. After a first `none` the next read is due in 60 minutes. */
  | 'nothing';

/**
 * What follows from one answer about our access. `use` needs a proof or the word of staff: that an
 * owner agreed to our request says that the Page is open to us, never whose it is. The facts are
 * taken from the row by `takeAccess` (`identity-store.ts`), partly before the answer is written and
 * partly after it; no other caller puts them together.
 */
export function accessStep(facts: {
  access: Access;
  /** `identity_asked_at`: this round asked for this Page. */
  askedAt: string | null;
  /** `wasGranted` of the row. */
  wasGranted: boolean;
  /** `identity_none_at`. */
  noneAt: string | null;
  now: string;
  /** `proofOf` has a proof, one later than `identity_changed_at` as this answer leaves it. */
  provedNow: boolean;
  /** Staff answered `allow` for this very Page and nothing changed since. */
  staffAllowed: boolean;
}): AccessStep {
  const { access, noneAt, provedNow } = facts;
  const unexplained = facts.askedAt === null && !provedNow && !facts.staffAllowed;
  if (access === 'granted') {
    if (provedNow || (facts.staffAllowed && !facts.wasGranted)) return 'use';
    return unexplained && !facts.wasGranted ? 'page_check' : 'prove';
  }
  if (access === 'pending') return unexplained ? 'page_check' : 'wait';
  if (access !== 'none') return 'nothing';
  if (!facts.wasGranted) return facts.askedAt === null ? 'ask_once' : 'wait';
  if (noneAt === null) return 'nothing';
  const since = millis(facts.now) - millis(noneAt);
  if (since >= LOST_MS) return 'lost';
  return since >= WITHDRAWN_MS ? 'withdrawn' : 'nothing';
}

const SOON_MS = 5 * 60_000;

/**
 * From when a customer may ask for a fresh look again: 5 minutes after the last one it asked for,
 * 60 when its need had been open for more than a day by then. Null: at once.
 */
export function lookAgainAt(facts: {
  lookAskedAt: string | null;
  openSince: string;
}): string | null {
  if (facts.lookAskedAt === null) return null;
  const asked = millis(facts.lookAskedAt);
  const wait = asked - millis(facts.openSince) > DAY_MS ? HOUR_MS : SOON_MS;
  return new Date(asked + wait).toISOString();
}
