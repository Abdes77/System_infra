// Which notices of a Page (messages, comments, leads) our app gets, and the only two writes that
// change them. No page of Meta says whether a second subscription of an app replaces the first, so a
// write has to be taken as replacing the whole list: it holds every field that was read, or another
// part of our product that uses the same app would lose its notices without a word.
// The same rule stands in `packages/posts` (its report
// `autobuild/archive/TPO9/reports/TPO9S11.review.md`); a change here is a change there. A Page with
// leads is always one of Facebook and has no parent, so the "parent" of that rule has no part here.
//
// Whose id an entry has, Meta's pages say in two ways: "Application nodes" in the reference of the
// edge, and the app's id in the guide of Messenger; the Page's id, without fields, in the guides for
// Pages and leads.
import { idOf, isObject, part } from './answers.ts';
import { member, needSuccess, readAnswer } from './errors.ts';
import { digits, getRequest, postRequest } from './request.ts';
import { readInstant } from './time.ts';
import type { WireAnswer, WireContext, WireOperation, WireRequest, WireResponse } from './wire.ts';

type Unclear = 'own_entry_says_none' | 'further_page' | 'entry_without_id' | 'page_entry_says_none';
type Said = { known: true; fields: readonly string[] } | { known: false; why: Unclear };

/** Which notices of a Page our app gets, as one answer of Meta says it. */
export type MetaPageFields = {
  identityId: string;
  appId: string;
  /** `ctx.now` of the reading. */
  at: string;
} & Said;

/** The input `subscribeLeads` needs beside its type: without `seen` it throws. */
export interface MetaSubscribeInput {
  identityId: string;
  seen: MetaPageFields;
}

const LEADS = 'leadgen';
/** The caller reads and writes at once; what is older may lack a field added since. */
const MAX_AGE = 60_000;
/** A Page with more apps than one answer holds would stay unclear. */
const LIMIT = 100;

const pathOf = (identityId: string) => `/${digits(identityId)}/subscribed_apps`;
const isField = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value);

const unclear = (why: Unclear): Said => ({ known: false, why });

/** The fields of an entry; null when it does not name them, also when one of them is no word. */
function namedBy(entry: unknown): string[] | null {
  const fields = part(entry, 'subscribed_fields');
  return Array.isArray(fields) && fields.every(isField) ? fields : null;
}

/** The fields of several entries together, each once; null when one of them does not name its own. */
function namedByAll(entries: readonly unknown[]): string[] | null {
  const named = entries.map(namedBy);
  return named.includes(null) ? null : [...new Set(named.flatMap((fields) => fields ?? []))];
}

/** Judged from the top: the first case that fits counts. */
function judge(json: unknown, appId: string, identityId: string): Said {
  const entries = member(json, 'data');
  if (!Array.isArray(entries)) throw new Error('data is no list');
  const having = (id: string) => entries.filter((entry) => idOf(part(entry, 'id')) === id);

  const ours = having(appId);
  if (ours.length > 0) {
    const fields = namedByAll(ours);
    return fields === null ? unclear('own_entry_says_none') : { known: true, fields };
  }
  const paging = part(json, 'paging');
  if (paging !== undefined && !isObject(paging)) throw new Error('paging cannot be read');
  // Ours may stand on the next page, or be the one without an id. Cursors alone are no next page.
  if (part(paging, 'next') !== undefined) return unclear('further_page');
  if (entries.some((entry) => idOf(part(entry, 'id')) === null)) return unclear('entry_without_id');

  const ofPage = having(identityId);
  // Another app that does not name its fields does not matter: they are not ours to keep.
  if (ofPage.length === 0) return { known: true, fields: [] };
  const fields = namedByAll(ofPage);
  const areAllNamed = fields !== null && ofPage.every((entry) => namedBy(entry)?.length !== 0);
  return areAllNamed ? { known: true, fields } : unclear('page_entry_says_none');
}

const readPageFields: WireOperation<{ identityId: string; appId: string }, MetaPageFields> = {
  effect: 'read',
  build: (_ctx, { identityId, appId }) => {
    // It stands in no request, but without it no entry could be told for ours.
    digits(appId);
    // No `fields`: no page shows one here, and `subscribed_fields` is "added to each node".
    return getRequest(pathOf(identityId), { limit: LIMIT });
  },
  parse: (ctx, { identityId, appId }, response) =>
    readAnswer(response, (json) => ({
      identityId,
      appId,
      at: ctx.now,
      ...judge(json, digits(appId), digits(identityId)),
    })),
};

/** Every field that was read. Throws unless the reading is clear, of this Page and fresh. */
function fieldsSeen(ctx: WireContext, input: { identityId: string }): readonly string[] {
  const { seen } = input as Partial<MetaSubscribeInput>;
  if (
    !isObject(seen) ||
    seen.known !== true ||
    seen.identityId !== input.identityId ||
    // Null is no id either, and `idOf` answers it with itself.
    seen.appId === null ||
    idOf(seen.appId) !== seen.appId ||
    !Array.isArray(seen.fields) ||
    !seen.fields.every(isField) ||
    !isFresh(seen.at, ctx.now)
  ) {
    throw new TypeError(
      'a subscription needs a reading of this Page that is clear and at most 60 seconds old',
    );
  }
  return seen.fields;
}

function isFresh(at: string, now: string): boolean {
  try {
    const age = readInstant(now) - readInstant(at);
    return age >= 0 && age <= MAX_AGE;
  } catch {
    return false;
  }
}

/** One field is text on every page of Meta, several are text with commas on the one that has them. */
const subscription = (identityId: string, fields: Iterable<string>): WireRequest =>
  postRequest(pathOf(identityId), {}, { subscribed_fields: [...new Set(fields)].join(',') });

/** What was read, in its order, and leads: never fewer. */
export function withLeads(ctx: WireContext, input: { identityId: string }): WireRequest {
  return subscription(input.identityId, [...fieldsSeen(ctx, input), LEADS]);
}

export const readDone = (response: WireResponse): WireAnswer<{ ok: true }> =>
  readAnswer(response, (json) => {
    needSuccess(json);
    return { ok: true };
  });

const removeLeadField: WireOperation<MetaSubscribeInput, { ok: true }> = {
  effect: 'change',
  build: (ctx, input) => {
    const others = fieldsSeen(ctx, input).filter((field) => field !== LEADS);
    // Meta requires a field, and its other way takes the whole app off the Page, with what another
    // part of ours may have added a second ago.
    if (others.length === 0) throw new TypeError('leads are the last field, so they stay');
    return subscription(input.identityId, others);
  },
  parse: (_ctx, _input, response) => readDone(response),
};

export const metaLeadSubscription = { readPageFields, removeLeadField };

/** What to do with a reading. Pure; the caller asks it before it builds anything. */
export function leadFieldStep(
  seen: MetaPageFields,
  wish: 'on' | 'off',
): 'send' | 'nothing' | 'only_ours_left' | 'unclear' {
  if (!seen.known) return 'unclear';
  const isOn = seen.fields.includes(LEADS);
  if (isOn === (wish === 'on')) return 'nothing';
  return wish === 'off' && seen.fields.every((field) => field === LEADS)
    ? 'only_ours_left'
    : 'send';
}
