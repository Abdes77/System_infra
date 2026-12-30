// The wire for an Instagram account: pictures, rows of pictures and Reels.
import type { PostWire } from '@erp/posts';
import { accountOfInstagram } from '../account-of.ts';
import { accounts, facts, granted, readAccounts, readFacts, readGranted } from '../accounts.ts';
import { HOST } from '../constants.ts';
import { errorOfInstagram, remove } from './change.ts';
import { comments } from './comments.ts';
import { figures } from './figures.ts';
import { look, readLook } from './look.ts';
import { prepare, publish, readPrepare, readPublish } from './post.ts';

export const instagram: PostWire = {
  network: 'instagram',
  hosts: [HOST],
  uploadHosts: [],
  accounts,
  readAccounts,
  granted,
  readGranted,
  facts,
  readFacts,
  prepare,
  readPrepare,
  publish,
  readPublish,
  look,
  // An error in answer to a look is no move, whatever its class.
  readLook,
  remove,
  comments,
  figures,
  accountOf: accountOfInstagram,
  errorOf: errorOfInstagram,
};
