// What is judged against the recorded answers of `test/recorded/<key>/`. The step that builds a request
// adds it here and takes its key out of `open.json`.
import {
  type CommentNotice,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type Prepared,
  type SendMedia,
  type SendPlan,
  type WireAnswer,
  type WireError,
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
import { errorOf } from '../../src/errors.ts';
import { edit, remove } from '../../src/facebook/change.ts';
import { comments as onFacebook } from '../../src/facebook/comments.ts';
import { fields } from '../../src/facebook/fields.ts';
import { figures as postFigures } from '../../src/facebook/figures.ts';
import { lookPost, lookReel, readLookPost, readLookReel } from '../../src/facebook/look.ts';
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
import { errorOfInstagram, remove as removeMedia } from '../../src/instagram/change.ts';
import { comments as underMedia } from '../../src/instagram/comments.ts';
import { figures as mediaFigures } from '../../src/instagram/figures.ts';
import { look, readLook } from '../../src/instagram/look.ts';
import { prepare, publish, readPrepare, readPublish } from '../../src/instagram/post.ts';
import { readFacebookNotice, readInstagramNotice } from '../../src/notice.ts';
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

/** A notice that says nothing of a comment is judged by the run as `unclear`. */
const noticed = (notices: readonly CommentNotice[] | null): WireAnswer<unknown> =>
  notices === null || notices.length === 0
    ? { ok: false, error: { class: 'unclear', code: 'no_notice', retryAfterMs: null } }
    : { ok: true, value: notices };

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

/** The two looks for a list, at the day of the page's sample. */
const looked = (t: SendPlan): SendPlan => ({
  ...t,
  now: '2026-12-24T09:05:00.000Z',
  sentAt: '2026-12-24T09:00:00.000Z',
  linkCode: 'abc',
  appId: '5001',
});
const FEED = looked(planOf([]));
const LIST = looked(IG_PICTURE);

const FACEBOOK = REEL.account;
const EDIT = edit(FACEBOOK, '3001_9001', 'Open on Sunday.');
const REMOVE = remove(FACEBOOK, '3001_9001');
const REMOVE_MEDIA = removeMedia(INSTAGRAM, '17920238422000001');
const POST = '3001_9001';
const COMMENT = '9001_9101';
const MEDIUM = '17920238422000001';
const IG_COMMENT = '17870000000000001';
const HIDE = onFacebook.hide(FACEBOOK, COMMENT, true);
const HIDE_IG = underMedia.hide(INSTAGRAM, IG_COMMENT, true);
const WRITE_FIELDS = fields.write(FACEBOOK, ['feed', 'leadgen']);
/** A request without a reader of its own. */
const answered = (error: WireError | null): WireAnswer<null> =>
  error === null ? { ok: true, value: null } : { ok: false, error };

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
  'fb.look.feed': {
    wire: 'facebook',
    build: () => lookPost(FEED, null),
    read: (r) => readLookPost(r, FEED, null),
    needs: ['data', 'data.0.id'],
  },
  'fb.look.reel': {
    wire: 'facebook',
    build: () => lookReel(REEL, READY, null),
    read: (r) => readLookReel(r, REEL, READY, null),
    needs: ['status', 'status.publishing_phase.publish_status'],
  },
  'ig.look.container': {
    wire: 'instagram',
    build: () => look(IG_PICTURE, ROOM, null),
    read: (r) => readLook(r, IG_PICTURE, ROOM, null),
    needs: ['status_code'],
  },
  'ig.look.media': {
    wire: 'instagram',
    build: () => look(LIST, ROOM, 'media'),
    read: (r) => readLook(r, LIST, ROOM, 'media'),
    needs: ['data', 'data.0.id'],
  },
  'fb.edit': {
    wire: 'facebook',
    build: () => EDIT,
    read: (r) => answered(errorOf(r, EDIT)),
    needs: ['success'],
  },
  'fb.remove': {
    wire: 'facebook',
    build: () => REMOVE,
    read: (r) => answered(errorOf(r, REMOVE)),
    needs: ['success'],
  },
  'ig.remove': {
    wire: 'instagram',
    build: () => REMOVE_MEDIA,
    read: (r) => answered(errorOfInstagram(r, REMOVE_MEDIA)),
    needs: ['success'],
  },
  'fb.notice': {
    wire: 'facebook',
    build: () => null,
    read: (r) => noticed(readFacebookNotice(r.body)),
    needs: ['entry.0.id', 'entry.0.changes.0.value.comment_id'],
  },
  'ig.notice': {
    wire: 'instagram',
    build: () => null,
    read: (r) => noticed(readInstagramNotice(r.body)),
    needs: ['entry.0.id', 'entry.0.changes.0.value.comment_id'],
  },
  'fb.comments.list': {
    wire: 'facebook',
    build: () => onFacebook.list.request(FACEBOOK, POST, null, null),
    read: (r) => onFacebook.list.read(r, FACEBOOK, POST, null, null),
    needs: ['data', 'data.0.id', 'data.0.created_time'],
  },
  'fb.comments.one': {
    wire: 'facebook',
    build: () => onFacebook.one.request(FACEBOOK, COMMENT),
    read: (r) => onFacebook.one.read(r, FACEBOOK, COMMENT),
    needs: ['id', 'created_time', 'from.id'],
  },
  'fb.comments.answer': {
    wire: 'facebook',
    build: () =>
      onFacebook.answer.request(FACEBOOK, { post: POST, comment: COMMENT }, 'Yes, from ten.'),
    read: (r) => onFacebook.answer.read(r),
    needs: ['id'],
  },
  'fb.comments.hide': {
    wire: 'facebook',
    build: () => HIDE,
    read: (r) => answered(errorOf(r, HIDE)),
    needs: ['success'],
  },
  'ig.comments.list': {
    wire: 'instagram',
    build: () => underMedia.list.request(INSTAGRAM, MEDIUM, null, null),
    read: (r) => underMedia.list.read(r, INSTAGRAM, MEDIUM, null, null),
    needs: ['data', 'data.0.id', 'data.0.timestamp'],
  },
  'ig.comments.replies': {
    wire: 'instagram',
    build: () => underMedia.list.request(INSTAGRAM, MEDIUM, IG_COMMENT, null),
    read: (r) => underMedia.list.read(r, INSTAGRAM, MEDIUM, IG_COMMENT, null),
    needs: ['data', 'data.0.id', 'data.0.timestamp'],
  },
  'ig.comments.one': {
    wire: 'instagram',
    build: () => underMedia.one.request(INSTAGRAM, IG_COMMENT),
    read: (r) => underMedia.one.read(r, INSTAGRAM, IG_COMMENT),
    needs: ['id', 'timestamp', 'media.id', 'from.id'],
  },
  'ig.comments.answer': {
    wire: 'instagram',
    build: () =>
      underMedia.answer.request(INSTAGRAM, { post: MEDIUM, comment: IG_COMMENT }, 'Yes, from ten.'),
    read: (r) => underMedia.answer.read(r),
    needs: ['id'],
  },
  'ig.comments.hide': {
    wire: 'instagram',
    build: () => HIDE_IG,
    read: (r) => answered(errorOfInstagram(r, HIDE_IG)),
    needs: ['success'],
  },
  'fb.fields.read': {
    wire: 'facebook',
    build: () => fields.request(FACEBOOK),
    read: (r) => fields.read(r, '5001', FACEBOOK),
    needs: ['data', 'data.0.id', 'data.0.subscribed_fields'],
  },
  'fb.fields.write': {
    wire: 'facebook',
    build: () => WRITE_FIELDS,
    read: (r) => answered(errorOf(r, WRITE_FIELDS)),
    needs: ['success'],
  },
  'fb.figures.post': {
    wire: 'facebook',
    build: () => postFigures.request(FACEBOOK, [POST]),
    read: (r) => postFigures.read(r, [POST]),
    needs: ['data'],
  },
  'fb.figures.reel': {
    wire: 'facebook',
    build: () => postFigures.request(FACEBOOK, ['8001']),
    read: (r) => postFigures.read(r, ['8001']),
    needs: ['data'],
  },
  'ig.figures': {
    wire: 'instagram',
    build: () => mediaFigures.request(INSTAGRAM, [MEDIUM]),
    read: (r) => mediaFigures.read(r, [MEDIUM]),
    needs: ['data'],
  },
};
