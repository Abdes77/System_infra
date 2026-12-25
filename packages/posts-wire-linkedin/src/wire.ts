// The wire of LinkedIn: every member of `PostWire` in one plain object. No function here uses `this`, so an
// object made from this one works the same.
import type { PostWire } from '@erp/posts';
import { accountOf } from './account-of.ts';
import { accounts, facts, readAccounts, readFacts } from './accounts.ts';
import { edit, remove } from './change.ts';
import { comments } from './comments.ts';
import { HOST, UPLOAD_HOST } from './constants.ts';
import { errorOf } from './errors.ts';
import { figures } from './figures.ts';
import { look, readLook } from './look.ts';
import { prepare, publish, readPrepare, readPublish } from './post.ts';

// Without `granted`: the pages read for this package show no request for it.
export const linkedin: PostWire = {
  network: 'linkedin',
  hosts: [HOST],
  uploadHosts: [UPLOAD_HOST],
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
  comments,
  figures,
  accountOf,
  errorOf,
};
