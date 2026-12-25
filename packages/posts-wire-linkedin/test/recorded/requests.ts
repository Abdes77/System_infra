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
import { figures } from '../../src/figures.ts';
import { prepare, readPrepare } from '../../src/picture.ts';
import { publish, readPublish } from '../../src/post.ts';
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
};
