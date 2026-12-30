// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import type {
  Prepared,
  SendMedia,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { mediaOf, planOf } from '../../../posts/test/walk/run.ts';
import { accounts, facts, readAccounts, readFacts } from '../../src/accounts.ts';
import { edit, remove } from '../../src/change.ts';
import { comments } from '../../src/comments.ts';
import { errorOf, failed } from '../../src/errors.ts';
import { figures } from '../../src/figures.ts';
import { look, readLook } from '../../src/look.ts';
import { names } from '../../src/names.ts';
import { notices, readNotice } from '../../src/notice.ts';
import { prepare, publish, readPrepare, readPublish } from '../../src/post.ts';
import type { RequestKey } from './keys.ts';

export interface Recorded {
  /** The request of `request.json`; null for a notice, which LinkedIn sends to us. */
  build(): WireRequest | null;
  /** The reader. A request without one of its own reads with `errorOf(r, sent)`: no error is `value: null`. */
  read(r: WireResponse): WireAnswer<unknown>;
  /**
   * Paths such as `body.elements.0.id` or `headers.x-restli-id`: without any one of them `answer.json`
   * proves nothing. Empty for the keys of `STATUS_ONLY` and for no other.
   */
  needs: readonly string[];
}

const ACCOUNT = { externalId: '1000001', parentExternalId: null, facts: NO_ACCOUNT_FACTS };

const listed = (page: string | null, needs: readonly string[]): Recorded => ({
  build: () => accounts(page),
  read: (r) => readAccounts(r, page),
  needs,
});
const counted = (ids: readonly string[], needs: readonly string[]): Recorded => ({
  build: () => figures.request(ACCOUNT, ids),
  read: (r) => figures.read(r, ids),
  needs,
});

const image = (n: number) => `urn:li:image:EXAMPLE${n}`;
const UPLOAD = 'https://www.linkedin.com/dms-uploads/EXAMPLE1/uploaded-image/0?ut=EXAMPLE';
const doneWith = (more: Partial<Prepared>): Prepared => ({
  kind: 'prepared',
  values: {},
  draftId: null,
  addresses: {},
  keptUntil: null,
  ...more,
});
const planned = (more: Partial<SendPlan>): SendPlan =>
  planOf('1000001', { text: 'Example text', ...more });
const pictures = (...alts: string[]): SendMedia[] =>
  alts.map((alt, i) => mediaOf({ mediaId: `m${i + 1}`, alt }));
const uploaded = (count: number): Record<string, string> =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      [`image.${i}`, image(i + 1)],
      [`sent.${i}`, '1'],
    ]).flat(),
  );

const prepared = (t: SendPlan, done: Prepared, needs: readonly string[]): Recorded => ({
  build: () => prepare(t, done),
  read: (r) => readPrepare(r, t, done),
  needs,
});
const posted = (t: SendPlan, done: Prepared): Recorded => ({
  build: () => publish(t, done, 'attempt-1'),
  read: (r) => readPublish(r, t, done),
  needs: ['headers.x-restli-id'],
});
const ready = (count: number): Prepared => doneWith({ values: { ...uploaded(count), ready: '1' } });
const THREE = planned({ media: pictures('First', 'Second', 'Third') });
const ONE = planned({ media: pictures('First') });
const STARTED = doneWith({
  values: { 'image.0': image(1) },
  addresses: { 'image.0': UPLOAD },
  keptUntil: '2027-01-15T08:00:00.000Z',
});

const film = (mediaId: string, bytes: number, alt = 'Example alternative text'): SendMedia =>
  mediaOf({ mediaId, kind: 'video', format: 'mp4', bytes, alt });
/** The file of the page's sample, one part; and our largest one, seven parts. */
const SHORT = planned({ media: [film('m1', 1_055_736)] });
const LONG = planned({ media: [film('m1', 26_214_400)] });
const videoStarted = (name: string, token: string, bytes: number, count: number): Prepared => {
  const values: Record<string, string> = { video: `urn:li:video:${name}`, token };
  const addresses: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) {
    values[`from.${i}`] = String(i * 4_194_304);
    values[`to.${i}`] = String(Math.min((i + 1) * 4_194_304, bytes));
    addresses[`part.${i}`] =
      `https://www.linkedin.com/dms-uploads/${name}/uploadedVideo?sau=EXAMPLE${i}`;
  }
  return doneWith({ values, addresses, keptUntil: '2027-01-15T08:00:00.000Z' });
};
const sentParts = (done: Prepared, count: number, more: Record<string, string> = {}): Prepared => {
  const etags = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `etag.${i}`,
      `/ambry-videoei/signedId/EXAMPLEPART${i + 1}.bin`,
    ]),
  );
  return { ...done, values: { ...done.values, ...etags, ...more } };
};
const SHORT_STARTED = videoStarted('EXAMPLE1', '', 1_055_736, 1);
const LONG_STARTED = videoStarted('EXAMPLE7', 'EXAMPLE-TOKEN', 26_214_400, 7);

/** LinkedIn's samples of a post are of 2027-01-15T08:00:00Z: it stands half a minute after the sending. */
const lookedFor = (externalId: string | null, needs: readonly string[]): Recorded => {
  const t = planned({ externalId, sentAt: '2027-01-15T07:59:30.000Z' });
  return {
    build: () => look(t, doneWith({}), null),
    read: (r) => readLook(r, t, doneWith({}), null),
    needs,
  };
};
const changed = (sent: WireRequest): Recorded => ({
  build: () => sent,
  read: (r) => {
    const error = errorOf(r, sent);
    return error === null ? { ok: true, value: null } : { ok: false, error };
  },
  needs: [],
});
const STANDING = 'urn:li:share:7000000000000000001';

const COMMENT = 'urn:li:comment:(urn:li:activity:7000000000000000002,7000000000000000003)';
const PARENT = 'urn:li:comment:(urn:li:activity:7000000000000000002,7000000000000000005)';
const SINCE = '2027-01-15T08:00:00.000Z';
const { list, one, answer } = comments as Required<typeof comments>;
const listOf = (under: string | null): Recorded => ({
  build: () => list.request(ACCOUNT, STANDING, under, null),
  read: (r) => list.read(r, ACCOUNT, STANDING, under, null),
  needs: [
    'body.elements',
    'body.elements.0.id',
    'body.elements.0.actor',
    'body.elements.0.created.time',
  ],
});
const named = (refs: readonly string[]): Recorded => ({
  build: () => names.request(ACCOUNT, refs, null),
  read: (r) => names.read(r, refs, null),
  needs: ['body.results'],
});

export const REQUESTS: Partial<Record<RequestKey, Recorded>> = {
  'accounts.list': listed(null, [
    'body.elements',
    'body.elements.0.role',
    'body.elements.0.organizationTarget',
  ]),
  'accounts.names': listed('names:1000001=1,1000002=0', [
    'body.results.1000001.id',
    'body.results.1000001.localizedName',
    'body.results.1000002.id',
    'body.results.1000002.localizedName',
  ]),
  'accounts.facts': {
    build: () => facts(ACCOUNT),
    read: (r) => readFacts(r, ACCOUNT),
    needs: ['body.results.1000001.id'],
  },
  'figures.shares': counted(
    ['urn:li:share:7000000000000000001', 'urn:li:share:7000000000000000002'],
    ['body.elements', 'body.elements.0.share', 'body.elements.1.share'],
  ),
  'figures.ugc': counted(
    ['urn:li:ugcPost:7000000000000000004', 'urn:li:ugcPost:7000000000000000005'],
    ['body.elements', 'body.elements.0.ugcPost', 'body.elements.1.ugcPost'],
  ),
  'figures.both': counted(
    ['urn:li:share:7000000000000000001', 'urn:li:ugcPost:7000000000000000004'],
    ['body.elements', 'body.elements.0.share', 'body.elements.1.ugcPost'],
  ),
  'image.start': prepared(ONE, doneWith({}), ['body.value.uploadUrl', 'body.value.image']),
  'image.upload': prepared(ONE, STARTED, []),
  'video.start': {
    build: () => prepare(SHORT, doneWith({})),
    // An answer is for a file of its own size: the one that names the video of seven parts, the long one.
    read: (r) => {
      const long = new TextDecoder().decode(r.body).includes('urn:li:video:EXAMPLE7');
      return readPrepare(r, long ? LONG : SHORT, doneWith({}));
    },
    needs: [
      'body.value.video',
      'body.value.uploadInstructions.0.uploadUrl',
      'body.value.uploadInstructions.0.firstByte',
      'body.value.uploadInstructions.0.lastByte',
    ],
  },
  'video.part': prepared(SHORT, SHORT_STARTED, ['headers.etag']),
  'video.finish': prepared(LONG, sentParts(LONG_STARTED, 7), []),
  'video.status': prepared(SHORT, sentParts(SHORT_STARTED, 1, { whole: '1' }), [
    'body.id',
    'body.status',
  ]),
  'post.video': posted(
    planned({ media: [film('m1', 1_055_736)], title: 'Example title' }),
    sentParts(SHORT_STARTED, 1, { whole: '1', ready: '1' }),
  ),
  'image.status': prepared(
    THREE,
    doneWith({ values: uploaded(3) }),
    [1, 2, 3].flatMap((n) => [`body.results.${image(n)}.id`, `body.results.${image(n)}.status`]),
  ),
  'post.text': posted(planned({ text: 'Example text (one) #MyTestTag' }), doneWith({})),
  'post.article': posted(
    planned({
      link: { url: 'https://example.com/page?ref=abc', title: 'Example title' },
      media: pictures('Example alternative text'),
    }),
    ready(1),
  ),
  'post.picture': posted(ONE, ready(1)),
  'post.pictures': posted(planned({ media: pictures('First', 'Second') }), ready(2)),
  'look.one': lookedFor(STANDING, ['body.id', 'body.lifecycleState']),
  'look.list': lookedFor(null, ['body.elements', 'body.elements.0.id']),
  edit: changed(edit(ACCOUNT, STANDING, 'Example new text')),
  remove: changed(remove(ACCOUNT, STANDING)),
  'comments.notice': {
    build: () => null,
    // What says nothing about a comment is `unclear`, so that the run can judge it.
    read: (r) => {
      const told = readNotice(r.body);
      return told?.length ? { ok: true, value: told } : failed('unclear', 'unclear');
    },
    needs: [
      'body.type',
      'body.notifications.0.action',
      'body.notifications.0.organizationalEntity',
      'body.notifications.0.generatedActivity',
    ],
  },
  'notices.list': {
    build: () => notices.request(ACCOUNT, SINCE, null),
    read: (r) => notices.read(r, ACCOUNT, SINCE, null),
    needs: [
      'body.elements',
      'body.elements.0.action',
      'body.elements.0.organizationalEntity',
      'body.elements.0.generatedActivity',
    ],
  },
  'comments.list': listOf(null),
  'comments.under': listOf(PARENT),
  'comments.one': {
    build: () => one.request(ACCOUNT, COMMENT),
    read: (r) => one.read(r, ACCOUNT, COMMENT),
    needs: ['body.id', 'body.actor', 'body.created.time', 'body.object'],
  },
  'comments.answer': {
    build: () => answer.request(ACCOUNT, { post: STANDING, comment: COMMENT }, 'Example answer'),
    read: (r) => answer.read(r),
    needs: ['body.commentUrn', 'body.actor'],
  },
  'names.people': named(['urn:li:person:zZ9yXw', 'urn:li:person:aB3dEf']),
  'names.organizations': named(['urn:li:organization:1000001', 'urn:li:organization:1000002']),
};
