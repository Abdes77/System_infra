// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import type { WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { accounts, facts, readAccounts, readFacts } from '../../src/accounts.ts';
import { figures } from '../../src/figures.ts';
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
};
