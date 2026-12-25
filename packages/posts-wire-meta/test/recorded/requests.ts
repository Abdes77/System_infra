// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import {
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type Prepared,
  type SendMedia,
  type SendPlan,
  type WireAnswer,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import {
  accounts,
  facts,
  granted,
  readAccounts,
  readFacts,
  readGranted,
} from '../../src/accounts.ts';
import {
  preparePost,
  publishPost,
  readPreparePost,
  readPublishPost,
} from '../../src/facebook/post.ts';
import {
  prepareReel,
  publishReel,
  readPrepareReel,
  readPublishReel,
} from '../../src/facebook/reel.ts';
import { prepare, publish, readPrepare, readPublish } from '../../src/instagram/post.ts';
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

const fileOf = (kind: 'picture' | 'video', id: string): SendMedia => ({
  mediaId: id,
  kind,
  format: kind === 'video' ? 'mp4' : 'jpeg',
  width: 1080,
  height: kind === 'video' ? 1920 : 1080,
  bytes: 400_000,
  seconds: kind === 'video' ? 30 : null,
  alt: 'A boat',
  ai: false,
  url: `https://files.example/${id}.${kind === 'video' ? 'mp4' : 'jpg'}?signature=s`,
});
const planOf = (media: readonly SendMedia[]): SendPlan => ({
  account: { externalId: '3001', parentExternalId: null, facts: NO_ACCOUNT_FACTS },
  now: '2027-01-04T08:00:00.000Z',
  sentAt: null,
  language: 'en',
  text: 'Open on Saturday.',
  title: null,
  link: null,
  externalId: null,
  linkCode: null,
  appId: null,
  media,
  options: {},
});
const PICTURE = planOf([fileOf('picture', 'one')]);
const PICTURES = planOf(['one', 'two', 'three'].map((id) => fileOf('picture', id)));
const UPLOADED: Prepared = {
  ...NOTHING_PREPARED,
  values: {
    files: '["one","two","three"]',
    'photo.0': '7001',
    'photo.1': '7002',
    'photo.2': '7003',
  },
};
const REEL = planOf([fileOf('video', 'one')]);
const BEGUN: Prepared = {
  ...NOTHING_PREPARED,
  values: { files: '["one"]', begun: REEL.now },
  draftId: '8001',
  addresses: { reel: 'https://rupload.facebook.com/video-upload/v27.0/8001' },
};
const SENT: Prepared = { ...BEGUN, values: { ...BEGUN.values, sent: '1' } };
const READY: Prepared = { ...SENT, values: { ...SENT.values, ready: REEL.now } };

const onInstagram = (media: readonly SendMedia[]): SendPlan => ({
  ...planOf(media),
  account: INSTAGRAM,
});
const IG_PICTURE = onInstagram(PICTURE.media);
const IG_ROW = onInstagram(PICTURES.media);
const IG_REEL = onInstagram(REEL.media);
const MADE: Prepared = {
  ...NOTHING_PREPARED,
  values: { files: '["one"]' },
  draftId: '17889455560000002',
  keptUntil: '2027-01-05T08:00:00.000Z',
};
const FINISHED: Prepared = { ...MADE, values: { ...MADE.values, ready: IG_PICTURE.now } };
const ROOM: Prepared = { ...FINISHED, values: { ...FINISHED.values, room: IG_PICTURE.now } };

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
  'fb.photo': {
    wire: 'facebook',
    build: () => preparePost(PICTURE, NOTHING_PREPARED),
    read: (r) => readPreparePost(r, PICTURE, NOTHING_PREPARED),
    needs: ['id'],
  },
  'fb.post': {
    wire: 'facebook',
    build: () => publishPost(PICTURES, UPLOADED),
    read: (r) => readPublishPost(r, PICTURES),
    needs: ['id'],
  },
  'fb.reel.start': {
    wire: 'facebook',
    build: () => prepareReel(REEL, NOTHING_PREPARED),
    read: (r) => readPrepareReel(r, REEL, NOTHING_PREPARED),
    needs: ['video_id', 'upload_url'],
  },
  'fb.reel.upload': {
    wire: 'facebook',
    build: () => prepareReel(REEL, BEGUN),
    read: (r) => readPrepareReel(r, REEL, BEGUN),
    needs: ['success'],
  },
  'fb.reel.status': {
    wire: 'facebook',
    build: () => prepareReel(REEL, SENT),
    read: (r) => readPrepareReel(r, REEL, SENT),
    needs: ['status', 'status.video_status'],
  },
  'fb.reel.finish': {
    wire: 'facebook',
    build: () => publishReel(REEL, READY),
    read: (r) => readPublishReel(r, REEL, READY),
    needs: ['success'],
  },
  'ig.child': {
    wire: 'instagram',
    build: () => prepare(IG_ROW, NOTHING_PREPARED),
    read: (r) => readPrepare(r, IG_ROW, NOTHING_PREPARED),
    needs: ['id'],
  },
  'ig.container': {
    wire: 'instagram',
    build: () => prepare(IG_PICTURE, NOTHING_PREPARED),
    read: (r) => readPrepare(r, IG_PICTURE, NOTHING_PREPARED),
    needs: ['id'],
  },
  'ig.reel': {
    wire: 'instagram',
    build: () => prepare(IG_REEL, NOTHING_PREPARED),
    read: (r) => readPrepare(r, IG_REEL, NOTHING_PREPARED),
    needs: ['id'],
  },
  'ig.status': {
    wire: 'instagram',
    build: () => prepare(IG_PICTURE, MADE),
    read: (r) => readPrepare(r, IG_PICTURE, MADE),
    needs: ['status_code'],
  },
  'ig.limit': {
    wire: 'instagram',
    build: () => prepare(IG_PICTURE, FINISHED),
    read: (r) => readPrepare(r, IG_PICTURE, FINISHED),
    needs: ['data', 'data.0.quota_usage', 'data.0.config.quota_total'],
  },
  'ig.publish': {
    wire: 'instagram',
    build: () => publish(IG_PICTURE, ROOM),
    read: (r) => readPublish(r, IG_PICTURE, ROOM),
    needs: ['id'],
  },
};
