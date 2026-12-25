// The wire for posts on Google Business Profile: requests and the reading of their answers, without a
// connection, a token or a clock. It has neither `comments` nor `figures`: Google has none for a post
// (docs/design/part-58.md, 3.2).
import type { PostWire } from '@erp/posts';
import { accountOf } from './account-of.ts';
import { accounts, facts, readAccounts, readFacts } from './accounts.ts';
import { edit, remove } from './change.ts';
import { ACCOUNTS_HOST, PLACES_HOST, POSTS_HOST } from './constants.ts';
import { errorOf } from './errors.ts';
import { look, readLook } from './look.ts';
import { prepare, publish, readPrepare, readPublish } from './post.ts';

export const google: PostWire = {
  network: 'google_business',
  hosts: [POSTS_HOST, ACCOUNTS_HOST, PLACES_HOST],
  uploadHosts: [],
  accounts,
  readAccounts,
  facts,
  readFacts,
  prepare,
  readPrepare,
  publish,
  readPublish,
  look,
  readLook,
  edit,
  remove,
  accountOf,
  errorOf,
};
