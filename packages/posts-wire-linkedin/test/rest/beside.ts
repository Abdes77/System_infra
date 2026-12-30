// Accounts, names, comments, notices and figures at the small LinkedIn (docs/research/posting-linkedin.md,
// from "accounts.list" on, and "Comments and names"). The pretended network gives two or three at a time by
// marks of its own; here they are gathered to the end, and LinkedIn's own page is cut out of the whole.
import { createHmac } from 'node:crypto';
import type { CommentNotice, FoundComment } from '@erp/posts';
import type { PretendedAccount } from '@erp/posts/stand-in';
import {
  badField,
  badPath,
  badQuery,
  badUrn,
  missing,
  no,
  noEntity,
  type Said,
  unknown,
} from './answers.ts';
import { type Asked, bodyOf, cut, idOf, isBag, listIn, only, wordIn, wordsIn } from './asked.ts';
import { commentWith, type Ids, numberOf } from './ids.ts';
import type { Posts } from './posts.ts';
import type { Bag, Turn } from './turn.ts';

const STATES = ['APPROVED', 'REJECTED', 'REQUESTED', 'REVOKED'];
const NOTICES = 'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS';
const ACTIONS: Readonly<Record<CommentNotice['change'], string | null>> = {
  added: 'COMMENT',
  edited: 'COMMENT_EDIT',
  removed: 'COMMENT_DELETE',
  hidden: null,
  shown: null,
};
/** By LinkedIn's name, the figure of the rule file. */
const COUNTS = {
  clickCount: 'clicks',
  commentCount: 'comments',
  impressionCount: 'shown',
  likeCount: 'reactions',
  shareCount: 'shares',
} as const;

/** All entries of a list of the network, page after page. The first question is the one that counts. */
function gathered<T>(turn: Turn, path: string, member: string, query: object): T[] {
  const all: T[] = [];
  for (let page: unknown = null; ; ) {
    const said = turn.act('GET', path, { ...query, ...(page === null ? {} : { page }) });
    all.push(...(said[member] as T[]));
    page = said.next;
    if (page === null) return all;
  }
}

export interface Beside {
  answer(turn: Turn, asked: Asked): Said | null;
  noticeOf(notice: CommentNotice): { headers: Record<string, string>; body: Uint8Array };
  /** The words of a comment, for the notice of it. */
  heard(notice: CommentNotice, text: string, ref: string): void;
}

export function besideOf(ids: Ids, posts: Posts, secret: string): Beside {
  const spoken = new Map<string, { text: string; ref: string }>();

  /** Who wrote, as LinkedIn names him: an account of ours is an organisation too. */
  const actorOf = (ref: string): string =>
    /^[0-9]+$/.test(ref) ? `urn:li:organization:${ref}` : ref;

  const roles = (turn: Turn, asked: Asked): Said => {
    only(asked, ['q'], ['role', 'state', 'start', 'count']);
    const [role, state] = [wordIn(asked, 'role'), wordIn(asked, 'state')];
    if (wordIn(asked, 'q') !== 'roleAssignee') throw badQuery();
    if (state !== null && !STATES.includes(state)) throw badQuery();
    const mine = gathered<{ id: string }>(turn, 'accounts', 'accounts', {});
    // Some have a second role, on a later page. The page's samples name the organisation in two ways.
    const rows = [
      ...mine.map(({ id }) => ({ id, role: 'ADMINISTRATOR', member: 'organizationTarget' })),
      ...mine
        .filter(({ id }) => id.endsWith('7'))
        .map(({ id }) => ({ id, role: 'CONTENT_ADMINISTRATOR', member: 'organization' })),
    ]
      .filter((one) => (role === null || one.role === role) && (state ?? 'APPROVED') === 'APPROVED')
      .map((one) => ({
        state: 'APPROVED',
        role: one.role,
        roleAssignee: 'urn:li:person:aB3dEf',
        [one.member]: `urn:li:organization:${one.id}`,
      }));
    return { status: 200, body: cut(asked, rows) };
  };

  /** Names of those who commented on posts of ours. */
  const namesOf = (turn: Turn, refs: readonly string[]): Map<string, string> => {
    const accounts = new Set(posts.all().map(({ account }) => account));
    if (refs.length === 0) return new Map();
    if (accounts.size === 0) turn.act('GET', 'accounts', {});
    const query = { refs: JSON.stringify(refs) };
    const found = [...accounts].flatMap((account) =>
      gathered<{ ref: string; name: string }>(turn, 'names', 'names', { account, ...query }),
    );
    return new Map(found.map(({ ref, name }) => [ref, name]));
  };

  /** "organizationsLookup usage doesn't require administrator access": it names any organisation. */
  const lookup = (turn: Turn, asked: Asked): Said => {
    only(asked, ['ids']);
    const numbers = wordsIn(asked, 'ids');
    if (numbers.length === 0 || !numbers.every((id) => /^[0-9]+$/.test(id))) throw badQuery();
    const mine = gathered<PretendedAccount & { id: string }>(turn, 'accounts', 'accounts', {});
    const names = new Map(mine.map(({ id, name }) => [id, name]));
    const others = numbers.filter((id) => !names.has(id));
    const refs = others.map((id) => `urn:li:organization:${id}`);
    const said = namesOf(turn, refs);
    for (const [i, id] of others.entries()) {
      const name = said.get(refs[i] ?? '');
      if (name !== undefined) names.set(id, name);
    }
    const results: Bag = {};
    const statuses: Bag = {};
    const errors: Bag = {};
    for (const id of numbers) {
      const name = names.get(id);
      statuses[id] = name === undefined ? 404 : 200;
      if (name === undefined) {
        errors[id] = { message: `Organization ${id} is inactive`, status: 404 };
        continue;
      }
      results[id] = {
        id: Number(id),
        localizedName: name,
        vanityName: `page${id}`,
        primaryOrganizationType: 'NONE',
        locations: [],
        name: {
          localized: { en_US: name },
          preferredLocale: { country: 'US', language: 'en' },
        },
      };
    }
    return { status: 200, body: { results, statuses, errors } };
  };

  const persons = (turn: Turn, asked: Asked): Said => {
    only(asked, ['ids']);
    const people = listIn(asked, 'ids').map((one) => (isBag(one) ? one.id : null));
    if (people.length === 0 || !people.every((id) => typeof id === 'string')) throw badQuery();
    const names = namesOf(
      turn,
      people.map((id) => `urn:li:person:${id}`),
    );
    const results: Bag = {};
    const statuses: Bag = {};
    const errors: Bag = {};
    for (const id of people) {
      const name = names.get(`urn:li:person:${id}`);
      const key = `(id:${id})`;
      statuses[key] = name === undefined ? 404 : 200;
      if (name === undefined) errors[key] = { message: 'Resource Not Found', status: 404 };
      else {
        const [localizedFirstName, ...last] = name.split(' ');
        const localizedLastName = last.join(' ');
        results[key] = {
          id,
          localizedFirstName,
          ...(localizedLastName === '' ? {} : { localizedLastName }),
        };
      }
    }
    return { status: 200, body: { results, statuses, errors } };
  };

  /** `object` is the thread that was asked for; the number in `id` ends the comment's own URN. */
  const commentShown = (found: FoundComment, object: string): Bag => {
    const { externalId, postExternalId, parentExternalId, authorRef, text, at } = found;
    const actor = actorOf(authorRef ?? '');
    const stamp = { actor, time: Date.parse(at) };
    const isPage = actor.startsWith('urn:li:organization:');
    return {
      actor,
      ...(isPage ? { agent: 'urn:li:person:aB3dEf' } : {}),
      commentUrn: ids.commentUrn(externalId, postExternalId),
      id: numberOf(externalId),
      object,
      created: { ...stamp, ...(isPage ? { impersonator: 'urn:li:person:aB3dEf' } : {}) },
      lastModified: stamp,
      message: { attributes: [], text },
      ...(parentExternalId === null
        ? {}
        : { parentComment: ids.commentUrn(parentExternalId, postExternalId) }),
    };
  };

  /** What an address of the social actions names: a post, or a comment in the thread of one. */
  const targetOf = (urn: string) => {
    const [, thread = urn, number] = /^urn:li:comment:\((.+),([0-9]+)\)$/.exec(urn) ?? [];
    const isThread = ['share', 'ugcPost', 'activity'].some((type) => idOf(thread, type) !== null);
    if (!isThread) throw badPath();
    const post = ids.postOf(thread);
    const kept = post === null ? undefined : posts.kept(post);
    if (kept === undefined || post === null) throw noEntity();
    const comment = number === undefined ? null : commentWith(number);
    if (number !== undefined && comment === null) throw noEntity();
    return { thread, post, comment, account: kept.account };
  };

  const commentsOf = (turn: Turn, asked: Asked, urn: string): Said => {
    only(asked, [], ['start', 'count']);
    // "{shareUrn|ugcPostUrn|commentUrn}": the list of an activity is not among them.
    if (idOf(urn, 'activity') !== null) throw badPath();
    const { thread, post, comment, account } = targetOf(urn);
    const query = { account, post, ...(comment === null ? {} : { under: comment }) };
    const all = gathered<FoundComment>(turn, 'comments', 'comments', query);
    // "If no comments or likes are available for a share, a request … returns 404 - Not Found."
    if (all.length === 0 && comment === null) throw no(404, 'Not Found');
    const page = cut(asked, all, 200);
    const elements = (page.elements as FoundComment[]).map((one) => commentShown(one, thread));
    return { status: 200, body: { ...page, elements } };
  };

  /**
   * Kinder than the page: it lists a share, a ugcPost and a comment here, and no page says whether an
   * `activity` is taken too (question `comment_one_activity`), which is all that a notice names.
   */
  const commentOf = (turn: Turn, asked: Asked, urn: string, number: string): Said => {
    only(asked, []);
    const { thread, post, comment: parent, account } = targetOf(urn);
    const comment = commentWith(number);
    if (comment === null) throw noEntity();
    const said = turn.act('GET', `comments/${comment}`, { account });
    const found = said.comment as FoundComment;
    const isUnder = parent === null || found.parentExternalId === parent;
    if (found.postExternalId !== post || !isUnder) throw noEntity();
    return { status: 200, body: commentShown(found, thread) };
  };

  const answered = (turn: Turn, asked: Asked, urn: string): Said => {
    only(asked, []);
    const { post, comment, account } = targetOf(urn);
    const { actor, object, parentComment, message, ...more } = bodyOf(asked);
    // The answer to a post itself is no part of what is built.
    if (comment === null) throw unknown('a new comment on a post');
    if (Object.keys(more).length > 0) {
      throw no(403, 'Unpermitted fields present in REQUEST_BODY');
    }
    const by = idOf(actor, 'organization');
    if (by === null) throw badUrn('actor', 'organization');
    if (object === undefined) throw missing('object');
    if (ids.postOf(String(object)) !== post) throw badField('object');
    if (parentComment !== urn) throw badField('parentComment');
    const text = isBag(message) ? message.text : undefined;
    if (typeof text !== 'string') throw missing('message.text');
    // Whoever acts for another page than the post's is no one there.
    if (by !== account) throw no(403, 'Not enough permissions', 'ACCESS_DENIED');
    const said = turn.act('POST', `comments/${comment}/answers`, { account }, { post, text });
    const id = String(said.id);
    const body = {
      actor,
      agent: 'urn:li:person:aB3dEf',
      commentUrn: ids.commentUrn(id, post),
      id: numberOf(id),
      object,
      message: { attributes: [], text },
    };
    return { status: 201, headers: { 'x-restli-id': numberOf(id) }, body };
  };

  const social = (turn: Turn, asked: Asked): Said => {
    const { method, keys } = asked;
    const [urn, what, number, ...rest] = keys;
    if (urn === undefined || what !== 'comments' || rest.length > 0) throw unknown('socialActions');
    turn.ask('GET', 'accounts', {});
    if (method === 'GET' && number === undefined) return commentsOf(turn, asked, urn);
    if (method === 'GET' && number !== undefined) return commentOf(turn, asked, urn, number);
    if (method === 'POST' && number === undefined) return answered(turn, asked, urn);
    throw unknown(`${method} socialActions`);
  };

  const notices = (turn: Turn, asked: Asked): Said => {
    only(asked, ['q', 'actions', 'organizationalEntity'], ['timeRange', 'start', 'count']);
    const account = idOf(wordIn(asked, 'organizationalEntity'), 'organization');
    const actions = wordsIn(asked, 'actions');
    if (wordIn(asked, 'q') !== 'criteria' || actions.length === 0) throw badQuery();
    if (account === null) throw badUrn('organizationalEntity', 'organization');
    const range = asked.query.get('timeRange');
    const from = isBag(range) ? range.start : '0';
    if (typeof from !== 'string' || !/^[0-9]{1,14}$/.test(from)) throw badQuery();
    type Note = { change: CommentNotice['change']; id: string; post: string };
    const since = new Date(Number(from)).toISOString();
    const all = gathered<Note>(turn, 'notices', 'notices', { account, since });
    const rows = all.flatMap((note) => {
      const isOurs = (spoken.get(note.id)?.ref ?? account) === account;
      const action = note.change === 'added' && isOurs ? 'ADMIN_COMMENT' : ACTIONS[note.change];
      return action !== null && actions.includes(action) ? [{ ...note, action }] : [];
    });
    const page = cut(asked, rows);
    const elements = (page.elements as typeof rows).map(({ id, post, action }, i) => {
      return {
        notificationId: 1_000 + page.paging.start + i,
        action,
        organizationalEntity: `urn:li:organization:${account}`,
        sourcePost: ids.threadOf(post),
        generatedActivity: ids.commentUrn(id, post),
        lastModifiedAt: turn.now,
      };
    });
    return { status: 200, body: { ...page, elements } };
  };

  const figures = (turn: Turn, asked: Asked): Said => {
    only(asked, ['q', 'organizationalEntity'], ['shares', 'ugcPosts']);
    const account = idOf(wordIn(asked, 'organizationalEntity'), 'organization');
    if (wordIn(asked, 'q') !== 'organizationalEntity') throw badQuery();
    if (account === null) throw badUrn('organizationalEntity', 'organization');
    const urns = (['share', 'ugcPost'] as const).flatMap((type) =>
      wordsIn(asked, `${type}s`).map((urn) => {
        if (idOf(urn, type) === null) throw badUrn(`${type}s`, type);
        return { type, urn, post: ids.postOf(urn) ?? 'none' };
      }),
    );
    if (urns.length === 0) throw unknown('the figures of a whole page');
    const names = urns.map(({ post }) => post).join(',');
    const said = turn.act('GET', 'figures', { account, ids: names }).posts as Record<string, Bag>;
    // "Shares with no actions or impressions are not included in the list of elements."
    const elements = urns.flatMap(({ type, urn, post }) => {
      const kept = said[post];
      if (kept === undefined) return [];
      const counts = Object.entries(COUNTS).map(([name, figure]) => [name, kept[figure] ?? 0]);
      const { reached } = kept;
      const totalShareStatistics = {
        ...Object.fromEntries(counts),
        engagement: 0.05,
        // Left out in the samples for single posts.
        ...(reached === undefined ? {} : { uniqueImpressionsCount: reached }),
      };
      const organizationalEntity = `urn:li:organization:${account}`;
      return [{ organizationalEntity, [type]: urn, totalShareStatistics }];
    });
    return { status: 200, body: { elements, paging: { start: 0, count: 10, links: [] } } };
  };

  const ROUTES: Readonly<Record<string, (turn: Turn, asked: Asked) => Said>> = {
    organizationAcls: roles,
    organizationsLookup: lookup,
    people: persons,
    organizationalEntityNotifications: notices,
    organizationalEntityShareStatistics: figures,
  };
  return {
    answer(turn, asked) {
      if (asked.resource === 'socialActions') return social(turn, asked);
      const route = Object.hasOwn(ROUTES, asked.resource) ? ROUTES[asked.resource] : undefined;
      if (route === undefined) return null;
      if (asked.method !== 'GET' || asked.keys.length > 0) throw unknown(asked.resource);
      return route(turn, asked);
    },
    heard(notice, text, ref) {
      spoken.set(notice.externalId, { text, ref });
    },
    noticeOf({ change, externalId, postExternalId, accountExternalId }) {
      const action = ACTIONS[change];
      const post = postExternalId === null ? undefined : posts.kept(postExternalId);
      if (action === null || post === undefined)
        throw new TypeError('LinkedIn sends no such notice');
      const thread = ids.threadOf(post.id);
      const { text, ref } = spoken.get(externalId) ?? { text: '', ref: accountExternalId };
      // The two ways of the page's sample to write one comment, the blank after the comma in both.
      const number = numberOf(externalId);
      const notification = {
        notificationId: 1_000,
        action,
        organizationalEntity: `urn:li:organization:${accountExternalId}`,
        subscriber: 'urn:li:person:aB3dEf',
        sourcePost: thread,
        generatedActivity: `urn:li:comment:(${thread.replace('urn:li:', '')}, ${number})`,
        decoratedGeneratedActivity: {
          comment: {
            entity: `urn:li:comment:(${thread}, ${number})`,
            owner: actorOf(ref),
            object: thread,
            text,
          },
        },
        decoratedSourcePost: {
          entity: ids.postUrn(post.id),
          owner: `urn:li:organization:${post.account}`,
          text: post.text,
        },
        lastModifiedAt: Date.parse(post.at),
      };
      const told = JSON.stringify({ type: NOTICES, notifications: [notification] });
      const signature = createHmac('sha256', secret).update(`hmacsha256=${told}`).digest('hex');
      return {
        headers: { 'content-type': 'application/json', 'x-li-signature': signature },
        body: new TextEncoder().encode(told),
      };
    },
  };
}
