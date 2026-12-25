// What stands beside the sending: comments, figures, removing, what an account may do. Short forms again, to
// see whether the types carry them; the wires are packages of their own.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { NO_ACCOUNT_FACTS } from '../../src/limits.ts';
import type { FigureKey } from '../../src/rules.ts';
import type {
  CommentNotice,
  CommentWire,
  FoundComment,
  PostWire,
  WireResponse,
} from '../../src/wire.ts';
import { at, get, plainError, read, send, unclear, value, word } from './frame.ts';

const G = 'https://graph.facebook.com/v27.0';
const L = 'https://api.linkedin.com/rest';
const list = (x: unknown): readonly unknown[] | null => (Array.isArray(x) ? x : null);

const VERBS: Readonly<Record<string, CommentNotice['change']>> = {
  add: 'added',
  edited: 'edited',
  remove: 'removed',
  hide: 'hidden',
  unhide: 'shown',
};
const seconds = (x: unknown) => (typeof x === 'number' ? new Date(x * 1_000).toISOString() : null);

/** `sent` is there for what has no reader: a removal that is not said to have worked is not known. */
const metaError: PostWire['errorOf'] = (r, sent) => {
  const error = plainError(r, (body) =>
    at(body, 'error', 'code') === undefined ? null : 'not_taken',
  );
  if (error !== null || sent === undefined) return error;
  return at(read(r), 'success') === true ? null : unclear.error;
};

type Beside = Pick<PostWire, 'errorOf' | 'remove' | 'figures'> & { comments: CommentWire };
export const metaBeside: Beside = {
  errorOf: metaError,
  remove: (account, id) => ({ ...get(`${G}/${id}`, account.externalId), method: 'DELETE' }),
  figures: {
    most: 50,
    request: (account, ids) =>
      get(
        `${G}/?ids=${ids.join(',')}&fields=insights.metric(post_media_view,post_clicks)`,
        account.externalId,
      ),
    read(r, ids) {
      const error = metaError(r);
      if (error) return { ok: false, error };
      const body = read(r);
      if (typeof body !== 'object' || body === null) return unclear;
      const names = { post_media_view: 'shown', post_clicks: 'clicks' } as const;
      return value(
        ids.flatMap((externalId) => {
          const rows = list(at(body, externalId, 'insights', 'data')) ?? [];
          return Object.entries(names).map(([name, figure]) => {
            const row = rows.find((one) => at(one, 'name') === name);
            const said = at(row, 'values', 0, 'value');
            return { externalId, figure, value: typeof said === 'number' ? said : null };
          });
        }),
      );
    },
  },
  comments: {
    hook: {
      verify(headers, body, secret) {
        const sent = Buffer.from(headers['x-hub-signature-256'] ?? '');
        const own = Buffer.from(
          `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
        );
        return secret !== '' && sent.length === own.length && timingSafeEqual(sent, own);
      },
      read(body) {
        const told = read({ status: 200, headers: {}, body });
        const notices = (list(at(told, 'entry')) ?? []).flatMap((entry) =>
          (list(at(entry, 'changes')) ?? []).flatMap((one): CommentNotice[] => {
            const v = at(one, 'value');
            const verb = word(at(v, 'verb')) ?? '';
            const accountExternalId = word(at(entry, 'id'));
            const externalId = word(at(v, 'comment_id'));
            if (at(v, 'item') !== 'comment' || !Object.hasOwn(VERBS, verb)) return [];
            if (accountExternalId === null || externalId === null) return [];
            const postExternalId = word(at(v, 'post_id'));
            const parent = word(at(v, 'parent_id'));
            const text = word(at(v, 'message'));
            const when = seconds(at(v, 'created_time'));
            const authorRef = word(at(v, 'from', 'id'));
            const isWhole = postExternalId !== null && text !== null && when !== null;
            const comment: FoundComment | null = isWhole
              ? {
                  externalId,
                  postExternalId,
                  // Under the post itself it names the post.
                  parentExternalId: parent === postExternalId ? null : parent,
                  authorRef,
                  authorName: word(at(v, 'from', 'name')),
                  text,
                  at: when,
                  own: authorRef === accountExternalId,
                  hidden: null,
                }
              : null;
            const change = VERBS[verb] as CommentNotice['change'];
            return [{ accountExternalId, change, externalId, postExternalId, comment }];
          }),
        );
        return notices.length === 0 ? null : notices;
      },
    },
    answer: {
      request: (account, to, text) =>
        send(`${G}/${to.comment}/comments`, { message: text }, account.externalId),
      read(r) {
        const error = metaError(r);
        if (error) return { ok: false, error };
        const id = word(at(read(r), 'id'));
        return id === null ? unclear : value({ externalId: id, url: null });
      },
    },
    hide: (account, comment, hidden) =>
      send(`${G}/${comment}`, { is_hidden: hidden }, account.externalId),
    fields: {
      request: (account) => get(`${G}/${account.externalId}/subscribed_apps`, account.externalId),
      read(r, appId, account) {
        const error = metaError(r);
        if (error) return { ok: false, error };
        const body = read(r);
        const apps = list(at(body, 'data'))?.map((one) => ({
          id: word(at(one, 'id')),
          fields: list(at(one, 'subscribed_fields'))?.map(word) ?? null,
        }));
        if (apps === undefined) return unclear;
        const ours = apps.filter((one) => one.id === appId);
        const isOurs = ours.length > 0;
        // Ours may be on the next page, or be the one without an id.
        const isWhole =
          at(body, 'paging', 'next') === undefined && apps.every((one) => one.id !== null);
        if (!isOurs && !isWhole) return unclear;
        // Meta's guide shows the id of the Page where its reference has that of the app.
        const own = [account.externalId, account.parentExternalId];
        const those = isOurs ? ours : apps.filter(({ id }) => id !== null && own.includes(id));
        const names = new Set<string>();
        for (const { fields } of those) {
          if (fields === null || (!isOurs && fields.length === 0)) return unclear;
          for (const name of fields) {
            if (name === null) return unclear;
            names.add(name);
          }
        }
        return value([...names]);
      },
      write: (account, fields) =>
        send(
          `${G}/${account.externalId}/subscribed_apps`,
          { subscribed_fields: fields },
          account.externalId,
        ),
    },
  },
};

const linkedinError = (r: WireResponse) =>
  plainError(r, (body) => (at(body, 'message') === undefined ? null : 'not_taken'));
const PERSON = 'urn:li:person:';
const PAGE = 'urn:li:organization:';
/** Persons and organisations stand in two collections, so the names come in up to two steps. */
const stepsOf = (refs: readonly string[]) =>
  [
    { at: 'people', refs: refs.filter((ref) => ref.startsWith(PERSON)) },
    { at: 'organizationsLookup', refs: refs.filter((ref) => ref.startsWith(PAGE)) },
  ].filter((step) => step.refs.length > 0);
const idOf = (ref: string) => ref.slice(ref.lastIndexOf(':') + 1);

function commentIn(x: unknown, post: string, account: string): FoundComment | null {
  const externalId = word(at(x, 'commentUrn'));
  const text = word(at(x, 'message', 'text'));
  const authorRef = word(at(x, 'actor'));
  const when = at(x, 'created', 'time');
  if (externalId === null || text === null || typeof when !== 'number') return null;
  return {
    externalId,
    postExternalId: post,
    parentExternalId: word(at(x, 'parentComment')),
    authorRef,
    authorName: null,
    text,
    at: new Date(when).toISOString(),
    own: authorRef === `${PAGE}${account}`,
    hidden: null,
  };
}

const TOTALS: readonly [FigureKey, string][] = [
  ['shown', 'impressionCount'],
  ['reached', 'uniqueImpressionsCount'],
  ['clicks', 'clickCount'],
  ['reactions', 'likeCount'],
  ['comments', 'commentCount'],
  ['shares', 'shareCount'],
];

type LinkedinBeside = Required<Pick<PostWire, 'figures'>> & {
  comments: Required<Pick<CommentWire, 'list' | 'notices' | 'names'>>;
};
export const linkedinBeside: LinkedinBeside = {
  figures: {
    most: 20,
    request: (account, ids) =>
      get(
        `${L}/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${encodeURIComponent(PAGE + account.externalId)}&shares=List(${ids.map(encodeURIComponent).join(',')})`,
        account.externalId,
      ),
    read(r, ids) {
      const error = linkedinError(r);
      if (error) return { ok: false, error };
      const rows = list(at(read(r), 'elements'));
      if (rows === null) return unclear;
      return value(
        ids.flatMap((externalId) => {
          const row = rows.find((one) => at(one, 'share') === externalId);
          return TOTALS.map(([figure, name]) => {
            const said = at(row, 'totalShareStatistics', name);
            // Its page: a post that is missing has none. A number missing in a row is not given.
            const count = typeof said === 'number' ? said : null;
            return { externalId, figure, value: row === undefined ? 0 : count };
          });
        }),
      );
    },
  },
  comments: {
    list: {
      request: (account, post, under, page) =>
        get(
          `${L}/socialActions/${encodeURIComponent(under ?? post)}/comments?start=${page ?? 0}&count=10`,
          account.externalId,
        ),
      read(r, account, post, _under, page) {
        const error = linkedinError(r);
        if (error) return { ok: false, error };
        const rows = list(at(read(r), 'elements'));
        const items = rows?.map((one) => commentIn(one, post, account.externalId));
        if (!items || items.includes(null)) return unclear;
        const next = items.length < 10 ? null : `${Number(page ?? 0) + items.length}`;
        return value({ items: items as FoundComment[], next });
      },
    },
    notices: {
      request: (account, since, page) =>
        get(
          `${L}/organizationalEntityNotifications?q=criteria&actions=List(COMMENT,COMMENT_EDIT,COMMENT_DELETE)&organizationalEntity=${encodeURIComponent(PAGE + account.externalId)}&timeRange=(start:${Date.parse(since)})&start=${page ?? 0}`,
          account.externalId,
        ),
      read(r, account) {
        const error = linkedinError(r);
        if (error) return { ok: false, error };
        const rows = list(at(read(r), 'elements'));
        if (rows === null) return unclear;
        const changes: Record<string, CommentNotice['change']> = {
          COMMENT: 'added',
          COMMENT_EDIT: 'edited',
          COMMENT_DELETE: 'removed',
        };
        const items = rows.flatMap((one): CommentNotice[] => {
          const change = changes[word(at(one, 'action')) ?? ''];
          const externalId = word(at(one, 'generatedActivity'));
          if (change === undefined || externalId === null) return [];
          const postExternalId = word(at(one, 'sourcePost'));
          const { externalId: accountExternalId } = account;
          // It names the comment only.
          return [{ accountExternalId, change, externalId, postExternalId, comment: null }];
        });
        return value({ items, next: null });
      },
    },
    names: {
      request(account, refs, page) {
        const step = stepsOf(refs)[Number(page ?? 0)];
        if (step === undefined) throw new TypeError('nobody to ask for');
        return get(
          `${L}/${step.at}?ids=List(${step.refs.map(idOf).join(',')})`,
          account.externalId,
        );
      },
      read(r, refs, page) {
        const error = linkedinError(r);
        if (error) return { ok: false, error };
        const steps = stepsOf(refs);
        const here = Number(page ?? 0);
        const found = at(read(r), 'results');
        if (typeof found !== 'object' || found === null) return unclear;
        const items = (steps[here]?.refs ?? []).flatMap((ref) => {
          const one = at(found, idOf(ref));
          const first = word(at(one, 'localizedFirstName'));
          const last = word(at(one, 'localizedLastName'));
          const name = word(at(one, 'localizedName')) ?? word([first, last].join(' ').trim());
          return name === null ? [] : [{ ref, name }];
        });
        return value({ items, next: here + 1 < steps.length ? `${here + 1}` : null });
      },
    },
  },
};

export const tiktokFacts: Required<Pick<PostWire, 'facts' | 'readFacts'>> = {
  facts: (account) =>
    send('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {}, account.externalId),
  readFacts(r) {
    const error = plainError(r, () => null);
    if (error) return { ok: false, error };
    const body = at(read(r), 'data');
    const levels = list(at(body, 'privacy_level_options'));
    const longest = at(body, 'max_video_post_duration_sec');
    if (levels === null) return unclear;
    const isOff = at(body, 'comment_disabled') === true;
    return value({
      ...NO_ACCOUNT_FACTS,
      videoSecondsTo: typeof longest === 'number' ? longest : null,
      options: {
        visibility: levels.flatMap((one) => word(one) ?? []),
        ...(isOff ? { comment: ['off'] } : {}),
      },
    });
  },
};
