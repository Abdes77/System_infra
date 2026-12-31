// What a pretended network does beside publishing: comments, the list of what happened to them, the names of
// their authors, and figures. It works on the network's saved state and has none of its own.
import type { ChannelRules, FigureKey } from '../rules.ts';
import { instantOf } from '../time.ts';
import type { CommentNotice, FoundComment } from '../wire.ts';
import { hostOf } from './form.ts';
import type { Ask } from './read.ts';
import type { Refusal } from './refusals.ts';
import { isEmpty, isWellFormed } from './words.ts';

export interface Said {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}
export const told = (status: number, body: unknown): Said => ({ status, body });
export const no = (status: number, code: Refusal): Said => told(status, { refused: code });

export type Figures = Partial<Record<FigureKey, number>>;
export interface KeptComment {
  n: number;
  account: string;
  post: string;
  parent: string | null;
  ref: string;
  name: string | null;
  text: string;
  at: number;
  hidden: boolean;
  removed: boolean;
}
export interface Note {
  account: string;
  post: string;
  comment: string;
  change: CommentNotice['change'];
  at: number;
}
interface Beside {
  count: number;
  posts: readonly { n: number; account: string; removed: boolean }[];
  comments: KeptComment[];
  notes: Note[];
  figures: Record<string, Figures>;
}
type CommentAsk = Extract<
  Ask,
  { do: 'comments' | 'comment' | 'answer' | 'hide' | 'notices' | 'names' }
>;

const PAGE = 3;
const NAMES_PAGE = 2;
/** So long a note of what happened is kept. */
const NOTED_MS = 60 * 86_400_000;
/** The most ids one request for figures may name. */
export const FIGURES_MOST = 50;

/** LinkedIn gives who wrote, and the name only when asked apart. */
const foundOf = (one: KeptComment, rules: ChannelRules): FoundComment => ({
  externalId: `comment-${one.n}`,
  postExternalId: one.post,
  parentExternalId: one.parent,
  authorRef: one.ref,
  authorName: rules.network === 'linkedin' ? null : one.name,
  text: one.text,
  at: instantOf(one.at),
  own: one.ref === one.account,
  hidden: one.hidden,
});

/** Notes what happened and says it as a notice; a webhook carries a new or changed comment whole. */
export function noticeOfComment(
  state: Beside,
  rules: ChannelRules,
  one: KeptComment,
  change: CommentNotice['change'],
  now: number,
): CommentNotice {
  const externalId = `comment-${one.n}`;
  state.notes.push({ account: one.account, post: one.post, comment: externalId, change, at: now });
  const isWhole = rules.comments === 'inbox' && (change === 'added' || change === 'edited');
  return {
    accountExternalId: one.account,
    change,
    externalId,
    postExternalId: one.post,
    comment: isWhole ? foundOf(one, rules) : null,
  };
}

const hasPost = (state: Beside, account: string, id: string) =>
  state.posts.some((one) => `post-${one.n}` === id && one.account === account && !one.removed);

/** A comment on a post of the account, both still there. */
const commentOf = (state: Beside, account: string, id: string) =>
  state.comments.find(
    (one) =>
      `comment-${one.n}` === id &&
      one.account === account &&
      !one.removed &&
      hasPost(state, account, one.post),
  );

function list(
  state: Beside,
  rules: ChannelRules,
  account: string,
  { post, under, before }: Extract<Ask, { do: 'comments' }>,
): Said {
  if (!hasPost(state, account, post)) return no(404, 'unknown_post');
  if (under !== null && commentOf(state, account, under)?.post !== post) {
    return no(404, 'unknown_comment');
  }
  const all = state.comments
    .filter((one) => one.post === post && one.parent === under && !one.removed)
    .filter((one) => before === null || one.n < before)
    .sort((a, b) => b.n - a.n);
  const page = all.slice(0, PAGE);
  const next = all.length > PAGE ? `${page.at(-1)?.n}` : null;
  return told(200, { comments: page.map((one) => foundOf(one, rules)), next });
}

export function actOnComments(
  state: Beside,
  rules: ChannelRules,
  account: string,
  ask: CommentAsk,
  now: number,
): Said {
  if (rules.comments === 'none') return no(400, 'unknown_address');
  if (ask.do === 'comments') return list(state, rules, account, ask);
  if (ask.do === 'notices' || ask.do === 'names') {
    if (rules.network !== 'linkedin') return no(400, 'unknown_address');
    if (ask.do === 'names') {
      const known = new Map(
        state.comments.filter((one) => one.account === account).map((one) => [one.ref, one.name]),
      );
      const names = ask.refs.flatMap((ref) => {
        const name = known.get(ref);
        return name ? [{ ref, name }] : [];
      });
      const to = ask.from + NAMES_PAGE;
      const next = to < names.length ? `${to}` : null;
      return told(200, { names: names.slice(ask.from, to), next });
    }
    const from = Math.max(ask.since, now - NOTED_MS);
    const all = state.notes.filter((one) => one.account === account && one.at >= from);
    const to = ask.from + PAGE;
    const notices = all
      .slice(ask.from, to)
      .map(({ change, comment, post }) => ({ change, id: comment, post }));
    return told(200, { notices, next: to < all.length ? `${to}` : null });
  }
  const found = commentOf(state, account, ask.id);
  if (found === undefined) return no(404, 'unknown_comment');
  switch (ask.do) {
    case 'comment':
      return told(200, { comment: foundOf(found, rules) });
    case 'hide':
      found.hidden = ask.hidden;
      noticeOfComment(state, rules, found, ask.hidden ? 'hidden' : 'shown', now);
      return told(200, { success: true });
    case 'answer': {
      if (found.post !== ask.post) return no(404, 'unknown_comment');
      if (!isWellFormed(ask.text)) return no(400, 'not_well_formed');
      if (isEmpty(ask.text)) return no(400, 'empty');
      state.count += 1;
      const made: KeptComment = {
        ...found,
        n: state.count,
        parent: ask.id,
        ref: account,
        name: null,
        text: ask.text,
        at: now,
        hidden: false,
      };
      state.comments.push(made);
      const { externalId } = noticeOfComment(state, rules, made, 'added', now);
      const url = `https://${hostOf(rules.network)}/comments/${externalId}`;
      return told(201, { id: externalId, url });
    }
  }
}

/** A post that was never counted, or is not there, is left out of the answer. */
export function figuresOf(
  state: Beside,
  rules: ChannelRules,
  account: string,
  ids: readonly string[],
): Said {
  if (rules.figures.length === 0) return no(400, 'unknown_address');
  if (ids.length > FIGURES_MOST) return no(400, 'too_many');
  const posts = ids
    .filter((id) => hasPost(state, account, id) && Object.hasOwn(state.figures, id))
    .map((id) => [id, state.figures[id]]);
  return told(200, { posts: Object.fromEntries(posts) });
}
