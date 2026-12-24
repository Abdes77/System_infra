// The wire of a pretended network: real enough for a sender (drafts, uploads in parts, waiting, looks by
// pages), in a JSON form of its own. Readers keep three rules: `errorOf` is asked first; only the statuses
// and states named here are believed; everything else is `unclear`. They never throw.
import type { AccountFacts } from '../doc.ts';
import { NO_ACCOUNT_FACTS } from '../limits.ts';
import { rulesOf } from '../rules/index.ts';
import type { ChannelRules, Network } from '../rules.ts';
import { instantOf, msOf } from '../time.ts';
import type {
  FoundAccount,
  LookAnswer,
  LookPost,
  PostWire,
  Prepared,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireError,
  WireErrorClass,
  WireRequest,
  WireResponse,
  WireWait,
} from '../wire.ts';
import {
  type FileNumbers,
  filesWay,
  formOfKinds,
  hostOf,
  lastPartPublishes,
  needsDraft,
  type PostBody,
  partSize,
  uploadHostOf,
} from './form.ts';

const value = <T>(x: T): WireAnswer<T> => ({ ok: true, value: x });
const wrong = (kind: WireErrorClass, code: string, retryAfterMs: number | null = null) => ({
  class: kind,
  code,
  retryAfterMs,
});
const UNCLEAR: { ok: false; error: WireError } = {
  ok: false,
  error: wrong('unclear', 'unreadable'),
};

/** The body as JSON, or null when it is none. */
function read(r: WireResponse): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.body));
  } catch {
    return null;
  }
}
const at = (x: unknown, key: string): unknown =>
  typeof x === 'object' && x !== null && Object.hasOwn(x, key)
    ? (x as Record<string, unknown>)[key]
    : undefined;
const word = (x: unknown): string | null => (typeof x === 'string' && x !== '' ? x : null);

const CLASSES: Readonly<Record<number, WireErrorClass>> = {
  400: 'refused',
  401: 'sign_in',
  403: 'refused',
  404: 'not_found',
  429: 'later',
};
/** A 4xx counts only with a code of the network in its body: a page of something between us says nothing. */
function errorOf(r: WireResponse): WireError | null {
  if (r.status >= 200 && r.status < 300) return null;
  const code = word(at(read(r), 'refused'));
  const kind = Object.hasOwn(CLASSES, r.status) ? CLASSES[r.status] : undefined;
  if (kind === undefined || code === null || !/^[a-z][a-z0-9_]{0,39}$/.test(code)) {
    return UNCLEAR.error;
  }
  const wait = /^[0-9]{1,6}$/.exec(r.headers['retry-after'] ?? '');
  return wrong(kind, code, kind === 'later' && wait ? Number(wait[0]) * 1_000 : null);
}
/** The body of an answer with exactly this status, or the error. */
function bodyOf(r: WireResponse, status: number): WireAnswer<unknown> {
  const error = errorOf(r);
  if (error) return { ok: false, error };
  const body = r.status === status ? read(r) : null;
  return body === null ? UNCLEAR : value(body);
}

const inTime = (x: unknown): string | null => {
  try {
    return instantOf(msOf(x as string));
  } catch {
    return null;
  }
};

/** What has to be done before the post can go out; null: nothing more. */
type Step =
  | { do: 'file'; i: number }
  | { do: 'part'; i: number; from: number; to: number }
  | { do: 'file_ready'; i: number }
  | { do: 'draft' }
  | { do: 'draft_ready' };

const WAIT: WireWait = { kind: 'wait', ms: 60_000, most: 30 };
const BACK = 120_000;

const kindsOf = (t: SendPlan) => t.media.map((one) => one.kind);
/** A mixture has no form; it goes the way of a row, and the network refuses it. */
const formFor = (t: SendPlan) => formOfKinds(kindsOf(t)) ?? 'pictures';

function partOf(m: SendMedia, i: number, done: Prepared, rules: ChannelRules): Step | null {
  const from = Number(done.values[`sent.${i}`] ?? 0);
  if (from >= m.bytes) return null;
  const parts = m.kind === 'video' ? (rules.video?.parts ?? null) : null;
  const size = partSize(m.bytes, parts) ?? m.bytes;
  const isRest = parts?.rest === 'in_last' && m.bytes - from < 2 * size;
  return { do: 'part', i, from, to: isRest ? m.bytes : Math.min(m.bytes, from + size) };
}

function nextStep(t: SendPlan, done: Prepared, rules: ChannelRules): Step | null {
  const way = filesWay(rules, kindsOf(t));
  const isLastOurs = lastPartPublishes(rules.network);
  if (way === 'apart') {
    for (const [i, m] of t.media.entries()) {
      if (done.values[`file.${i}`] === undefined) return { do: 'file', i };
      const part = done.addresses[`file.${i}`] === undefined ? null : partOf(m, i, done, rules);
      if (part !== null) return part;
      if (m.kind === 'video' && done.values[`ready.${i}`] === undefined) {
        return { do: 'file_ready', i };
      }
    }
  }
  if (!needsDraft(rules, formFor(t))) return null;
  if (done.draftId === null) return { do: 'draft' };
  const [m] = t.media;
  if (way === 'with_draft' && m !== undefined) {
    const part = partOf(m, 0, done, rules);
    const isLast = part?.do === 'part' && part.to === m.bytes;
    if (part !== null && !(isLast && isLastOurs)) return part;
  }
  return isLastOurs || done.values.ready !== undefined ? null : { do: 'draft_ready' };
}

/** The wire of `createPretendedNetwork(rulesOf(network))`. */
export function pretendedWire(network: Network): PostWire {
  const rules = rulesOf(network);
  const host = hostOf(network);

  const get = (
    path: string,
    account: string | null,
    more: Readonly<Record<string, string>> = {},
  ): WireRequest => {
    const query = new URLSearchParams({ ...(account === null ? {} : { account }), ...more });
    return {
      method: 'GET',
      url: `https://${host}/${path}${query.size === 0 ? '' : `?${query}`}`,
      headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
      secrets: ['oauthAccessToken'],
    };
  };
  const send = (path: string, t: SendPlan, body?: unknown): WireRequest => {
    const r: WireRequest = { ...get(path, t.account.externalId), method: 'POST' };
    if (body === undefined) return r;
    return {
      ...r,
      headers: { ...r.headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      // A long text can weigh more than the 262 144 bytes a request may have unasked.
      maxRequestBytes: 6_291_456,
    };
  };

  const numbersOf = (m: SendMedia): FileNumbers => ({
    name: m.mediaId,
    kind: m.kind,
    format: m.format,
    codec: m.codec ?? null,
    width: m.width,
    height: m.height,
    bytes: m.bytes,
    seconds: m.seconds,
    alt: m.alt,
    ai: rules.aiMark[m.kind] === 'field' ? m.ai : null,
    url: (m.kind === 'picture' ? rules.pictures : rules.video)?.by === 'address' ? m.url : null,
  });
  const postOf = (t: SendPlan, done: Prepared): PostBody => {
    const isApart = filesWay(rules, kindsOf(t)) === 'apart';
    return {
      text: t.text,
      title: t.title,
      link: t.link === null ? null : { url: t.link.url, title: t.link.title },
      options: t.options,
      files: isApart ? [] : t.media.map(numbersOf),
      ids: isApart ? t.media.map((_, i) => done.values[`file.${i}`] ?? '') : [],
    };
  };
  const uploadOf = (
    t: SendPlan,
    done: Prepared,
    { i, from, to }: Extract<Step, { do: 'part' }>,
  ): WireRequest => {
    const m = t.media[i];
    const key = `file.${i}`;
    const url = done.addresses[key];
    if (m === undefined || url === undefined) throw new TypeError(`no address for ${key}`);
    return {
      method: 'PUT',
      url,
      headers: { 'content-range': `bytes ${from}-${to - 1}/${m.bytes}` },
      bodyOf: { mediaId: m.mediaId, from, to },
      secrets: [],
      maxRequestBytes: 6_291_456,
      uploadOf: key,
    };
  };
  const draftOf = (t: SendPlan, done: Prepared): string | null =>
    needsDraft(rules, formFor(t)) ? done.draftId : null;
  const keep = (done: Prepared, more: Partial<Omit<Prepared, 'kind'>>): WireAnswer<Prepared> =>
    value({
      ...done,
      ...more,
      values: { ...done.values, ...more.values },
      addresses: { ...done.addresses, ...more.addresses },
    });

  /** What a file or a draft that was made is told as. */
  const readMade = (r: WireResponse, isUploaded: boolean) => {
    const said = bodyOf(r, 201);
    if (!said.ok) return said;
    const id = word(at(said.value, 'id'));
    const until = inTime(at(said.value, 'kept_until'));
    const address = word(at(said.value, 'address'));
    if (id === null || until === null || isUploaded !== (address !== null)) return UNCLEAR;
    return value({ id, until, address });
  };

  const readPost = (x: unknown, t: SendPlan): LookPost | null => {
    const externalId = word(at(x, 'id'));
    const said = at(x, 'state');
    const text = at(x, 'text');
    const links = at(x, 'links');
    if (externalId === null || (said !== 'public' && said !== 'working')) return null;
    const inText = Array.isArray(links) ? links.map(word).filter((one) => one !== null) : [];
    const { linkCode } = t;
    const ours = linkCode === null ? undefined : inText.find((one) => one.includes(linkCode));
    const app = word(at(x, 'app'));
    return {
      externalId,
      state: said,
      url: word(at(x, 'url')),
      text: typeof text === 'string' ? text : null,
      link: word(at(x, 'link')) ?? ours ?? inText[0] ?? null,
      at: inTime(at(x, 'at')),
      // `appId` came later than the first callers, who leave it out.
      ours: app === null || (t.appId ?? null) === null ? null : app === t.appId,
    };
  };

  return {
    network,
    hosts: [host],
    uploadHosts: [uploadHostOf(network)],
    accounts: (page) => get('accounts', null, page === null ? {} : { page }),
    readAccounts(r) {
      const said = bodyOf(r, 200);
      if (!said.ok) return said;
      const list = at(said.value, 'accounts');
      const next = at(said.value, 'next');
      if (!Array.isArray(list) || (next !== null && word(next) === null)) return UNCLEAR;
      const items: FoundAccount[] = [];
      for (const one of list) {
        const externalId = word(at(one, 'id'));
        const facts = at(one, 'facts');
        if (externalId === null || typeof facts !== 'object') return UNCLEAR;
        items.push({
          network,
          externalId,
          parentExternalId: word(at(one, 'parent')),
          name: word(at(one, 'name')) ?? '',
          detail: null,
          blocked: null,
          facts: { ...NO_ACCOUNT_FACTS, ...(facts as Partial<AccountFacts>) },
        });
      }
      return value({ items, next: word(next) });
    },

    prepare(t, done) {
      const step = nextStep(t, done, rules);
      const me = t.account.externalId;
      switch (step?.do) {
        case undefined:
          return null;
        case 'file':
          return send('files', t, numbersOf(t.media[step.i] as SendMedia));
        case 'part':
          return uploadOf(t, done, step);
        case 'file_ready':
          return get(`files/${done.values[`file.${step.i}`]}/ready`, me);
        case 'draft':
          return send('drafts', t, postOf(t, done));
        case 'draft_ready':
          return get(`drafts/${done.draftId}/ready`, me);
      }
    },
    readPrepare(r, t, done): WireAnswer<Prepared | WireWait> {
      const step = nextStep(t, done, rules);
      if (step === null) return UNCLEAR;
      if (step.do === 'file' || step.do === 'draft') {
        const way = filesWay(rules, kindsOf(t));
        const i = step.do === 'file' ? step.i : 0;
        const isFetched = step.do === 'file' && numbersOf(t.media[i] as SendMedia).url !== null;
        const made = readMade(r, step.do === 'file' ? !isFetched : way === 'with_draft');
        if (!made.ok) return made;
        const { id, until, address } = made.value;
        const addresses: Record<string, string> =
          address === null ? {} : { [`file.${i}`]: address };
        if (step.do === 'draft') return keep(done, { draftId: id, addresses, keptUntil: until });
        // The oldest file goes first.
        const keptUntil = done.keptUntil ?? until;
        return keep(done, { values: { [`file.${i}`]: id }, addresses, keptUntil });
      }
      const said = bodyOf(r, 200);
      if (!said.ok) return said;
      if (step.do === 'part') {
        const received = at(said.value, 'received');
        const size = t.media[step.i]?.bytes ?? 0;
        const isFit =
          typeof received === 'number' &&
          Number.isSafeInteger(received) &&
          received >= step.to &&
          received <= size;
        return isFit ? keep(done, { values: { [`sent.${step.i}`]: `${received}` } }) : UNCLEAR;
      }
      const state = at(said.value, 'state');
      if (state === 'working') return value(WAIT);
      if (state !== 'ready') return UNCLEAR;
      return keep(done, {
        values: { [step.do === 'file_ready' ? `ready.${step.i}` : 'ready']: '1' },
      });
    },

    publish(t, done, key) {
      const form = formFor(t);
      if (lastPartPublishes(network)) {
        const [m] = t.media;
        const part = m === undefined ? null : partOf(m, 0, done, rules);
        if (part?.do !== 'part') throw new TypeError('no part is left that could publish');
        return uploadOf(t, done, part);
      }
      if (needsDraft(rules, form)) {
        if (done.draftId === null) throw new TypeError('no draft to publish');
        return send(`drafts/${done.draftId}/publish`, t);
      }
      const r = send('posts', t, postOf(t, done));
      if (rules.once[form] !== 'keyed') return r;
      return { ...r, headers: { ...r.headers, 'idempotency-key': key } };
    },
    readPublish(r) {
      const said = bodyOf(r, r.status === 202 ? 202 : 201);
      if (!said.ok) return said;
      const id = at(said.value, 'id');
      const state = at(said.value, 'state');
      if (r.status === 202 && state === 'working' && (id === null || word(id) !== null)) {
        return value({ state: 'accepted', externalId: word(id) });
      }
      const externalId = word(id);
      if (r.status !== 201 || state !== 'public' || externalId === null) return UNCLEAR;
      return value({ state: 'published', externalId, url: word(at(said.value, 'url')) });
    },

    look(t, done, step) {
      const me = t.account.externalId;
      const draft = draftOf(t, done);
      if (draft !== null) return get(`drafts/${draft}`, me);
      if (t.externalId !== null) return get(`posts/${encodeURIComponent(t.externalId)}`, me);
      const since = instantOf(msOf(t.sentAt ?? t.now) - BACK);
      return get('posts', me, step === null ? { since } : { since, before: step });
    },
    readLook(r, t, done): WireAnswer<LookAnswer> {
      const said = bodyOf(r, 200);
      const isDraft = draftOf(t, done) !== null;
      if (!said.ok) {
        const { code, class: kind } = said.error;
        const isGone = isDraft && kind === 'not_found' && code === 'draft_gone';
        return isGone ? value({ state: 'draft_gone' }) : said;
      }
      if (isDraft || t.externalId !== null) {
        const externalId = word(at(said.value, 'id'));
        switch (at(said.value, 'state')) {
          case 'public':
            if (!isDraft && externalId !== t.externalId) return UNCLEAR;
            return value({ state: 'published', externalId, url: word(at(said.value, 'url')) });
          case 'ready':
            return isDraft ? value({ state: 'not_public' }) : UNCLEAR;
          case 'working':
          case 'uploading':
            return value({ state: 'not_yet' });
          default:
            return UNCLEAR;
        }
      }
      const list = at(said.value, 'posts');
      const next = at(said.value, 'next');
      if (!Array.isArray(list) || (next !== null && word(next) === null)) return UNCLEAR;
      const posts = list.map((one) => readPost(one, t));
      if (posts.some((one) => one === null)) return UNCLEAR;
      return value({
        state: 'candidates',
        posts: posts.filter((one) => one !== null),
        next: word(next),
      });
    },

    accountOf(r) {
      let named: string[];
      try {
        named = new URL(r.url).searchParams.getAll('account');
      } catch {
        named = [];
      }
      const all = new Set([...named, ...(r.account === undefined ? [] : [r.account])]);
      if (all.size > 1) throw new TypeError('the request names two accounts');
      return [...all][0] ?? null;
    },
    errorOf: (r) => errorOf(r),
  };
}
