// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import type { SendPlan, WireAccount, WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import { NO_ACCOUNT_FACTS, NOTHING_PREPARED } from '@erp/posts';
import { mediaOf, planOf } from '../../../posts/test/walk/run.ts';
import { accounts, facts, readAccounts, readFacts } from '../../src/accounts.ts';
import { edit, remove } from '../../src/change.ts';
import { errorOf } from '../../src/errors.ts';
import { look, readLook } from '../../src/look.ts';
import { publish, readPublish } from '../../src/post.ts';
import type { RequestKey } from './keys.ts';

export interface Recorded {
  /** The request of `request.json`. */
  build(): WireRequest;
  /** The reader. A request without one of its own reads with `errorOf(r, sent)`: no error is `value: null`. */
  read(r: WireResponse): WireAnswer<unknown>;
  /** Paths such as `accounts.0.name`: without any one of them `answer.json` proves nothing. */
  needs: readonly string[];
  /** What the body `{}` is read as, where it is an answer. It counts by being there, also as null. */
  emptyIs?: unknown;
  /** Only the empty object is the good answer (`remove`): an object with members is `unclear`. */
  emptyOnly?: true;
}

const PLACE: WireAccount = {
  externalId: 'locations/2002',
  parentExternalId: 'accounts/1001',
  facts: NO_ACCOUNT_FACTS,
};
/** The step whose first account is asked for its places. */
const STEP = '{"open":["accounts/1001","accounts/1002"],"places":null,"accounts":null}';

const plan = (more: Partial<SendPlan>): SendPlan =>
  planOf(PLACE.externalId, { account: PLACE, ...more });

const posting = (more: Partial<SendPlan>): Recorded => ({
  build: () => publish(plan(more)),
  read: (r) => readPublish(r, plan(more)),
  needs: ['name'],
});

const NAME = 'accounts/1001/locations/2002/localPosts/3003';

const looking = (more: Partial<SendPlan>, needs: readonly string[]): Recorded => ({
  build: () => look(plan(more), NOTHING_PREPARED, null),
  read: (r) => readLook(r, plan(more), NOTHING_PREPARED, null),
  needs,
});

/** A request without a reader of its own. */
const changing = (build: () => WireRequest, rest: Omit<Recorded, 'build' | 'read'>): Recorded => ({
  build,
  read: (r) => {
    const error = errorOf(r, build());
    return error === null ? { ok: true, value: null } : { ok: false, error };
  },
  ...rest,
});

export const REQUESTS: Partial<Record<RequestKey, Recorded>> = {
  accounts: {
    build: () => accounts(null),
    read: (r) => readAccounts(r, null),
    needs: ['accounts', 'accounts.0.name'],
  },
  places: {
    build: () => accounts(STEP),
    read: (r) => readAccounts(r, STEP),
    needs: ['locations.0.name', 'locations.0.title'],
    emptyIs: {
      items: [],
      next: '{"open":["accounts/1002"],"places":null,"accounts":null}',
    },
  },
  place: { build: () => facts(PLACE), read: (r) => readFacts(r, PLACE), needs: ['name'] },
  'post.standard': posting({
    text: 'Fresh bread from Monday.',
    link: { url: 'https://example.com/bread?utm_campaign=ab12cd', title: null },
    options: { button: 'learn_more' },
    media: [mediaOf({ url: 'https://files.example/bread.jpg?signature=s' })],
  }),
  'post.call': posting({ text: 'Call us for a table.', options: { button: 'call' } }),
  'post.offer': posting({
    text: 'A warm welcome this winter.',
    options: {
      topic: 'offer',
      heading: 'Winter offer',
      from: '2027-01-04',
      to: '2027-01-10',
      code: 'WINTER',
      terms: 'While it lasts.',
      redeem_at: 'https://example.com/offer?utm_campaign=ef34gh',
    },
  }),
  'post.event': posting({
    text: 'Come and see us.',
    options: { topic: 'event', heading: 'Open day', from: '2027-02-01', to: '2027-02-01' },
  }),
  'look.one': looking({ externalId: NAME }, ['name', 'state']),
  'look.list': looking({ linkCode: 'ab12cd' }, ['localPosts', 'localPosts.0.name']),
  edit: changing(() => edit(PLACE, NAME, 'New words.'), { needs: ['name', 'summary'] }),
  remove: changing(() => remove(PLACE, NAME), { needs: [], emptyIs: null, emptyOnly: true }),
};
