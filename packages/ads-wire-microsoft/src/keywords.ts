// Keywords of an ad group and negative words of a campaign. Microsoft answers for each item by
// itself, so each has its own entry: an id or "done" only where Microsoft said so.
import { faultOf, hasOwnCode, holdsNothing, partialErrors, unreadable } from './errors.ts';
import type { WireNote } from './note.ts';
import { campaignRequest, idFrom, idText, isObject, readJson, refuse } from './request.ts';
import type { WireError, WireKeyword, WireOperations, WireResponse } from './wire.ts';

/** The contract's limit; Microsoft takes more. */
const MOST = 100;

const MATCH_TYPES = new Map<WireKeyword['match'], string>([
  ['exact', 'Exact'],
  ['phrase', 'Phrase'],
  ['broad', 'Broad'],
]);

function checkCount(list: readonly unknown[], field: string): void {
  if (list.length === 0) refuse('missing_field', field, 'There is nothing to add.');
  if (list.length > MOST) refuse('too_many', field, `At most ${MOST} are added in one request.`);
}

/** The text of an entry; empty for a hole and for what is no word. `parse` keeps such an entry. */
const textOf = (word: unknown): string => (typeof word === 'string' ? word : '');

/** `for of` sees a hole too, which `map` passes over: it would go out as `null`. */
function checkTexts(texts: Iterable<unknown>, field: string): void {
  for (const text of texts) {
    if (typeof text !== 'string') refuse('missing_field', field, 'An entry has no text.');
  }
}

/** An unknown match is refused: a guess could be the broad one, which costs the most. */
const matchType = (match: WireKeyword['match']): string =>
  MATCH_TYPES.get(match) ?? refuse('not_supported', 'keywords', 'This match type is not known.');

type Item = { id: string | null; error: WireError | null };

/**
 * Each item: an id only where there is one and no error. An error beside an id leaves the outcome
 * open, and so does an item with neither. One id for two items says that one of them is not there.
 */
function itemResults(
  raws: readonly unknown[],
  errors: readonly (WireError | null)[],
  member: string,
): Item[] {
  const ids = raws.map(idFrom);
  return raws.map((raw, i) => {
    const error = errors[i] ?? null;
    if (error !== null) {
      return { id: null, error: raw === null ? error : { ...error, outcome: 'unknown' } };
    }
    const id = ids[i] ?? null;
    const isAlone = ids.indexOf(id) === ids.lastIndexOf(id);
    return id !== null && isAlone ? { id, error: null } : { id: null, error: unreadable(member) };
  });
}

/**
 * The members of a 2xx answer, or the error of the whole request. `ids`: the member that says what
 * was made; when something stands there beside the error, the outcome is open.
 */
function answerBody(
  response: WireResponse,
  ids: string,
  errors: 'PartialErrors' | 'NestedPartialErrors',
): { body: Record<string, unknown> } | { error: WireError } {
  const fault = faultOf(response, errors);
  const body = readJson(response);
  if (fault !== null) {
    const nothingMade = !isObject(body) || holdsNothing(body[ids]);
    return { error: nothingMade ? fault : { ...fault, outcome: 'unknown' } };
  }
  return isObject(body) ? { body } : { error: unreadable(null) };
}

/** A list of ids has one place for each item that was sent; any other length says nothing. */
const idList = (value: unknown, count: number): unknown[] | null =>
  Array.isArray(value) && value.length === count ? value : null;

/**
 * The entries of a list of errors; null when it cannot be read. A list that is missing holds none, as
 * for the creates: here the ids say what was made, so `changeResult` is not asked.
 */
function errorEntries(value: unknown): unknown[] | null {
  const list = value ?? [];
  return Array.isArray(list) && list.every((e) => e === null || isObject(e)) ? list : null;
}

/**
 * The error of each negative word. Each entry of `NestedPartialErrors` stands for our one campaign:
 * its own code holds for every word without an error of its own, and `BatchErrors` names words by
 * `Index`. That something is there already is no error of a campaign: of several words nobody knows
 * which one it means. null: a list of words that cannot be read.
 */
function wordErrors(
  entries: readonly unknown[],
  count: number,
  response: WireResponse,
): (WireError | null)[] | null {
  const own: (WireError | null)[] = Array.from({ length: count }, () => null);
  let campaign: WireError | null = null;
  for (const entry of entries) {
    if (!isObject(entry)) continue;
    const inner = errorEntries(entry.BatchErrors);
    if (inner === null) return null;
    if (hasOwnCode(entry)) {
      campaign ??= partialErrors([{ ...entry, Index: null }], 1, response)[0] ?? null;
    } else if (inner.every((e) => e === null)) {
      // An entry that names neither the campaign nor a word cannot be read.
      campaign ??= unreadable('NestedPartialErrors');
    }
    partialErrors(inner, count, response, 'NestedPartialErrors').forEach((error, i) => {
      own[i] ??= error;
    });
  }
  if (campaign?.class === 'conflict' && count > 1) campaign = { ...campaign, outcome: 'unknown' };
  return own.map((error) => error ?? campaign);
}

export const createKeywords: NonNullable<WireOperations['createKeywords']> = {
  effect: 'change',
  build(ctx, input) {
    checkCount(input.keywords, 'keywords');
    checkTexts(
      Array.from(input.keywords, (keyword: WireKeyword | undefined) => keyword?.text),
      'keywords',
    );
    return campaignRequest(ctx, 'POST', 'Keywords', {
      AdGroupId: idText(input.adGroupId, 'adGroupId'),
      Keywords: input.keywords.map(({ text, match }) => ({
        Text: text,
        MatchType: matchType(match),
        Status: 'Active',
      })),
    });
  },
  parse(_ctx, input, response) {
    const answer = answerBody(response, 'KeywordIds', 'PartialErrors');
    if ('error' in answer) return { ok: false, error: answer.error };
    const count = input.keywords.length;
    const ids = idList(answer.body.KeywordIds, count);
    if (ids === null) return { ok: false, error: unreadable('KeywordIds') };
    const entries = errorEntries(answer.body.PartialErrors);
    if (entries === null) return { ok: false, error: unreadable('PartialErrors') };
    const items = itemResults(ids, partialErrors(entries, count, response), 'KeywordIds');
    return {
      ok: true,
      value: items.map((item, i) => ({ text: textOf(input.keywords[i]?.text), ...item })),
    };
  },
};

export const addNegativeKeywords: NonNullable<WireOperations['addNegativeKeywords']> = {
  effect: 'change',
  build(ctx, input) {
    checkCount(input.texts, 'texts');
    checkTexts(input.texts, 'texts');
    return campaignRequest(ctx, 'POST', 'EntityNegativeKeywords', {
      EntityNegativeKeywords: [
        {
          EntityId: idText(input.campaignId, 'campaignId'),
          EntityType: 'Campaign',
          NegativeKeywords: input.texts.map((text) => ({
            Type: 'NegativeKeyword',
            Text: text,
            MatchType: 'Phrase',
          })),
        },
      ],
    });
  },
  parse(_ctx, input, response) {
    const answer = answerBody(response, 'NegativeKeywordIds', 'NestedPartialErrors');
    if ('error' in answer) return { ok: false, error: answer.error };
    const count = input.texts.length;
    const collections = answer.body.NegativeKeywordIds;
    // One campaign was sent: a second list of ids belongs to something else.
    const only = Array.isArray(collections) && collections.length === 1 ? collections[0] : null;
    const ids = idList(isObject(only) ? only.Ids : null, count);
    if (ids === null) return { ok: false, error: unreadable('NegativeKeywordIds') };
    const entries = errorEntries(answer.body.NestedPartialErrors);
    const errors = entries === null ? null : wordErrors(entries, count, response);
    if (errors === null) return { ok: false, error: unreadable('NestedPartialErrors') };
    const items = itemResults(ids, errors, 'NegativeKeywordIds');
    return {
      ok: true,
      value: items.map(({ error }, i) => ({ text: textOf(input.texts[i]), error })),
    };
  },
};

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';
const PER_ITEM =
  'One entry per input, in order. An error without a usable Index names no item: it stands at every one ' +
  'that has no error of its own, with the outcome unknown when several were sent. One id for two of them ' +
  'is unreadable at both. An error of class unknown or with the outcome unknown leaves open whether it ' +
  'was made: ';
const LENGTH =
  'The length of a text is not checked (Microsoft takes 100 characters and refuses the item). ';

export const KEYWORD_NOTES: Record<string, WireNote> = {
  createKeywords: {
    page: `${PAGES}/addkeywords?view=bingads-13`,
    read: '2026-12-22',
    confirmed: true,
    note:
      'Adds keywords to one ad group, each active. Not sent here: campaignId (the ad group decides, ' +
      'and nobody checks that it belongs to this campaign). No bid is sent: the bid of the ad group ' +
      `holds. Refused: no keyword or more than 100, an entry without a text, a match type that is not known. ${LENGTH}` +
      `An id stands only beside no error. ${PER_ITEM}read the keywords of the ad group before it is ` +
      'added again. A keyword that is there already is conflict (1517, 1542).',
  },
  addNegativeKeywords: {
    page: `${PAGES}/addnegativekeywordstoentities?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Excludes words for the whole campaign, always as phrase match, added to those that are there. ' +
      `Refused: no word or more than 100, an entry that is no text. ${LENGTH}` +
      'An error of the campaign is the error of every word that has none of its own. A word that is ' +
      'excluded already is reported as conflict (4335), with the outcome not_applied only when its error ' +
      'names the word or when one word was sent: it is then excluded, and the caller may take it as done. ' +
      'With the outcome unknown it is not done: the code stands at the campaign, names none of the words, ' +
      `or an id stands beside it. ${PER_ITEM}adding it again does no harm. ` +
      'Open, not confirmed: what the list of ids holds when the campaign itself is refused. When that ' +
      'list of ids is empty, the answer is unreadable with the outcome unknown, and the code is lost.',
  },
};
