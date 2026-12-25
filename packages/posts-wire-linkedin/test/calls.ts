// Every request the wire writes, in every form and step, each made through the wire itself with ids that come
// in from outside. `whole.test.ts` fails for a member of the wire that nobody listed here.
import {
  NO_ACCOUNT_FACTS,
  type Prepared,
  type SendMedia,
  type SendPlan,
  type WireAccount,
  type WireAnswer,
  type WireRequest,
  type WireResponse,
  type WireWait,
} from '@erp/posts';
import { mediaOf, planOf } from '../../posts/test/walk/run.ts';
import { linkedin } from '../src/index.ts';
import type { RequestKey } from './recorded/keys.ts';

/** What a caller hands in. `image` and `video` begin the URN of each file, a number ends it. */
export interface Args {
  account: string;
  share: string;
  ugcPost: string;
  comment: string;
  image: string;
  video: string;
  text: string;
}

/** Ours: the ids of the recorded answers, so that those can answer these requests. */
export const OURS: Args = {
  account: '1000001',
  share: 'urn:li:share:7000000000000000001',
  ugcPost: 'urn:li:ugcPost:7000000000000000004',
  comment: 'urn:li:comment:(urn:li:activity:7000000000000000002,7000000000000000003)',
  image: 'urn:li:image:EXAMPLE',
  video: 'urn:li:video:EXAMPLE',
  text: 'Example text (one) {{secret:clientId}} #MyTestTag',
};

export interface Call {
  name: string;
  /** Its heading on the research page and its folder of recorded answers. */
  key: RequestKey;
  /** Where the wire has the builder. */
  member: string;
  build(args: Args): WireRequest;
  /** The reader of the answer to `build(OURS)`. */
  read(r: WireResponse): WireAnswer<unknown>;
  /** The request that follows from what `read` said; null when none does. */
  after?(value: unknown): WireRequest | null;
}

const { comments, facts, readFacts, edit, remove, figures } = linkedin as Required<typeof linkedin>;
const { list, notices, one, answer, names } = comments as Required<typeof comments>;

const accountOf = ({ account }: Args): WireAccount => ({
  externalId: account,
  parentExternalId: null,
  facts: NO_ACCOUNT_FACTS,
});
const US = accountOf(OURS);

/** The next page, where the answer names one. */
const page = (ask: (next: string) => WireRequest) => (value: unknown) => {
  const { next } = value as { next: string | null };
  return next === null ? null : ask(next);
};

const listed = (name: string, key: RequestKey, from: string | null): Call => ({
  name,
  key,
  member: 'accounts',
  build: () => linkedin.accounts(from),
  read: (r) => linkedin.readAccounts(r, from),
  after: page((next) => linkedin.accounts(next)),
});

const DONE: Prepared = {
  kind: 'prepared',
  values: {},
  draftId: null,
  addresses: {},
  keptUntil: null,
};
const range = (count: number) => Array.from({ length: count }, (_, i) => i);
const picture = (i: number): SendMedia => mediaOf({ mediaId: `m${i + 1}`, alt: `Picture ${i}` });
const film = (bytes: number): SendMedia =>
  mediaOf({ mediaId: 'film', kind: 'video', format: 'mp4', bytes, alt: 'A film' });

interface Stage {
  t: SendPlan;
  done: Prepared;
}
/** `sent` of `count` pictures are up; with `next`, the address of the one after them is there too. */
const pictures = (count: number, sent: number, next = false, more: Record<string, string> = {}) => {
  return (a: Args): Stage => ({
    t: planOf(a.account, { text: a.text, media: range(count).map(picture) }),
    done: {
      ...DONE,
      values: {
        ...Object.fromEntries(
          range(sent).flatMap((i) => [
            [`image.${i}`, `${a.image}${i + 1}`],
            [`sent.${i}`, '1'],
          ]),
        ),
        ...(next ? { [`image.${sent}`]: `${a.image}${sent + 1}` } : {}),
        ...more,
      },
      addresses: next
        ? { [`image.${sent}`]: 'https://www.linkedin.com/dms-uploads/EXAMPLE1/image/0?ut=EXAMPLE' }
        : {},
    },
  });
};
const PART = 4_194_304;
/** A video of `parts` parts, `sent` of them up; `number` ends its URN. */
const video = (number: number, bytes: number, sent: number, more: Record<string, string> = {}) => {
  const parts = Math.ceil(bytes / PART);
  return (a: Args): Stage => ({
    t: planOf(a.account, { text: a.text, media: [film(bytes)], title: 'A title' }),
    done: {
      ...DONE,
      values: {
        video: `${a.video}${number}`,
        token: 'EXAMPLE-TOKEN',
        ...Object.fromEntries(
          range(parts).flatMap((i) => [
            [`from.${i}`, `${i * PART}`],
            [`to.${i}`, `${Math.min((i + 1) * PART, bytes)}`],
          ]),
        ),
        ...Object.fromEntries(range(sent).map((i) => [`etag.${i}`, `/signedId/PART${i}.bin`])),
        ...more,
      },
      addresses: Object.fromEntries(
        range(parts).map((i) => [
          `part.${i}`,
          `https://www.linkedin.com/dms-uploads/EXAMPLE/uploadedVideo?sau=EXAMPLE${i}`,
        ]),
      ),
    },
  });
};
const SHORT = 1_055_736;
const LONG = 26_214_400;
const nothing =
  (media: SendMedia[]) =>
  (a: Args): Stage => ({ t: planOf(a.account, { text: a.text, media }), done: DONE });

const asked = ({ t, done }: Stage): WireRequest => {
  const r = linkedin.prepare(t, done);
  if (r === null) throw new Error('nothing is left to prepare');
  return r;
};
const prepared = (name: string, key: RequestKey, stage: (a: Args) => Stage): Call => ({
  name,
  key,
  member: 'prepare',
  build: (a) => asked(stage(a)),
  read: (r) => linkedin.readPrepare(r, stage(OURS).t, stage(OURS).done),
  after: (value) => {
    const { t } = stage(OURS);
    const done = value as Prepared | WireWait;
    if (done.kind === 'wait') return null;
    return linkedin.prepare(t, done) ?? linkedin.publish(t, done, 'attempt-1');
  },
});
const LINK = { url: 'https://example.com/page?ref=abc', title: 'Example title' };
const posted = (
  name: string,
  key: RequestKey,
  stage: (a: Args) => Stage,
  link: SendPlan['link'] = null,
): Call => {
  const at = (a: Args): Stage => {
    const { t, done } = stage(a);
    return { t: { ...t, link }, done };
  };
  return {
    name,
    key,
    member: 'publish',
    build: (a) => linkedin.publish(at(a).t, at(a).done, 'attempt-1'),
    read: (r) => linkedin.readPublish(r, at(OURS).t, at(OURS).done),
    after: (value) => {
      const { t, done } = at(OURS);
      const { externalId } = value as { externalId: string };
      return linkedin.look({ ...t, sentAt: t.now, externalId }, done, null);
    },
  };
};
const READY = { ready: '1' };

/** LinkedIn's samples of a post are of 2027-01-15T08:00:00Z: it stands half a minute after the sending. */
const looked = (name: string, idOf: (a: Args) => string | null, step: string | null): Call => {
  const planFor = (a: Args) =>
    planOf(a.account, { externalId: idOf(a), sentAt: '2027-01-15T07:59:30.000Z' });
  return {
    name,
    key: idOf(OURS) === null ? 'look.list' : 'look.one',
    member: 'look',
    build: (a) => linkedin.look(planFor(a), DONE, step),
    read: (r) => linkedin.readLook(r, planFor(OURS), DONE, step),
    after: (value) => {
      const { next = null } = value as { next?: string | null };
      return next === null ? null : linkedin.look(planFor(OURS), DONE, next);
    },
  };
};
const changed = (name: string, key: 'edit' | 'remove', build: Call['build']): Call => ({
  name,
  key,
  member: key,
  build,
  read: (r) => {
    const error = linkedin.errorOf(r, build(OURS));
    return error === null ? { ok: true, value: null } : { ok: false, error };
  },
});
const counted = (
  key: 'figures.shares' | 'figures.ugc' | 'figures.both',
  idsOf: (a: Args) => string[],
): Call => ({
  name: key,
  key,
  member: 'figures.request',
  build: (a) => figures.request(accountOf(a), idsOf(a)),
  read: (r) => figures.read(r, idsOf(OURS)),
});
const under = (
  name: string,
  postOf: (a: Args) => string,
  isUnder: boolean,
  from: string | null,
): Call => {
  const parentOf = (a: Args) => (isUnder ? a.comment : null);
  return {
    name,
    key: isUnder ? 'comments.under' : 'comments.list',
    member: 'comments.list.request',
    build: (a) => list.request(accountOf(a), postOf(a), parentOf(a), from),
    read: (r) => list.read(r, US, postOf(OURS), parentOf(OURS), from),
    after: page((next) => list.request(US, postOf(OURS), parentOf(OURS), next)),
  };
};
const SINCE = '2027-01-15T08:00:00.000Z';
const noted = (name: string, from: string | null): Call => ({
  name,
  key: 'notices.list',
  member: 'comments.notices.request',
  build: (a) => notices.request(accountOf(a), SINCE, from),
  read: (r) => notices.read(r, US, SINCE, from),
  after: page((next) => notices.request(US, SINCE, next)),
});
const single = (name: string, commentOf: (a: Args) => string): Call => ({
  name,
  key: 'comments.one',
  member: 'comments.one.request',
  build: (a) => one.request(accountOf(a), commentOf(a)),
  read: (r) => one.read(r, US, commentOf(OURS)),
});
const answered = (name: string, postOf: (a: Args) => string): Call => ({
  name,
  key: 'comments.answer',
  member: 'comments.answer.request',
  build: (a) =>
    answer.request(accountOf(a), { post: postOf(a), comment: a.comment }, 'Example answer'),
  read: (r) => answer.read(r),
});
const named = (
  name: string,
  key: 'names.organizations' | 'names.people',
  refs: readonly string[],
  from: string | null,
): Call => ({
  name,
  key,
  member: 'comments.names.request',
  build: (a) => names.request(accountOf(a), refs, from),
  read: (r) => names.read(r, refs, from),
  after: page((next) => names.request(US, refs, next)),
});
const ORGANIZATIONS = ['urn:li:organization:1000001', 'urn:li:organization:1000002'];
const PEOPLE = ['urn:li:person:zZ9yXw', 'urn:li:person:aB3dEf'];

export const CALLS: readonly Call[] = [
  listed('the roles', 'accounts.list', null),
  listed('the roles, a later page', 'accounts.list', 'roles:50:1000001=0'),
  listed('the names of accounts', 'accounts.names', 'names:1000001=1,1000002=0'),
  {
    name: 'the facts',
    key: 'accounts.facts',
    member: 'facts',
    build: (a) => facts(accountOf(a)),
    read: (r) => readFacts(r, US),
  },
  prepared('the start of a picture', 'image.start', nothing([picture(0)])),
  prepared('the start of a second picture', 'image.start', pictures(2, 1)),
  prepared('a picture', 'image.upload', pictures(1, 0, true)),
  prepared('a second picture', 'image.upload', pictures(2, 1, true)),
  prepared('the states of pictures', 'image.status', pictures(3, 3)),
  prepared('the start of a video', 'video.start', nothing([film(SHORT)])),
  prepared('the start of a long video', 'video.start', nothing([film(LONG)])),
  prepared('a part of a video', 'video.part', video(1, SHORT, 0)),
  prepared('the last part of a long video', 'video.part', video(7, LONG, 6)),
  prepared('the end of a video', 'video.finish', video(1, SHORT, 1)),
  prepared('the end of a long video', 'video.finish', video(7, LONG, 7)),
  prepared('the state of a video', 'video.status', video(1, SHORT, 1, { whole: '1' })),
  posted('words', 'post.text', nothing([])),
  posted('an article', 'post.article', nothing([]), LINK),
  posted('an article with a picture', 'post.article', pictures(1, 1, false, READY), LINK),
  posted('one picture', 'post.picture', pictures(1, 1, false, READY)),
  posted('ten pictures', 'post.pictures', pictures(10, 10, false, READY)),
  posted('a video', 'post.video', video(1, SHORT, 1, { whole: '1', ...READY })),
  looked('a look at a share', (a) => a.share, null),
  looked('a look at a ugcPost', (a) => a.ugcPost, null),
  looked('the look by the list', () => null, null),
  looked('the look by the list, a later page', () => null, '50'),
  changed('a new text for a share', 'edit', (a) => edit(accountOf(a), a.share, a.text)),
  changed('a new text for a ugcPost', 'edit', (a) => edit(accountOf(a), a.ugcPost, a.text)),
  changed('the removal of a share', 'remove', (a) => remove(accountOf(a), a.share)),
  changed('the removal of a ugcPost', 'remove', (a) => remove(accountOf(a), a.ugcPost)),
  counted('figures.shares', (a) => [a.share]),
  counted('figures.ugc', (a) => [a.ugcPost]),
  counted('figures.both', (a) => [a.share, a.ugcPost]),
  under('the comments of a share', (a) => a.share, false, null),
  under('the comments of a ugcPost, a later page', (a) => a.ugcPost, false, '50'),
  under('the answers to a comment', (a) => a.share, true, null),
  under('the answers to a comment, a later page', (a) => a.share, true, '50'),
  noted('the notices', null),
  noted('the notices, a later page', '50'),
  single('one comment', (a) => a.comment),
  single('one comment under a share', (a) => `urn:li:comment:(${a.share},7000000000000000003)`),
  answered('an answer under a share', (a) => a.share),
  answered('an answer under an activity', () => 'urn:li:activity:7000000000000000002'),
  named('the names of organisations', 'names.organizations', [...ORGANIZATIONS, ...PEOPLE], null),
  named('the names of persons', 'names.people', PEOPLE, null),
  named(
    'the names of persons, the second step',
    'names.people',
    [...ORGANIZATIONS, ...PEOPLE],
    'people',
  ),
];
