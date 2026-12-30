// The opening hours a page states in JSON-LD (schema.org): `openingHoursSpecification` and the
// text form `openingHours`. The data is a stranger's: only own properties are read, the walk ends
// at depth 8 and 2,000 nodes, and a node that cannot be read whole gives nothing.
import { sameSite } from '../frontier.ts';
import { isBusinessType, OTHERS, typesOf } from './details-jsonld.ts';
import {
  closingMinute,
  type Reading,
  type Span,
  sameSpans,
  tidySpans,
  toHours,
  type Week,
} from './hours-week.ts';

export const MAX_DEPTH = 8;
export const MAX_NODES = 2_000;
const MAX_HOURS_CHARS = 300;
/** A week of three spans a day, and room for special days. */
const MAX_SPECS = 100;

/**
 * Keys whose nodes are another business, another place of it or a passing thing: those of the
 * details' reader (the maker of the site, a sponsor, an author), and some of the hours' own. Not
 * `location` and `itemListElement`: they hold the places of the business, and places whose hours
 * differ give nothing anyway.
 */
const NOT_OURS = new Set([
  ...[...OTHERS]
    .filter((key) => key !== 'location' && key !== 'itemListElement')
    .map((key) => key.toLowerCase()),
  'department',
  'event',
  'events',
  'review',
  'reviews',
  'offer',
  'offers',
  'makesoffer',
  'hasoffercatalog',
  'suborganization',
  'parentorganization',
  'branchof',
  'containsplace',
  'containedinplace',
  'containedin',
  'contactpoint',
  'specialopeninghoursspecification',
]);
/**
 * Of these keys an `@id` alone tells that the node it names elsewhere is not the business. Not of
 * the others: a review, an offer or a branch names the business itself by its `@id`.
 */
const NOT_OURS_BY_ID = new Set([
  'department',
  'suborganization',
  'containsplace',
  'containedinplace',
  'containedin',
  'memberof',
  'sponsor',
]);
/** Said by a person or an article, these can name the business itself: a staff member is in it. */
const PERHAPS_OURS = new Set(['memberof', 'sponsor']);
const NOT_OUR_TYPES = /(?:event|review|offer|contactpoint)$/i;

const DAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DAY_CODES = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (node: Node, key: string): unknown =>
  Object.hasOwn(node, key) ? node[key] : undefined;
const list = (value: unknown): readonly unknown[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];

const isOnSite = (value: unknown, pageUrl: string): boolean =>
  typeof value === 'string' && value.length <= 2_000 && sameSite(value, pageUrl);

/** The business's own nodes that state hours, in document order. */
function nodesWithHours(structured: readonly unknown[], pageUrl: string): Node[] {
  const found: Node[] = [];
  const notOurs = new Set<string>();
  const perhapsNotOurs = new Set<string>();
  let visited = 0;
  const walk = (value: unknown, depth: number, ours: boolean): void => {
    if (visited >= MAX_NODES || depth > MAX_DEPTH) return;
    if (typeof value !== 'object' || value === null) return;
    visited += 1;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (visited >= MAX_NODES) return;
        walk(item, depth + 1, ours);
      }
      return;
    }
    const node = value as Node;
    const types = list(own(node, '@type'));
    const mine =
      ours && !types.some((type) => typeof type === 'string' && NOT_OUR_TYPES.test(type));
    if (
      mine &&
      (own(node, 'openingHoursSpecification') ?? own(node, 'openingHours')) !== undefined
    ) {
      found.push(node);
    }
    for (const key of Object.keys(node)) {
      if (visited >= MAX_NODES) return;
      if (key === 'openingHoursSpecification') continue;
      const name = key.toLowerCase();
      if (mine && NOT_OURS_BY_ID.has(name)) {
        const isSure = !PERHAPS_OURS.has(name) || isBusinessType(typesOf(node));
        for (const item of list(node[key]).slice(0, MAX_NODES)) {
          const id = isNode(item) ? own(item, '@id') : item;
          if (typeof id === 'string') (isSure ? notOurs : perhapsNotOurs).add(id);
        }
      }
      walk(node[key], depth + 1, mine && !NOT_OURS.has(name));
    }
  };
  for (const block of structured) walk(block, 0, true);
  return found.filter((node) => {
    const id = own(node, '@id');
    if (typeof id !== 'string') return true;
    return !notOurs.has(id) && (!perhapsNotOurs.has(id) || isOnSite(own(node, 'url'), pageUrl));
  });
}

/** "Monday", "https://schema.org/Monday"; -1 for public holidays, null for anything else. */
function dayOf(value: unknown): number | null {
  const raw = isNode(value) ? own(value, '@id') : value;
  if (typeof raw !== 'string' || raw.length > 60) return null;
  const name = raw.toLowerCase().replace(/^(?:https?:\/\/(?:www\.)?schema\.org\/|schema:)/, '');
  if (name === 'publicholidays' || name === 'ph') return -1;
  const day = DAY_NAMES.indexOf(name);
  if (day >= 0) return day;
  const code = DAY_CODES.indexOf(name);
  return code >= 0 ? code : null;
}

function minutesOf(value: unknown): number | null {
  if (typeof value !== 'string' || value.length > 20) return null;
  const found = /^(\d{1,2}):(\d{2})(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(value.trim());
  if (found === null) return null;
  const hour = Number(found[1]);
  const minute = Number(found[2]);
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return null;
  return hour * 60 + minute;
}

/** Spans as written for each day, before they are tidied. */
type Draft = Map<number, Span[]>;

function put(draft: Draft, day: number, span: Span | null): boolean {
  const before = draft.get(day);
  // Closed and open on the same day.
  if (before !== undefined && (before.length === 0) !== (span === null)) return false;
  const spans = before ?? [];
  if (span !== null && !spans.some((s) => s.open === span.open && s.close === span.close)) {
    if (spans.length > 3) return false;
    spans.push(span);
  }
  draft.set(day, spans);
  return true;
}

/** `null` for a span that is closed (Google writes `00:00` to `00:00`), false when unreadable. */
function spanOf(open: number | null, close: number | null): Span | null | false {
  if (open === null || close === null || open >= 24 * 60) return false;
  if (open === 0 && close === 0) return null;
  const end = closingMinute(open, close, true);
  return end === null || end <= open ? false : { open, close: end };
}

function fromSpecs(specs: readonly unknown[], draft: Draft): boolean {
  if (specs.length > MAX_SPECS) return false;
  for (const spec of specs) {
    if (!isNode(spec)) return false;
    // A special day.
    if (['validFrom', 'validThrough', 'date'].some((key) => own(spec, key) !== undefined)) continue;
    const dayValues = list(own(spec, 'dayOfWeek'));
    if (dayValues.length === 0 || dayValues.length > 14) return false;
    const opens = own(spec, 'opens');
    const closes = own(spec, 'closes');
    const span =
      opens === undefined && closes === undefined
        ? null
        : spanOf(minutesOf(opens), minutesOf(closes));
    if (span === false) return false;
    for (const value of dayValues) {
      const day = dayOf(value);
      if (day === null) return false;
      if (day >= 0 && !put(draft, day, span)) return false;
    }
  }
  return true;
}

const DAY_PART = /^([a-z]{2,9})(?: {0,2}- {0,2}([a-z]{2,9}))?$/i;
const TIME_PART = /^(\d{1,2}:\d{2}) {0,2}[-\u2013] {0,2}(\d{1,2}:\d{2})$/;

/** "Mo-Fr 08:00-17:00", "Mo,Tu 09:00-12:00, 13:00-17:00", "Sa 10:00-14:00; Su closed". */
function fromText(value: string, draft: Draft): boolean {
  if (value.length > MAX_HOURS_CHARS) return false;
  let days: number[] = [];
  let timed = false;
  for (const piece of value.split(/[,;]/)) {
    const part = piece.replaceAll(/\s+/g, ' ').trim();
    if (part.length === 0) continue;
    // The days are what stands before the first digit or "closed", the times what follows.
    const at = part.search(/\d|closed/i);
    const head = (at < 0 ? part : part.slice(0, at)).trim();
    const tail = at < 0 ? '' : part.slice(at);
    if (head.length > 0) {
      const found = DAY_PART.exec(head);
      if (found === null) return false;
      const first = dayOf(found[1]);
      const last = found[2] === undefined ? first : dayOf(found[2]);
      if (first === null || last === null) return false;
      if (timed) days = [];
      timed = false;
      if (first >= 0 && last >= 0) {
        days.push(first);
        for (let day = first; day !== last; ) {
          day = (day + 1) % 7;
          days.push(day);
        }
      }
    }
    if (tail.length === 0) continue;
    let span: Span | null | false = null;
    if (tail.toLowerCase() !== 'closed') {
      const times = TIME_PART.exec(tail);
      span = times === null ? false : spanOf(minutesOf(times[1]), minutesOf(times[2]));
    }
    // Times without days before them ("08:00-17:00" alone) say nothing about a day.
    if (span === false || (days.length === 0 && !/^ph\b/i.test(head))) return false;
    for (const day of days) if (!put(draft, day, span)) return false;
    timed = true;
  }
  return timed;
}

function tidy(draft: Draft): Week | null {
  const week: Week = new Map();
  for (const [day, spans] of draft) {
    const sorted = tidySpans(spans);
    if (sorted === null) return null;
    week.set(day, sorted);
  }
  return week;
}

const sameWeek = (a: Week, b: Week) =>
  [0, 1, 2, 3, 4, 5, 6].every((day) => sameSpans(a.get(day) ?? [], b.get(day) ?? []));

/** The week of one node: `none` without a named day, `unreadable`, or `conflict` in itself. */
function weekOfNode(node: Node): Week | 'none' | 'unreadable' | 'conflict' {
  const fromSpecification: Draft = new Map();
  if (!fromSpecs(list(own(node, 'openingHoursSpecification')), fromSpecification)) {
    return 'unreadable';
  }
  const strings = list(own(node, 'openingHours')).filter((v) => v !== '');
  const fromStrings: Draft = new Map();
  let readable = strings.length <= MAX_SPECS;
  if (readable && strings.length > 0) {
    readable = strings.every((v) => typeof v === 'string' && fromText(v, fromStrings));
  }
  const first = tidy(fromSpecification);
  const second = readable ? tidy(fromStrings) : null;
  if (first === null) return 'unreadable';
  if (first.size > 0) {
    return second !== null && second.size > 0 && !sameWeek(first, second) ? 'conflict' : first;
  }
  if (second === null) return 'unreadable';
  return second.size > 0 ? second : 'none';
}

const onThisSite = (node: Node, pageUrl: string) =>
  ['url', '@id'].some((key) => isOnSite(own(node, key), pageUrl));

export function hoursFromStructured(structured: readonly unknown[], pageUrl: string): Reading {
  const read: { node: Node; week: Week | null }[] = [];
  for (const node of nodesWithHours(structured, pageUrl)) {
    const week = weekOfNode(node);
    if (week === 'conflict') return { kind: 'conflict' };
    if (week !== 'none') read.push({ node, week: week === 'unreadable' ? null : week });
  }
  const one = (entries: typeof read): Week | null => {
    const first = entries[0]?.week;
    if (first === null || first === undefined) return null;
    return entries.every((e) => e.week !== null && sameWeek(e.week, first)) ? first : null;
  };
  let week = one(read);
  if (week === null) {
    if (read.length === 0 || read.every((e) => e.week === null)) return { kind: 'none' };
    week = one(read.filter((e) => onThisSite(e.node, pageUrl)));
    // Places with different hours and none of them this page's.
    if (week === null) return { kind: 'conflict' };
  }
  return { kind: 'hours', value: toHours(week), sure: 3 };
}
