// The words of consent and of the beacon that the browser script and the server must know alike
// (track TWS3; autobuild/SPEC.md "Contracts of this track", Q45.303, Q45.305). Pure: no import, no
// DOM and no clock, so today comes in as a parameter. The server takes it from `@erp/site`, browser
// code from `client/words.ts`: server code may load no file of a browser place (check `egress-only`)
// and browser code no file outside one, but for the line of `client-packages.json` (`site-script`).

/** The answer to the question, readable by our script. */
export const ANSWER_COOKIE = '__Host-vs_c';
/** Who the visitor is; only the server reads it. */
export const VISITOR_COOKIE = '__Host-vs_v';
/** The section named with every answer: the place the door wants, which no document has. */
export const ANSWER_SECTION = 'consent';
/** Raised when the text of the question changes its meaning. */
export const WORDING = 1;

export interface Answer {
  wording: number;
  /** YYYYMMDD in UTC. */
  day: string;
  what: 'none' | 'stats' | 'all';
  /**
   * `yes`: given on this site. `over`: the same, by hand, while the browser signalled a refusal.
   * `no`: refused. `unasked`: nobody was asked, because the law there does not want it.
   */
  basis: 'yes' | 'over' | 'no' | 'unasked';
}

export type Standing = 'track' | 'quiet' | 'stale' | 'none';
export type EventKind = 'view' | 'seen' | 'depth' | 'click' | 'form' | 'sent';
export type Channel = 'ads' | 'campaign' | 'search' | 'link' | 'direct';

export interface SiteEvent {
  kind: EventKind;
  /** What stands behind the colon; empty for `view`. */
  ref: string;
}

export const BEACON = Object.freeze({
  /** Events in one message. */
  events: 40,
  /** Messages a minute of one visitor. */
  perMinute: 60,
  /** Messages a minute of an IPv6 /56 and a /48, in one process. */
  networkPerMinute: Object.freeze({ line: 750, block: 1000 }),
  /** Messages a minute of a whole site, in one process. */
  sitePerMinute: 3000,
  /** The highest place of a link in its section. */
  link: 50,
  /** What one visit can add to the sums. */
  clicksPerVisit: 20,
  viewsPerVisit: 200,
  countedPerVisit: 200,
  /** Different refs of a page, version and day; beyond it the ref is `other`. */
  refsPerPageDay: 200,
});

/** The day from which a yes, or "not asked", no longer holds; its cookies last as long. */
export const YES_DAYS = 365;
/** The day from which somebody who refused may be asked again. */
const REFUSAL_DAYS = 183;
/** How far a yes may lie ahead of today: the clocks of a browser and a server differ. */
const DAYS_AHEAD = 1;
const DAY_MS = 86_400_000;

/** The form of the cookie; the wording has no zero in front, so an answer has one spelling. */
const ANSWER = /^([1-9][0-9]{0,3})\.([0-9]{8})\.(?:(none)\.(no)|(stats|all)\.(yes|over|unasked))$/;

/** The number of a day `YYYYMMDD`, one more for each day; `NaN` when the calendar has no such day. */
function dayNumber(text: string): number {
  if (!/^[0-9]{8}$/.test(text)) return Number.NaN;
  const [year, month, day] = [+text.slice(0, 4), +text.slice(4, 6), +text.slice(6)];
  const ms = Date.UTC(year, month - 1, day);
  // `Date.UTC` reads 30 February as a day in March, and the year 99 as 1999.
  const exists =
    year > 99 && month >= 1 && month <= 12 && day >= 1 && ms < Date.UTC(year, month, 1);
  return exists ? ms / DAY_MS : Number.NaN;
}

/** The value of `ANSWER_COOKIE`: `1.20261231.all.yes`. */
export const writeAnswer = ({ wording, day, what, basis }: Answer): string =>
  `${wording}.${day}.${what}.${basis}`;

/**
 * The answer in `document.cookie` or in the header `Cookie`: of the first cookie of that name, null
 * when it is malformed. Only the form is judged; whether the day lies ahead is for `standing`.
 */
export function readAnswer(cookies: string | null): Answer | null {
  for (const piece of (cookies ?? '').split(';')) {
    // Only blanks and tabs, never `trim()`: a browser lets any page set a cookie whose name is ours
    // behind another kind of space, and such a one must not pass for ours.
    const cookie = piece.replace(/^[ \t]+/, '');
    if (!cookie.startsWith(`${ANSWER_COOKIE}=`)) continue;
    const found = ANSWER.exec(cookie.slice(ANSWER_COOKIE.length + 1));
    const day = found?.[2] ?? '';
    if (!found || Number.isNaN(dayNumber(day))) return null;
    return {
      wording: Number(found[1]),
      day,
      what: (found[3] ?? found[5]) as Answer['what'],
      basis: (found[4] ?? found[6]) as Answer['basis'],
    };
  }
  return null;
}

/**
 * What an answer allows on the day `today` (`YYYYMMDD`, UTC); `signal`: the browser says that its
 * owner does not want to be tracked.
 *
 * - `track`: a yes, or "not asked", of this wording, less than 365 days old and at most one ahead.
 *   With `signal` only `over`, the yes given in spite of it.
 * - `none`: no answer, or a yes that does not hold. Where the law asks, the question is shown.
 * - `quiet`: a refusal of this wording, less than 183 days old and not ahead of today; and with
 *   `signal` everything that is not `track`. Nothing is asked, sent or stored.
 * - `stale`: any other refusal. It forbids as much, and only allows to ask again.
 */
export function standing(a: Answer | null, today: string, signal: boolean): Standing {
  // Without a readable day the age is `NaN`, and every comparison below is false: nothing holds.
  const age = a === null ? Number.NaN : dayNumber(today) - dayNumber(a.day);
  const current = a?.wording === WORDING;
  if (a !== null && (a.what === 'none' || a.basis === 'no')) {
    return signal || (current && age >= 0 && age < REFUSAL_DAYS) ? 'quiet' : 'stale';
  }
  const holds = current && age >= -DAYS_AHEAD && age < YES_DAYS;
  if (holds && (!signal || a?.basis === 'over')) return 'track';
  return signal ? 'quiet' : 'none';
}

/** The id of a section: `ID_PATTERN` of limits.ts, copied because this file has no import. */
export const SECTION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** The longest text of an event. */
const EVENT_MAX = 80;

function isClick(ref: string): boolean {
  const [section = '', place = '', to = '', ...more] = ref.split('.');
  return (
    more.length === 0 &&
    (section === '-' || SECTION_PATTERN.test(section)) &&
    /^[1-9][0-9]?$/.test(place) &&
    Number(place) <= BEACON.link &&
    /^(?:page|mail|phone|web)$/.test(to)
  );
}

/**
 * One event of a message, or null: `view`, `seen:<section>`, `depth:25|50|75|100`,
 * `click:<section or ->.<place of the link, 1 to 50>.<page|mail|phone|web>`, `form:<section>` or
 * `sent:<section>`. Whether the document has the section is not looked at.
 */
export function eventOf(text: string): SiteEvent | null {
  if (text.length > EVENT_MAX) return null;
  if (text === 'view') return { kind: 'view', ref: '' };
  const colon = text.indexOf(':');
  const kind = text.slice(0, Math.max(colon, 0));
  const ref = text.slice(colon + 1);
  switch (kind) {
    case 'seen':
    case 'form':
    case 'sent':
      return SECTION_PATTERN.test(ref) ? { kind, ref } : null;
    case 'depth':
      return /^(?:25|50|75|100)$/.test(ref) ? { kind, ref } : null;
    case 'click':
      return isClick(ref) ? { kind, ref } : null;
    default:
      return null;
  }
}
