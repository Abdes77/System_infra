// The half of the pretended wire beside the sending: what an account may do, changes and removals, comments
// and figures. A member is there only where the rules of the network say so.
import type { AccountFacts } from '../doc.ts';
import { NO_ACCOUNT_FACTS } from '../limits.ts';
import type { ChannelRules, Network } from '../rules.ts';
import type {
  CommentNotice,
  CommentWire,
  FigureRow,
  FoundComment,
  PostWire,
  WireAccount,
  WireAnswer,
  WirePage,
  WireRequest,
  WireResponse,
} from '../wire.ts';
import { FIGURES_MOST } from './beside.ts';
import { SIGNATURE_HEADER, signatureOf } from './form.ts';
import { at, bodyOf, get, inTime, read, send, UNCLEAR, value, word } from './wire-read.ts';

type Beside = Pick<
  PostWire,
  'granted' | 'readGranted' | 'facts' | 'readFacts' | 'edit' | 'remove' | 'comments' | 'figures'
>;

const CHANGES: readonly CommentNotice['change'][] = [
  'added',
  'edited',
  'removed',
  'hidden',
  'shown',
];
const isBag = (x: unknown): boolean => typeof x === 'object' && x !== null && !Array.isArray(x);
const wordOrNull = (x: unknown) => x === null || word(x) !== null;

function commentIn(x: unknown): FoundComment | null {
  const externalId = word(at(x, 'externalId'));
  const postExternalId = word(at(x, 'postExternalId'));
  const parent = at(x, 'parentExternalId');
  const authorRef = at(x, 'authorRef');
  const authorName = at(x, 'authorName');
  const text = at(x, 'text');
  const when = inTime(at(x, 'at'));
  const own = at(x, 'own');
  const hidden = at(x, 'hidden');
  if (externalId === null || postExternalId === null || when === null) return null;
  if (![parent, authorRef, authorName].every(wordOrNull)) return null;
  if (typeof text !== 'string' || typeof own !== 'boolean') return null;
  if (hidden !== null && typeof hidden !== 'boolean') return null;
  return {
    externalId,
    postExternalId,
    parentExternalId: word(parent),
    authorRef: word(authorRef),
    authorName: word(authorName),
    text,
    at: when,
    own,
    hidden,
  };
}

/** A page of `key` in a 200, every item of it readable. */
function pageOf<T>(
  r: WireResponse,
  key: string,
  item: (x: unknown) => T | null,
): WireAnswer<WirePage<T>> {
  const said = bodyOf(r, 200);
  if (!said.ok) return said;
  const list = at(said.value, key);
  const next = at(said.value, 'next');
  if (!Array.isArray(list) || !wordOrNull(next)) return UNCLEAR;
  const items = list.map(item);
  if (items.includes(null)) return UNCLEAR;
  return value({ items: items as T[], next: word(next) });
}

function noticeIn(x: unknown): CommentNotice | null {
  const accountExternalId = word(at(x, 'accountExternalId'));
  const externalId = word(at(x, 'externalId'));
  const change = CHANGES.find((one) => one === at(x, 'change'));
  const post = at(x, 'postExternalId');
  const whole = at(x, 'comment');
  const comment = whole === null ? null : commentIn(whole);
  if (accountExternalId === null || externalId === null || change === undefined) return null;
  if (!wordOrNull(post) || (whole !== null && comment === null)) return null;
  return { accountExternalId, change, externalId, postExternalId: word(post), comment };
}

const hook: NonNullable<CommentWire['hook']> = {
  verify(headers, body, secret) {
    if (typeof secret !== 'string' || secret === '' || !(body instanceof Uint8Array)) return false;
    const sent = String(headers?.[SIGNATURE_HEADER] ?? '');
    const own = signatureOf(body, secret);
    // Every sign is compared, wherever the first wrong one stands.
    let apart = sent.length ^ own.length;
    for (let i = 0; i < own.length; i += 1) apart |= own.charCodeAt(i) ^ sent.charCodeAt(i);
    return apart === 0;
  },
  read(body) {
    const list = at(read({ status: 200, headers: {}, body }), 'notices');
    if (!Array.isArray(list) || list.length === 0) return null;
    const notices = list.map(noticeIn);
    return notices.includes(null) ? null : (notices as CommentNotice[]);
  },
};

const paged = (page: string | null): Record<string, string> => (page === null ? {} : { page });

function commentsWire(network: Network, rules: ChannelRules, host: string): CommentWire {
  const of = (account: WireAccount, path: string, more?: Record<string, string>) =>
    get(host, path, account.externalId, more);
  const act = (account: WireAccount, id: string, what: string, body: unknown): WireRequest =>
    send(host, `comments/${encodeURIComponent(id)}/${what}`, account.externalId, body);
  const comments: CommentWire = {
    list: {
      request: (account, post, under, page) =>
        of(account, 'comments', { post, ...(under === null ? {} : { under }), ...paged(page) }),
      read(r, _account, post, under) {
        const said = pageOf(r, 'comments', commentIn);
        const isAsked = (one: FoundComment) =>
          one.postExternalId === post && one.parentExternalId === under;
        return said.ok && !said.value.items.every(isAsked) ? UNCLEAR : said;
      },
    },
    one: {
      request: (account, comment) => of(account, `comments/${encodeURIComponent(comment)}`),
      read(r, _account, comment) {
        const said = bodyOf(r, 200);
        if (!said.ok) return said;
        const found = commentIn(at(said.value, 'comment'));
        return found === null || found.externalId !== comment ? UNCLEAR : value(found);
      },
    },
    answer: {
      request: (account, to, text) => act(account, to.comment, 'answers', { post: to.post, text }),
      read(r) {
        const said = bodyOf(r, 201);
        if (!said.ok) return said;
        const externalId = word(at(said.value, 'id'));
        return externalId === null
          ? UNCLEAR
          : value({ externalId, url: word(at(said.value, 'url')) });
      },
    },
    hide: (account, comment, hidden) => act(account, comment, 'hide', { hidden }),
  };
  if (rules.comments === 'inbox') comments.hook = hook;
  if (network !== 'linkedin') return comments;
  comments.notices = {
    request: (account, since, page) => of(account, 'notices', { since, ...paged(page) }),
    read(r, account) {
      return pageOf(r, 'notices', (x) =>
        noticeIn({
          accountExternalId: account.externalId,
          change: at(x, 'change'),
          externalId: at(x, 'id'),
          postExternalId: at(x, 'post'),
          comment: null,
        }),
      );
    },
  };
  comments.names = {
    request: (account, refs, page) =>
      of(account, 'names', { refs: JSON.stringify(refs), ...paged(page) }),
    read(r, refs) {
      return pageOf(r, 'names', (x) => {
        const ref = word(at(x, 'ref'));
        const name = word(at(x, 'name'));
        return ref === null || name === null || !refs.includes(ref) ? null : { ref, name };
      });
    },
  };
  return comments;
}

function figuresWire(
  network: Network,
  rules: ChannelRules,
  host: string,
): NonNullable<PostWire['figures']> {
  // LinkedIn leaves out what was never counted, and means 0 by it; the others do not say.
  const unsaid = network === 'linkedin' ? 0 : null;
  return {
    most: FIGURES_MOST,
    request: (account, ids) => get(host, 'figures', account.externalId, { ids: ids.join(',') }),
    read(r, ids) {
      const said = bodyOf(r, 200);
      if (!said.ok) return said;
      const posts = at(said.value, 'posts');
      if (!isBag(posts)) return UNCLEAR;
      const rows: FigureRow[] = [];
      for (const externalId of ids) {
        const row = at(posts, externalId);
        // Only a post that is missing was never counted.
        if (row !== undefined && !isBag(row)) return UNCLEAR;
        for (const figure of rules.figures) {
          const count = at(row, figure);
          if (count !== undefined && typeof count !== 'number') return UNCLEAR;
          rows.push({ externalId, figure, value: count ?? unsaid });
        }
      }
      return value(rows);
    },
  };
}

export function besideOf(network: Network, rules: ChannelRules, host: string): Beside {
  const beside: Beside = {
    granted: () => get(host, 'granted', null),
    readGranted(r) {
      const said = bodyOf(r, 200);
      if (!said.ok) return said;
      const list = at(said.value, 'granted');
      if (!Array.isArray(list) || !list.every((one) => word(one) !== null)) return UNCLEAR;
      return value(list as string[]);
    },
  };
  const postPath = (id: string) => `posts/${encodeURIComponent(id)}`;
  // Where the numbers of the account itself change what may be sent.
  if (network === 'x' || network === 'tiktok' || network === 'instagram') {
    beside.facts = (account) => get(host, 'facts', account.externalId);
    beside.readFacts = (r) => {
      const said = bodyOf(r, 200);
      if (!said.ok) return said;
      const facts = at(said.value, 'facts');
      if (!isBag(facts)) return UNCLEAR;
      return value({ ...NO_ACCOUNT_FACTS, ...(facts as Partial<AccountFacts>) });
    };
  }
  if (rules.edit === 'text') {
    beside.edit = (account, id, text) =>
      send(host, `${postPath(id)}/edit`, account.externalId, { text });
  }
  if (rules.remove === 'api') {
    beside.remove = (account, id) => ({
      ...get(host, postPath(id), account.externalId),
      method: 'DELETE',
    });
  }
  if (rules.comments !== 'none') beside.comments = commentsWire(network, rules, host);
  if (rules.figures.length > 0) beside.figures = figuresWire(network, rules, host);
  return beside;
}
