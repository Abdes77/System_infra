// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import { NO_ACCOUNT_FACTS, type WireAnswer, type WireRequest, type WireResponse } from '@erp/posts';
import {
  accounts,
  facts,
  granted,
  readAccounts,
  readFacts,
  readGranted,
} from '../../src/accounts.ts';
import type { RequestKey } from './keys.ts';

export interface Recorded {
  wire: 'facebook' | 'instagram';
  /** The request of `request.json`; null for a notice, which Meta sends to us. */
  build(): WireRequest | null;
  /** The reader. A request without one of its own reads with `errorOf(r, sent)`: no error is `value: null`. */
  read(r: WireResponse): WireAnswer<unknown>;
  /** Paths such as `data.0.id`: without any one of them `answer.json` proves nothing. */
  needs: readonly string[];
}

const INSTAGRAM = {
  externalId: '17841400000000001',
  parentExternalId: '3001',
  facts: NO_ACCOUNT_FACTS,
};

export const REQUESTS: Partial<Record<RequestKey, Recorded>> = {
  accounts: {
    wire: 'facebook',
    build: () => accounts(null),
    read: (r) => readAccounts(r, null),
    needs: ['data', 'data.0.id', 'data.0.name', 'data.0.instagram_business_account.id'],
  },
  granted: {
    wire: 'facebook',
    build: () => granted(),
    read: (r) => readGranted(r),
    needs: ['data', 'data.0.permission', 'data.0.status'],
  },
  facts: {
    wire: 'instagram',
    build: () => facts(INSTAGRAM),
    read: (r) => readFacts(r, INSTAGRAM),
    needs: ['data', 'data.0.quota_usage', 'data.0.config.quota_total'],
  },
};
