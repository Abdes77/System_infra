// The wire for a Page on Facebook: posts of words, links and pictures, and Reels.
import type { PostWire, SendPlan } from '@erp/posts';
import { accountOfFacebook } from '../account-of.ts';
import { accounts, granted, readAccounts, readGranted } from '../accounts.ts';
import { HOST, UPLOAD_HOST } from '../constants.ts';
import { errorOf } from '../errors.ts';
import { edit, remove } from './change.ts';
import { comments } from './comments.ts';
import { facts, readFacts } from './fields.ts';
import { figures } from './figures.ts';
import { lookPost, lookReel, readLookPost, readLookReel } from './look.ts';
import { preparePost, publishPost, readPreparePost, readPublishPost } from './post.ts';
import { prepareReel, publishReel, readPrepareReel, readPublishReel } from './reel.ts';

const isReel = (t: SendPlan): boolean => t.media[0]?.kind === 'video';

export const facebook: PostWire = {
  network: 'facebook',
  hosts: [HOST],
  uploadHosts: [UPLOAD_HOST],
  accounts,
  readAccounts,
  granted,
  readGranted,
  facts,
  readFacts,
  prepare: (t, done) => (isReel(t) ? prepareReel : preparePost)(t, done),
  readPrepare: (r, t, done) => (isReel(t) ? readPrepareReel : readPreparePost)(r, t, done),
  publish: (t, done) => (isReel(t) ? publishReel : publishPost)(t, done),
  readPublish: (r, t, done) => (isReel(t) ? readPublishReel(r, t, done) : readPublishPost(r, t)),
  look: (t, done, step) => (isReel(t) ? lookReel(t, done, step) : lookPost(t, step)),
  // An error in answer to a look is no move, whatever its class.
  readLook: (r, t, done, step) =>
    isReel(t) ? readLookReel(r, t, done, step) : readLookPost(r, t, step),
  edit,
  remove,
  comments,
  figures,
  accountOf: accountOfFacebook,
  errorOf,
};
