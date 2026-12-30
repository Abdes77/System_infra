// The ways and the questions of tools/posts/live-linkedin.mjs. It sends nothing itself: the steps of
// `stepsOf` go through the run they are given, which guards every request, and keep what LinkedIn answered in
// `run.got`; `TABLE` judges that afterwards. Not asked here are the questions marked `(by hand)` in
// docs/research/posting-linkedin.md, "For the live check": they need a second person, a public webhook or
// weeks of waiting.
//
// A judgment is `yes` or `no` only where an answer proves it. Whatever could have another reason is
// `unclear (<code of ours>)`, what the run did not come to `unclear (not_tried)`. Behind it may stand
// LinkedIn's status and `serviceErrorCode`, never a word of LinkedIn's.
import { classify, isReadable } from '../../packages/posts-wire-linkedin/src/errors.ts';
import { commentOf } from '../../packages/posts-wire-linkedin/src/ids.ts';
import { linkedin } from '../../packages/posts-wire-linkedin/src/index.ts';
import { readJson } from '../../packages/posts-wire-linkedin/src/json.ts';
import { fromLittle } from '../../packages/posts-wire-linkedin/src/little.ts';
import { at, wholeOf } from '../../packages/posts-wire-linkedin/src/read.ts';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const BETWEEN_LOOKS = 30 * SECOND;
/** LinkedIn's page of the comments names a "short term 1 minute rate limit for common creation". */
const BETWEEN_COMMENTS = 61 * SECOND;
/** "Wait 10 minutes for the duplicate restriction to expire". */
const SAME_WORDS_FOR = 10 * MINUTE;
/** How far the clocks of both sides may differ. */
const SLACK = 2 * MINUTE;
/** The page's largest part of a video. */
const PART_BYTES = 4_194_304;
/** Looks into a list until something shows there. */
const TRIES = 3;
/** Far above every number that LinkedIn gives out. */
const NO_ORGANIZATION = '999999999999999';
/** Ids of posts that no post has: their numbers grow with the time, and these lie far ahead. */
const noPost = (kind, n) => `urn:li:${kind}:${9_000_000_000_000_000_000n + BigInt(n)}`;
const HASHTAGS = { underscore: 'test_tag', accent: 'café', digits: 'test2026' };

const jsonOf = (response) => (response ? readJson(response.body) : undefined);
const elementsOf = (response) => {
  const elements = response?.status === 200 ? at(jsonOf(response), 'elements') : undefined;
  return Array.isArray(elements) ? elements : null;
};

// ---------- judging ----------

const yes = (more = '') => `yes${more}`;
const no = (more = '') => `no${more}`;
const unclear = (code, more = '') => `unclear (${code})${more}`;
const NOT_TRIED = unclear('not_tried');

/** LinkedIn's status and, where its error has one, its `serviceErrorCode`: numbers only. */
function numbers(response) {
  if (!response) return '';
  const service = response.status >= 400 ? wholeOf(at(jsonOf(response), 'serviceErrorCode')) : null;
  return `, status ${response.status}${service === null ? '' : `, serviceErrorCode ${service}`}`;
}
/** A status counts when it is no error or has LinkedIn's error behind it. */
const hasStatus = (response, statuses) =>
  Boolean(response) &&
  statuses.includes(response.status) &&
  (response.status < 400 || isReadable(response));

/** Why an answer proves nothing, in a code of ours. */
const whyOf = (response) =>
  response ? (classify(response, 'read')?.code ?? 'other_answer') : 'lost';
/**
 * By the status alone: `undefined` was not asked, null had no answer. Statuses in neither list, a 401, 403,
 * 429 or 5xx among them, may have another reason than what was asked.
 */
function byStatus(response, { good, bad }) {
  if (response === undefined) return NOT_TRIED;
  if (hasStatus(response, good)) return yes();
  if (hasStatus(response, bad)) return no(numbers(response));
  return unclear(whyOf(response), numbers(response));
}

/** Why a form has nothing to judge, or null. */
function missingForm(form) {
  if (form === undefined) return NOT_TRIED;
  if (form.id === undefined) return unclear(form.why ?? 'not_tried', numbers(form.response));
  return null;
}
function stateAfter201(form) {
  const missing = missingForm(form);
  if (missing !== null) return missing;
  if (form.isLost) return unclear('lost');
  if (form.first === undefined) return NOT_TRIED;
  const { state, response } = form.first;
  if (state === 'published') return yes();
  if (state !== null) return no();
  return hasStatus(response, [404])
    ? no(numbers(response))
    : unclear(whyOf(response), numbers(response));
}

/** The words that stand whole in a template of a hashtag. */
const TEMPLATE = /\{hashtag\|(?:\\?#|＃)\|((?:\\.|[^\\{}|])*)\}/gu;
const taggedIn = (commentary) =>
  [...commentary.matchAll(TEMPLATE)].map(([, word]) => fromLittle(word).normalize('NFC'));
/** `tried`: the post with the hashtag. A refusal counts only beside a plain hashtag that was taken. */
function tagged(tried, word, isPlainTaken) {
  const missing = missingForm(tried);
  if (missing !== null) {
    const isProven = isPlainTaken && ['invalid', 'text'].includes(tried?.why);
    return isProven && tried.response?.status === 400 ? no(numbers(tried.response)) : missing;
  }
  const commentary = at(tried.last?.raw, 'commentary');
  if (typeof commentary !== 'string') return unclear('not_seen');
  return taggedIn(commentary).includes(word) ? yes() : no();
}
const oddHashtag = (kind) => (got) => {
  const alone = got.apart?.[kind];
  // Refused together says nothing about any one of the three.
  if (alone === undefined && got.hashtags?.response?.status === 400) return NOT_TRIED;
  return tagged(alone ?? got.hashtags, HASHTAGS[kind], got.forms?.words?.id !== undefined);
};

function longText({ long }) {
  const missing = missingForm(long);
  if (missing !== null) {
    const isTooLong = long?.why === 'text' && long.response?.status === 400;
    return isTooLong ? no(numbers(long.response)) : missing;
  }
  const commentary = at(long.last?.raw, 'commentary');
  if (typeof commentary !== 'string') return unclear('not_seen');
  const text = fromLittle(commentary);
  if (text === long.text) return yes();
  return long.text.startsWith(text) ? no(' (cut)') : unclear('other_text');
}

function inList(form, judged) {
  const missing = missingForm(form);
  if (missing !== null) return missing;
  if (form.entry === undefined) return NOT_TRIED;
  return form.entry === null ? unclear('not_in_list') : judged(form.entry);
}
const linkBack =
  ({ link }) =>
  (entry) => {
    if (entry.text.includes(link) && entry.link === link) return yes();
    return entry.link === null ? unclear('no_link') : no();
  };

function pictureUpload({ pictureUpload: response }) {
  // What else a refusal names (the file, the rate) says nothing about the way.
  const good = [201];
  return byStatus(response, { good, bad: [200, 202, 204, 400, 401, 403, 404, 405] });
}
function pictureTooEarly({ early }) {
  if (early === undefined) return NOT_TRIED;
  const { kind, why, response } = early;
  // `still_waiting`: taken, and the picture was at work before the post and after it.
  if (kind === 'made' && why === 'still_waiting') return yes();
  if (kind === 'refused' && why === 'media' && response.status === 400) {
    return no(numbers(response));
  }
  return unclear(why, kind === 'refused' ? numbers(response) : '');
}
function etagMarks({ parts }) {
  if (parts === undefined) return NOT_TRIED;
  const etags = parts.filter((r) => r?.status === 200).map((r) => r.headers.etag);
  if (etags.length === 0 || !etags.every((x) => typeof x === 'string' && x !== '')) {
    return unclear('no_etag');
  }
  return etags.some((etag) => etag.includes('"')) ? no() : yes();
}
function lastByte({ videoStart, sizes }) {
  if (videoStart === undefined) return NOT_TRIED;
  const instructions = at(jsonOf(videoStart), 'value', 'uploadInstructions');
  const last = Array.isArray(instructions) ? wholeOf(at(instructions.at(-1), 'lastByte')) : null;
  if (videoStart?.status !== 200 || last === null) return unclear(whyOf(videoStart));
  // A file that ends with a whole part would prove nothing.
  if (sizes.video % PART_BYTES === 0) return unclear('whole_parts');
  return last === sizes.video - 1 ? yes() : no();
}

function sameWords({ again }) {
  if (again === undefined) return NOT_TRIED;
  if (again.why === 'too_late') return unclear('too_late');
  if (again.isThere) return no(numbers(again.response));
  if (again.kind !== 'refused') return unclear('lost');
  // The same words were taken a moment before, so another refusal of them is one of the second post too.
  return byStatus(again.response, { good: [422], bad: [400, 409] });
}
function deletedAgain({ twice }) {
  if (twice === undefined || twice.second === undefined) return NOT_TRIED;
  return byStatus(twice.second, { good: [204], bad: [200, 400, 404, 410, 422] });
}
function deletedLook({ twice }) {
  if (twice?.look === undefined) return NOT_TRIED;
  if (!twice.wasSeen) return unclear('not_seen_before');
  return byStatus(twice.look, { good: [404], bad: [200, 400, 410] });
}

/** A list without anything in it: a 404 for `yes`, an empty list for `no`. */
function emptyList(response, isThere) {
  if (response === undefined) return NOT_TRIED;
  if (!isThere) return unclear('not_public');
  if (hasStatus(response, [404])) return yes();
  const elements = elementsOf(response);
  if (elements === null) return unclear(whyOf(response), numbers(response));
  return elements.length === 0 ? no(numbers(response)) : unclear('not_empty');
}

/** Of what hangs on the first comment: said so when that one is not there. */
const withComment = (judged) => (got) => {
  if (got.noComment !== undefined && got.noComment !== 'not_tried') return unclear('no_comment');
  return judged(got);
};
function answersNone({ noAnswers, isAnswerListed }) {
  // The same list has to show an answer later: else the 404 may be about the address of the comment.
  if (hasStatus(noAnswers, [404]) && !isAnswerListed) return unclear('no_control');
  return emptyList(noAnswers, true);
}
function newestFirst({ listed }) {
  if (listed === undefined) return NOT_TRIED;
  if (listed.length < 3) return unclear('too_few');
  const times = listed.map(({ time }) => time);
  if (times.some((time) => time === null) || new Set(times).size < times.length) {
    return unclear('no_times');
  }
  if (times[0] !== Math.max(...times)) return no();
  // The newest may stand there by chance, or as the most liked one.
  return times.every((time, i) => i === 0 || times[i - 1] > time) ? yes() : unclear('no_order');
}
/** Whether one entry behind the first was given when just that was asked for. `all`: the whole list. */
function cutRight(all, response, keyOf) {
  if (response === undefined) return NOT_TRIED;
  if (all.length < 3 || new Set(all).size < all.length) return unclear('too_few');
  const elements = elementsOf(response);
  if (elements === null) return byStatus(response, { good: [], bad: [400] });
  if (elements.length !== 1) return no();
  const [key] = elements.map(keyOf);
  if (key === all[1]) return yes();
  return key === all[0] ? no() : unclear('other_entry');
}
function nextLink({ listed, commentsPage: response }) {
  if (response === undefined) return NOT_TRIED;
  // Only a list that was cut, with more behind it, goes on.
  if (listed.length < 3 || elementsOf(response)?.length !== 1) return unclear('whole_list');
  const links = at(jsonOf(response), 'paging', 'links');
  return Array.isArray(links) && links.some((link) => at(link, 'rel') === 'next') ? yes() : no();
}
function oneByActivity({ ones }) {
  if (ones === undefined) return NOT_TRIED;
  if (ones.activity === undefined) return unclear('no_activity');
  const { response, isIt } = ones.activity;
  if (isIt) return yes();
  if (response?.status === 200) return unclear('other_answer');
  // Only where the same comment came by its URN under the post is a refusal about the activity.
  return byStatus(response, { good: [], bad: ones.post?.isIt ? [400, 404] : [] });
}
function answerUrn({ answer }) {
  if (answer === undefined) return NOT_TRIED;
  if (!hasStatus(answer.response, [200, 201])) return unclear(whyOf(answer.response));
  const json = jsonOf(answer.response);
  if (typeof json !== 'object' || json === null) return unclear('unreadable');
  return commentOf(at(json, 'commentUrn')) === null ? no() : yes();
}
/** Another answer beside the first one, which was taken: only then a refusal is about the difference. */
function otherAnswer(tried, first) {
  if (tried === undefined) return NOT_TRIED;
  if (tried.why !== undefined) return unclear(tried.why);
  if (hasStatus(tried.response, [200, 201])) return tried.isTaken ? yes() : unclear('unreadable');
  const bad = first?.isTaken ? [400, 404, 422] : [];
  return byStatus(tried.response, { good: [], bad });
}

const noticeKey = (row) => JSON.stringify([at(row, 'action'), at(row, 'generatedActivity')]);
const timeOf = (row) => wholeOf(at(row, 'lastModifiedAt'));
function timeRange({ notices }) {
  if (notices === undefined) return NOT_TRIED;
  const { first, later, since, laterSince, control } = notices;
  const rows = elementsOf(first);
  if (rows === null) {
    // A 400 may be about anything else of the request, but for one that passed without the time.
    const isAboutIt = hasStatus(first, [400]) && elementsOf(control) !== null;
    return isAboutIt ? no(numbers(first)) : unclear(whyOf(first), numbers(first));
  }
  const isOlder = (from) => (row) => timeOf(row) !== null && timeOf(row) < from;
  if (rows.some(isOlder(since))) return no(' (ignored)');
  // Taken with 200, and not only passed over: what is older than a later start has to go.
  if (rows.length === 0) return unclear('no_row');
  if (later === undefined) return NOT_TRIED;
  const after = elementsOf(later);
  if (after === null) return unclear(whyOf(later), numbers(later));
  return after.some(isOlder(laterSince)) ? no(' (ignored)') : yes();
}
function noticesCut({ notices }) {
  if (notices === undefined) return NOT_TRIED;
  const known = (elementsOf(notices.first) ?? []).map(noticeKey);
  const [row] = elementsOf(notices.cut) ?? [];
  // A notice that came after the first list moves every row one place on.
  const isMoved = (elementsOf(notices.later) ?? []).some((one) => !known.includes(noticeKey(one)));
  if (isMoved && known.length > 0 && noticeKey(row) === known[0]) return unclear('new_row');
  return cutRight(known, notices.cut, noticeKey);
}
function commentRow({ notices, commentIds }) {
  if (notices === undefined) return NOT_TRIED;
  const rows = elementsOf(notices.first) ?? elementsOf(notices.control);
  if (rows === null) return unclear(whyOf(notices.first), numbers(notices.first));
  const ofComments = rows.filter((row) => ['COMMENT', 'ADMIN_COMMENT'].includes(at(row, 'action')));
  const ids = ofComments.map((row) => commentOf(at(row, 'generatedActivity'))?.id);
  if (ids.some((id) => id !== undefined && commentIds?.has(id))) return yes();
  if (ids.length === 0) return unclear('no_row');
  return ids.every((id) => id === undefined) ? no() : unclear('other_comment');
}

function unknownNumber({ unknown }) {
  if (unknown === undefined) return NOT_TRIED;
  if (hasStatus(unknown, [200])) {
    const json = jsonOf(unknown);
    if (typeof json !== 'object' || json === null) return unclear('unreadable');
    return at(json, 'errors', NO_ORGANIZATION, 'status') === 404 ? yes() : no();
  }
  return byStatus(unknown, { good: [], bad: [404] });
}
/** Every entry of the answer about persons, whatever its key. */
function peopleIn(response) {
  const results = response?.status === 200 ? at(jsonOf(response), 'results') : undefined;
  return typeof results === 'object' && results !== null ? Object.values(results) : null;
}
function namesCame({ people }) {
  if (people === undefined) return NOT_TRIED;
  if (people.why !== undefined) return unclear(people.why);
  const came = `, ${people.came} of ${people.asked.length} came`;
  if (people.came > 0) return yes(came);
  // Who hides outside of LinkedIn is missing as well.
  if (peopleIn(people.response) !== null) return unclear('none_came', came);
  return byStatus(people.response, { good: [], bad: [400, 403, 404, 426] });
}
function namesKey({ people }) {
  if (people === undefined) return NOT_TRIED;
  const entries = peopleIn(people.response) ?? [];
  if (entries.length === 0) return unclear(people.why ?? 'none_came');
  return entries.every((entry) => people.asked.includes(at(entry, 'id'))) ? yes() : no();
}
function rolePages({ rolePages: pages }) {
  if (pages.length === 0) return NOT_TRIED;
  for (const { start, json } of pages) {
    const links = at(json, 'paging', 'links');
    const next = Array.isArray(links) && links.find((link) => at(link, 'rel') === 'next');
    if (!next || at(json, 'elements').length >= 50) continue;
    const from = /[?&]start=(\d{1,9})(?:&|$)/.exec(String(at(next, 'href')))?.[1];
    const count = wholeOf(at(json, 'paging', 'count'));
    if (from === undefined || count === null) return unclear('no_start');
    return Number(from) === start + count ? yes() : no();
  }
  return unclear('no_such_page');
}

/** Whether a list of figures was taken; `isProven`: the same without what is asked about was taken. */
function figuresTaken(response, isProven) {
  if (elementsOf(response) !== null) return yes();
  return byStatus(response, { good: [], bad: isProven ? [400, 403, 404, 413, 414, 422] : [] });
}
const postsIn = (response) =>
  (elementsOf(response) ?? []).map((row) => at(row, 'share') ?? at(row, 'ugcPost'));
function bothLists({ figures }) {
  if (figures?.both === undefined) return NOT_TRIED;
  const { ten, ugc, both } = figures;
  const alone = [ten, ugc];
  if (elementsOf(both) === null) {
    const areTaken = alone.every((response) => elementsOf(response) !== null);
    return byStatus(both, { good: [], bad: areTaken ? [400, 403, 404, 422] : [] });
  }
  const rows = postsIn(both);
  const kinds = new Set(rows.map((id) => String(id).split(':')[2]));
  if (kinds.has('share') && kinds.has('ugcPost')) return yes();
  // A post without figures is left out: only one that has them alone can be missing here.
  const isAsked = (id) => figures.asked.includes(id);
  return alone.some((one) => postsIn(one).some((id) => isAsked(id) && !rows.includes(id)))
    ? no()
    : unclear('no_figures');
}
function leftOut({ right }) {
  if (right === undefined) return NOT_TRIED;
  const rows = elementsOf(right.response);
  if (rows === null) return unclear(whyOf(right.response), numbers(right.response));
  const row = rows.find((one) => [at(one, 'share'), at(one, 'ugcPost')].includes(right.id));
  if (row === undefined) return yes();
  const figures = Object.values(at(row, 'totalShareStatistics') ?? {});
  return figures.every((x) => x === 0) ? no() : unclear('has_figures');
}

/**
 * Each question of the research page marked `(live tool)`, in its order: the part that asks it, the calls it
 * needs at most beyond those of the ways, and how the answers are judged.
 */
export const TABLE = {
  error_body_readable: {
    part: 1,
    calls: 1,
    judge: ({ errors }) => {
      if (errors.length === 0) return unclear('no_error');
      return errors.every(isReadable) ? yes() : no();
    },
  },
  error_name_in_code: {
    part: 1,
    calls: 0,
    judge: ({ errors }) => {
      const bad = errors.filter((r) => r.status === 400 && isReadable(r));
      if (bad.length === 0) return unclear('no_400');
      const isNamed = (r) => /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(String(at(jsonOf(r), 'code')));
      return bad.every(isNamed) ? yes() : no();
    },
  },
  hashtag_template: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => tagged(forms?.words, 'testing', false),
  },
  hashtag_underscore: { part: 1, calls: 1, judge: oddHashtag('underscore') },
  hashtag_accent: { part: 1, calls: 0, judge: oddHashtag('accent') },
  hashtag_digits: { part: 1, calls: 0, judge: oddHashtag('digits') },
  escapes_not_counted: { part: 1, calls: 1, judge: longText },
  text_as_sent: {
    part: 1,
    calls: 0,
    judge: ({ forms }) =>
      inList(forms?.words, ({ text }) => (text === forms.words.text ? yes() : no())),
  },
  link_unshortened: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => inList(forms?.words, linkBack(forms?.words ?? {})),
  },
  picture_upload_put: { part: 1, calls: 0, judge: pictureUpload },
  picture_not_available: { part: 1, calls: 4, judge: pictureTooEarly },
  etag_without_marks: { part: 1, calls: 0, judge: etagMarks },
  last_byte_is_end: { part: 1, calls: 0, judge: lastByte },
  state_after_201_text: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => stateAfter201(forms?.words),
  },
  state_after_201_article: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => stateAfter201(forms?.article),
  },
  state_after_201_picture: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => stateAfter201(forms?.picture),
  },
  state_after_201_pictures: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => stateAfter201(forms?.pictures),
  },
  state_after_201_video: {
    part: 1,
    calls: 0,
    judge: ({ forms }) => stateAfter201(forms?.video),
  },
  same_words_again: { part: 1, calls: 2, judge: sameWords },
  delete_again_204: { part: 1, calls: 1, judge: deletedAgain },
  deleted_look_404: { part: 1, calls: 1, judge: deletedLook },
  no_comments_404: {
    part: 2,
    calls: 1,
    judge: ({ none, forms }) => emptyList(none, forms?.words?.last?.state === 'published'),
  },
  no_answers_404: {
    part: 2,
    calls: 1,
    judge: withComment(answersNone),
  },
  comments_newest_first: { part: 2, calls: 0, judge: withComment(newestFirst) },
  comments_start_count: {
    part: 2,
    calls: 1,
    judge: withComment(({ listed, commentsPage }) =>
      cutRight(
        (listed ?? []).map(({ id }) => id),
        commentsPage,
        (one) => `${at(one, 'id')}`,
      ),
    ),
  },
  comments_next_link: { part: 2, calls: 0, judge: withComment(nextLink) },
  comment_one_activity: { part: 2, calls: 1, judge: withComment(oneByActivity) },
  answer_status_201: {
    part: 2,
    calls: 0,
    judge: withComment(({ answer }) =>
      byStatus(answer?.response, { good: [201], bad: [200, 202, 204] }),
    ),
  },
  answer_has_comment_urn: { part: 2, calls: 0, judge: withComment(answerUrn) },
  answer_object_activity: {
    part: 2,
    calls: 1,
    judge: withComment(({ toActivity, answer }) => otherAnswer(toActivity, answer)),
  },
  answer_to_answer: {
    part: 2,
    calls: 1,
    judge: withComment(({ toAnswer, answer }) => otherAnswer(toAnswer, answer)),
  },
  notices_time_range: { part: 2, calls: 2, judge: timeRange },
  notices_start_count: {
    part: 2,
    calls: 1,
    judge: noticesCut,
  },
  notices_comment_row: { part: 2, calls: 0, judge: commentRow },
  lookup_unknown_404: { part: 2, calls: 1, judge: unknownNumber },
  names_people: { part: 2, calls: 0, judge: namesCame },
  names_people_key: { part: 2, calls: 0, judge: namesKey },
  roles_page_count: { part: 2, calls: 0, judge: rolePages },
  figures_ugc_list: {
    part: 2,
    calls: 1,
    judge: ({ figures }) => figuresTaken(figures?.ugc, elementsOf(figures?.ten) !== null),
  },
  figures_both_lists: { part: 2, calls: 1, judge: bothLists },
  figures_more_than_ten: {
    part: 2,
    calls: 2,
    judge: ({ figures }) => figuresTaken(figures?.eleven, elementsOf(figures?.ten) !== null),
  },
  figures_none_left_out: { part: 2, calls: 0, judge: leftOut },
  figures_right_after: {
    part: 2,
    calls: 1,
    judge: ({ right }) =>
      elementsOf(right?.response) !== null
        ? yes()
        : byStatus(right?.response, { good: [], bad: [400, 403, 404, 422] }),
  },
};

function lineOf(key, got) {
  try {
    return `question ${key}: ${TABLE[key].judge(got)}`;
  } catch {
    return `question ${key}: ${unclear('tool_error')}`;
  }
}
/** One line for each question of the part, and one that counts those of the other. */
export function answersOf(got, part) {
  const keys = Object.keys(TABLE);
  const own = keys.filter((key) => `${TABLE[key].part}` === part);
  const other = part === '1' ? '2' : '1';
  return [
    ...own.map((key) => lineOf(key, got)),
    `${keys.length - own.length} questions more are asked by --part=${other}`,
  ];
}

// ---------- the ways ----------

/** Lines about the ways hold ids, counts and words of ours, never a text that came back. */
const said = (isSo, good, bad) => (isSo ? good : bad);

/** Makes a post that is ready to go and looks at it at once; `note` holds what is judged. */
async function publish(run, name, n, plan, done) {
  const note = { n, text: plan.text, link: plan.link?.url };
  const made = await run.create(plan, n, done);
  if (made.kind !== 'made') {
    run.print(`post ${n}, ${name}: ${made.kind} (${made.why})${numbers(made.response)}`);
    return Object.assign(note, { why: made.why, response: made.response });
  }
  run.print(`post ${n}, ${name}: ${made.id}`);
  return Object.assign(note, { id: made.id, isLost: made.isLost });
}

/** One form of a post, the caller's whole way: files, post, looks by the id, the list. */
async function form(run, name, n, more, watch) {
  run.got.forms ??= {};
  const { forms } = run.got;
  const plan = run.planOf(more);
  const { done, why } = await run.prepare(plan, { watch });
  if (done === null) {
    run.print(`post ${n}, ${name}: its files are not ready (${why})`);
    forms[name] = { n, why };
    return forms[name];
  }
  forms[name] = await publish(run, name, n, plan, done);
  const note = forms[name];
  if (note.id === undefined) return note;
  await run.settle(note.id, note);
  // Until a list has shown a post of this run, a lost one could not be found either.
  note.entry = await run.findInList(note.id, run.isListed() ? TRIES : TRIES * 2);
  if (note.entry === null) {
    run.print(`post ${n}, ${name}: not found in the list of the page`);
    if (!run.isListed()) run.halt('not_in_list');
    return note;
  }
  const isText = note.entry.text === plan.text;
  const isLink = plan.link === null || note.entry.link === plan.link.url;
  const state = note.last.state ?? 'not_read';
  run.print(
    `post ${n}, ${name}: ${state}, in the list with ${said(isText, 'its text', 'ANOTHER TEXT')}` +
      `${plan.link === null ? '' : ` and ${said(isLink, 'its link', 'ANOTHER LINK')}`}`,
  );
  return note;
}

const linkOf = (run, mark) => `https://example.com/test?c=${run.got.code}${mark}`;
const TITLE = 'Test, please ignore';

async function firstWords(run) {
  const link = linkOf(run, 'a');
  const signs = '\\ | { } @ [ ] ( ) < > # * _ ~';
  const text = `${run.words(1)} Signs: ${signs} and #testing (all of them).\n${link}`;
  run.got.firstAt = run.time();
  const note = await form(run, 'words', 1, { text });
  note.link = link;
}

async function sameWordsAgain(run) {
  const { got } = run;
  const first = got.forms.words;
  if (first?.id === undefined) return;
  if (run.time() - got.firstAt >= SAME_WORDS_FOR) {
    got.again = { why: 'too_late' };
    return;
  }
  const again = await run.create(run.planOf({ text: first.text }), 1);
  got.again = { ...again, isThere: again.kind === 'made' };
  // It may stand there although it was refused.
  const { shown } = await run.readList();
  const others = [...shown].filter(
    ([id, entry]) => id !== first.id && fromLittle(String(at(entry, 'commentary'))) === first.text,
  );
  if (others.length > 0) got.again.isThere = true;
  run.print(`the same words again: ${said(got.again.isThere, 'a second post', 'no second post')}`);
}

async function change(run) {
  const { id, last } = run.got.forms.words ?? {};
  // Only a post that a look called published is changed.
  if (last?.state !== 'published') return;
  const text = `${run.words(1)} Changed: (again) [and] #testing.`;
  const { why } = await run.edit(id, text);
  if (why !== null) return run.print(`post 1: not changed (${why})`);
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await run.wait(BETWEEN_LOOKS);
    if ((await run.readList()).entries.get(id)?.text === text) {
      return run.print('post 1: changed, and the list shows the new text');
    }
  }
  run.print('post 1: changed, and the list DOES NOT SHOW the new text');
}

/** A post whose text alone is asked about: one look by its id, more until it can be read. */
async function textPost(run, name, n, text, keep) {
  const note = keep(await publish(run, name, n, run.planOf({ text })));
  for (let i = 0; note.id !== undefined && i < TRIES; i++) {
    if (i > 0) await run.wait(BETWEEN_LOOKS);
    note.last = await run.lookAt(note.id);
    if (note.last.raw !== undefined) return;
  }
}
const oddHashtags = (run) => {
  const text = `${run.words(2)} ${Object.values(HASHTAGS)
    .map((word) => `#${word}`)
    .join(' ')} and no more.`;
  return textPost(run, 'hashtags', 2, text, (note) => {
    run.got.hashtags = note;
    return note;
  });
};
/** Only when the three together were refused: which one of them is it? */
async function hashtagsApart(run) {
  if (run.got.hashtags?.response?.status !== 400) return;
  run.got.apart = {};
  for (const [i, [kind, word]] of Object.entries(HASHTAGS).entries()) {
    const n = 3 + i;
    await textPost(run, `hashtag ${kind}`, n, `${run.words(n)} #${word} alone.`, (note) => {
      run.got.apart[kind] = note;
      return note;
    });
  }
}
function longPost(run) {
  const begin = `${run.words(6)} `;
  const text = `${`${begin}${'(test) [of] {a} <long> text * '.repeat(200)}`.slice(0, 2_999)}.`;
  return textPost(run, 'long', 6, text, (note) => {
    run.got.long = note;
    return note;
  });
}

async function deleteTwice(run) {
  const { got } = run;
  const note = [got.hashtags, got.long].find((one) => one?.id !== undefined);
  if (note === undefined) return;
  const twice = { wasSeen: note.last?.raw !== undefined };
  got.twice = twice;
  const first = await run.remove(note.id);
  if (first?.status !== 204) {
    run.print(`post ${note.n}: could not be deleted${numbers(first)}`);
    // What cannot be deleted must not become more.
    return run.halt('not_deleted');
  }
  twice.second = await run.remove(note.id);
  twice.look = (await run.lookAt(note.id)).response;
}

const pictures = (run, many) => Array.from({ length: many }, () => run.fileOf('picture'));
const article = (run) =>
  form(
    run,
    'article',
    7,
    {
      text: `${run.words(7)} With a link.`,
      link: { url: linkOf(run, 'b'), title: TITLE },
      media: pictures(run, 1),
    },
    (request, response) => {
      if (request.method === 'PUT') run.got.pictureUpload = response;
    },
  );
const onePicture = (run) =>
  form(run, 'picture', 8, { text: `${run.words(8)} One picture.`, media: pictures(run, 1) });
const threePictures = (run) =>
  form(run, 'pictures', 9, { text: `${run.words(9)} Three pictures.`, media: pictures(run, 3) });
const video = (run, n) =>
  form(
    run,
    'video',
    n,
    { text: `${run.words(n)} A video.`, title: TITLE, media: [run.fileOf('video')] },
    (request, response) => {
      if (request.url.includes('initializeUpload')) run.got.videoStart = response;
      if (request.method === 'PUT') run.got.parts = [...(run.got.parts ?? []), response];
    },
  );

/** So that a run in which nothing goes wrong meets an error too. */
async function invalidPicture(run) {
  await run.askOwn('picture_invalid');
}
/** A post with a picture that is still at work: the wire's own post, sent before the wire would. */
async function pictureNotReady(run) {
  const { got } = run;
  const plan = run.planOf({ text: `${run.words(11)} Early.`, media: pictures(run, 1) });
  const { done, why } = await run.prepare(plan, { until: (request) => request.method === 'GET' });
  if (done === null) {
    got.early = { why };
    return;
  }
  /** true, false, or null when nobody can say. */
  const isWaiting = async () => {
    const response = await run.ask(linkedin.prepare(plan, done));
    const answer = response && linkedin.readPrepare(response, plan, done);
    return answer?.ok ? answer.value.kind === 'wait' : null;
  };
  const before = await isWaiting();
  if (before !== true) {
    got.early = { why: before === null ? 'not_read' : 'was_ready' };
    return;
  }
  const ready = { ...done, values: { ...done.values, ready: '1' } };
  const made = await run.create(plan, 11, ready);
  got.early = made.isLost ? { why: 'lost' } : { ...made, why: made.why ?? 'not_read' };
  if (made.kind !== 'made' || made.isLost) return;
  const after = await isWaiting();
  if (after !== null) got.early.why = after ? 'still_waiting' : 'ready_meanwhile';
}

// ---------- part 2 ----------

const plainWords = (run) => form(run, 'words', 1, { text: `${run.words(1)} To be commented on.` });

const { comments } = linkedin;
const idIn = (urn) => commentOf(urn)?.id;

/** Any comment or answer of this run, a minute behind the one before: `send` answers with its response. */
async function speak(run, send) {
  const { got } = run;
  if (got.spokeAt !== undefined) {
    const due = got.spokeAt + BETWEEN_COMMENTS - run.time();
    if (due > 0) await run.wait(due);
  }
  got.spokeAt = run.time();
  return await send();
}
function keepComment(run, urn, json) {
  run.ownComment(urn);
  run.got.commentIds.add(idIn(urn));
  for (const person of [at(json, 'agent'), at(json, 'created', 'impersonator')]) {
    if (typeof person === 'string') run.got.persons.add(person);
  }
}
/** The comment of this run with this text in the list, or null; `under` as in `CommentWire.list`. */
async function findComment(run, target, under, text) {
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await run.wait(BETWEEN_LOOKS);
    const { account } = run.page;
    const response = await run.ask(comments.list.request(account, target, under, null));
    if (response === null) continue;
    const read = comments.list.read(response, account, target, under, null);
    const item = read.ok ? read.value.items.find((one) => one.text === text) : undefined;
    if (item === undefined) continue;
    const raw = elementsOf(response).find((one) => `${at(one, 'id')}` === idIn(item.externalId));
    keepComment(run, item.externalId, raw);
    return { ...item, raw };
  }
  return null;
}
/** Asks for one comment by a URN of it. `isIt`: it came with its number and its words. */
async function readOne(run, urn, text) {
  const { account } = run.page;
  const response = await run.ask(comments.one.request(account, urn));
  const read = response && comments.one.read(response, account, urn);
  return { response, isIt: Boolean(read?.ok) && read.value.text === text };
}
/** One answer to a comment. `isTaken`: it came back with its URN, which is `urn`. */
async function answerTo(run, to, text) {
  const { account } = run.page;
  const response = await speak(run, () => run.ask(comments.answer.request(account, to, text)));
  const read = response && comments.answer.read(response);
  if (read?.ok) keepComment(run, read.value.externalId, jsonOf(response));
  return { response, isTaken: Boolean(read?.ok), urn: read?.ok ? read.value.externalId : null };
}

const ACTIVITY = /^urn:li:activity:\d+$/;
/** The comment's URN under an activity, as LinkedIn gives it; null when it names none. */
function activityUrn({ externalId, raw }) {
  const threads = [commentOf(externalId).thread, at(raw, 'object')];
  const thread = threads.find((one) => typeof one === 'string' && ACTIVITY.test(one));
  return thread === undefined ? null : `urn:li:comment:(${thread},${idIn(externalId)})`;
}

async function commented(run) {
  const { got } = run;
  const target = got.forms.words?.id;
  if (target === undefined) return;
  const { account } = run.page;
  got.none = await run.ask(comments.list.request(account, target, null, null));

  const text = run.comment(1);
  got.noComment = 'not_tried';
  const response = await speak(run, () => run.askOwn('first_comment', target, text));
  const isRefused = ['refused', 'later', 'sign_in'].includes(
    response && classify(response, 'answer')?.class,
  );
  const comment = isRefused ? null : await findComment(run, target, null, text);
  if (comment === null) {
    got.noComment = isRefused ? 'refused' : 'not_found';
    const why = isRefused ? `refused (${whyOf(response)})` : 'not found';
    return run.print(`the first comment: ${why}${numbers(response)}`);
  }
  got.noComment = undefined;
  got.noAnswers = await run.ask(comments.list.request(account, target, comment.externalId, null));

  const words = run.comment(2);
  got.answer = await answerTo(run, { post: target, comment: comment.externalId }, words);
  const answer = await findComment(run, target, comment.externalId, words);
  got.isAnswerListed = answer !== null;
  const urn = activityUrn(comment);
  const ones = {
    post: await readOne(run, `urn:li:comment:(${target},${idIn(comment.externalId)})`, text),
  };
  if (urn !== null) ones.activity = await readOne(run, urn, text);
  if (answer !== null) ones.answer = await readOne(run, answer.externalId, words);
  got.ones = ones;
  const isRead = (one) => said(one?.isIt, 'read', 'NOT READ');
  run.print(
    `the first comment: in the list, by its id under the post ${isRead(ones.post)}, ` +
      `under its activity ${isRead(ones.activity)}`,
  );
  run.print(
    `the answer to it: ${said(answer !== null, 'in the list', 'NOT IN THE LIST')}, ` +
      `by its id ${isRead(ones.answer)}`,
  );

  // To an activity the wire writes the activity of the comment as `object`.
  if (urn === null) got.toActivity = { why: 'no_activity' };
  else {
    const post = commentOf(urn).thread;
    got.toActivity = await answerTo(run, { post, comment: urn }, run.comment(3));
  }
  const first = got.answer.urn ?? answer?.externalId;
  if (!first) got.toAnswer = { why: 'no_answer' };
  else {
    got.toAnswer = await answerTo(run, { post: target, comment: first }, run.comment(4));
  }
}

async function moreComments(run) {
  const { got } = run;
  if (got.noComment !== undefined || got.forms.words?.id === undefined) return;
  const target = got.forms.words.id;
  const { account } = run.page;
  for (const n of [5, 6]) {
    const text = run.comment(n);
    await speak(run, () => run.askOwn('first_comment', target, text));
  }
  for (let i = 0; i < TRIES && (got.listed?.length ?? 0) < 3; i++) {
    if (i > 0) await run.wait(BETWEEN_LOOKS);
    const response = await run.ask(comments.list.request(account, target, null, null));
    const elements = elementsOf(response) ?? [];
    for (const one of elements) {
      const urn = commentOf(at(one, 'commentUrn'))?.urn;
      if (urn && String(at(one, 'message', 'text')).includes(got.code)) keepComment(run, urn, one);
    }
    // An answer may stand among them; the order is asked of the comments of the post.
    got.listed = elements
      .filter((one) => (at(one, 'parentComment') ?? null) === null)
      .map((one) => ({ id: `${at(one, 'id')}`, time: wholeOf(at(one, 'created', 'time')) }));
    got.isMixed = got.listed.length !== elements.length;
  }
  if (!got.isMixed) got.commentsPage = await run.askOwn('comments_page', target, 1, 1);
}

/** LinkedIn keeps a video as a `ugcPost`; a comment gives it a figure. */
async function commentedVideo(run) {
  const { id, last } = await video(run, 2);
  if (id === undefined || last?.state !== 'published') return;
  await speak(run, () => run.askOwn('first_comment', id, run.comment(7)));
}

async function freshPost(run) {
  const { got, page } = run;
  const note = await publish(run, 'fresh', 3, run.planOf({ text: `${run.words(3)} Fresh.` }));
  if (note.id === undefined) return;
  got.right = { id: note.id };
  got.right.response = await run.ask(linkedin.figures.request(page.account, [note.id]));
  await run.lookAt(note.id);
}

async function askNotices(run) {
  const { got, page } = run;
  const since = Date.parse(got.start) - SLACK;
  const instant = (ms) => new Date(ms).toISOString();
  const notices = { since };
  got.notices = notices;
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await run.wait(BETWEEN_LOOKS);
    notices.first = await run.ask(comments.notices.request(page.account, instant(since), null));
    const rows = elementsOf(notices.first);
    if (rows === null || rows.length >= 3) break;
  }
  const rows = elementsOf(notices.first);
  if (rows === null) {
    if (hasStatus(notices.first, [400])) {
      notices.control = await run.askOwn('notices_without_time', instant(since));
    }
    return;
  }
  notices.cut = await run.askOwn('notices_page', instant(since), 1, 1);
  const times = rows.map(timeOf).filter((time) => time !== null);
  if (times.length === 0) return;
  notices.laterSince = Math.max(...times) + 1;
  const later = comments.notices.request(page.account, instant(notices.laterSince), null);
  notices.later = await run.ask(later);
}

async function askNames(run) {
  const { got, page } = run;
  got.unknown = await run.askOwn('lookup_unknown', NO_ORGANIZATION);
  const persons = [...got.persons].filter((ref) => /^urn:li:person:[\w-]{1,100}$/.test(ref));
  const refs = [page.organization, ...persons.slice(0, 10)];
  const asked = refs.slice(1).map((ref) => ref.split(':')[3]);
  if (asked.length === 0) got.people = { why: 'no_person' };
  for (let step = null; ; ) {
    const response = await run.ask(comments.names.request(page.account, refs, step));
    const read = response && comments.names.read(response, refs, step);
    if (step !== null) {
      got.people = { asked, response, came: read?.ok ? read.value.items.length : 0 };
      return;
    }
    const isNamed = read?.ok && read.value.items.length === 1;
    run.print(`the name of the page by its number: ${said(isNamed, 'came', 'DID NOT COME')}`);
    step = 'people';
    if (asked.length === 0) return;
  }
}

async function askFigures(run) {
  const { got, page } = run;
  const own = ['words', 'video'].map((name) => got.forms?.[name]?.id);
  const ofKind = (kind) => own.filter((id) => id?.startsWith(`urn:li:${kind}:`));
  const fill = (kind, ids, many) => [
    ...ids,
    ...Array.from({ length: many - ids.length }, (_, i) => noPost(kind, i + 1)),
  ];
  const shares = ofKind('share');
  const ugcPosts = fill('ugcPost', ofKind('ugcPost'), Math.max(1, ofKind('ugcPost').length));
  const ask = (ids) => run.ask(linkedin.figures.request(page.account, ids));
  const figures = { asked: [...shares, ...ugcPosts] };
  got.figures = figures;
  // The ten prove that ids of no post do no harm, so that a refusal of the others is about the others.
  figures.ten = await ask(fill('share', shares, 10));
  figures.eleven = await run.askOwn('figures_many', fill('share', shares, 11));
  figures.ugc = await ask(ugcPosts);
  figures.both = await ask([...fill('share', shares, Math.max(1, shares.length)), ...ugcPosts]);
}

/** The calls of a way without its questions: the post, a look and five more, the lists. */
const FORM = 1 + 6 + TRIES;
/**
 * The ways of a part, in order: `calls` of the way itself, `posts` it may make, and the questions whose own
 * calls it makes besides (`callsOf`). The order puts first what most depends on.
 */
export function stepsOf(run, part) {
  const step = (name, calls, posts, asks, go) => ({ name, calls, posts, asks, go: () => go(run) });
  if (part === '1') {
    return [
      step(
        'a post of words with every reserved sign, a hashtag and a link',
        FORM + TRIES,
        1,
        [],
        firstWords,
      ),
      step('the same words again', 0, 1, ['same_words_again'], sameWordsAgain),
      step('a change of the first text', 1 + TRIES, 0, [], change),
      step('a post with odd hashtags', TRIES, 1, ['hashtag_underscore'], oddHashtags),
      step('a post of 3,000 characters', TRIES, 1, ['escapes_not_counted'], longPost),
      step('one post deleted twice', 1, 0, ['delete_again_204', 'deleted_look_404'], deleteTwice),
      step('a look at a picture with an invalid id', 0, 0, ['error_body_readable'], invalidPicture),
      step('an article with our own title and picture', 1 + 5 + FORM, 1, [], article),
      step('a post with one picture', 1 + 5 + FORM, 1, [], onePicture),
      step('a post with three pictures', 3 + 5 + FORM, 1, [], threePictures),
      step('a post with a video', 2 + 10 + FORM, 1, [], (own) => video(own, 10)),
      step('a post with a picture still at work', 0, 1, ['picture_not_available'], pictureNotReady),
      step(
        'the odd hashtags one by one, if refused together',
        3 * (1 + TRIES),
        3,
        [],
        hashtagsApart,
      ),
    ];
  }
  return [
    step('a post of words', FORM + TRIES, 1, [], plainWords),
    step(
      'a comment, an answer to it, both read back, two answers more',
      1 + TRIES + 1 + TRIES + 2,
      0,
      [
        'no_comments_404',
        'no_answers_404',
        'comment_one_activity',
        'answer_object_activity',
        'answer_to_answer',
      ],
      commented,
    ),
    step('two comments more and their order', 2 + TRIES, 0, ['comments_start_count'], moreComments),
    step('a fresh post and its figures', 2, 1, ['figures_right_after'], freshPost),
    step('a post with a video and a comment', 2 + 10 + FORM + 1, 1, [], commentedVideo),
    step('the notices', TRIES - 1, 0, ['notices_time_range', 'notices_start_count'], askNotices),
    step('the names', 2, 0, ['lookup_unknown_404'], askNames),
    step(
      'the figures',
      0,
      0,
      ['figures_ugc_list', 'figures_both_lists', 'figures_more_than_ten'],
      askFigures,
    ),
  ];
}
/** The calls a way needs at most, without those that delete its posts. */
export const callsOf = ({ calls, asks }) =>
  asks.reduce((sum, key) => sum + TABLE[key].calls, calls);
