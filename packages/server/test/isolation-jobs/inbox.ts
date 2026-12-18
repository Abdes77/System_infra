// The isolation entry of `inbox.ingest` (packages/server/test/isolation-jobs/README.md; design
// part 36 section 6): the job runs on the event `inbox.message.staged`, which names only a
// message id. It reads the staged row of that id in the run's tenant only, so A's event naming an
// id of A that has no staged row ends without a write, and the same event naming B's record id or
// C's tenant id finds nothing in A: nothing of B or C is read or changed. The job writes only
// tenant rows and records of A, so it has no `produced`.
//
// The scheduled job `inbox.email.poll` runs on its queued topic with an empty payload (a schedule
// gives it none, and it reads no payload): it reads the email channels of the run's tenant only
// and writes their rows, their staged messages and their notifications in A only, so nothing of B
// or C is read or changed. Its mail goes to the channels' own mailboxes through the mail port;
// A's channels in this case have none to read, so it produces nothing outside the tenant tables.
//
// `inbox.send` runs on its queued topic `job.inbox.send`, which names only a message id. It reads
// the outbound row of that id in the run's tenant only, so A's event naming an id of A that has no
// outbound row ends without a write, and the same event naming B's record id (with B's tenant id
// beside it) or C's tenant id finds nothing in A: nothing of B or C is read, sent or changed. Its
// parts go out through A's own channels only; with no row there is nothing to send.
//
// The schedule `inbox.sweep` runs on its queued topic with an empty payload (it reads none): it
// reads and writes the rows of `tenant.inbox_messages` of the run's tenant only, and its events
// name A's message ids only, so nothing of B or C is read or changed.
//
// The schedule `inbox.routes.reconcile` runs on its queued topic with an empty payload: it reads
// A's routes through `platform_api.inbox_routes_of(A)` and A's channel rows, releases and claims
// routes for A only, and writes A's channel rows. What it produced outside the tenant tables is
// A's routes in `platform.inbox_routes`, which must name nothing of B or C.
//
// `inbox.whatsapp.templates.sync` (TINB2S07) runs on its queued topic, daily with an empty payload
// and on the sync procedure's event `{ channelId }`. It reads the WhatsApp channels of the run's
// tenant only (a `channelId` is looked up among A's channels), so the event naming B's record id,
// B's tenant id or C's tenant id finds no channel and reads, calls and changes nothing of B or C.
// What it writes is A's rows of `tenant.inbox_wa_templates`, A's connector call records and A's
// audit rows; A's channels in this case have none, so it produces nothing outside the tenant
// tables.
//
// `inbox.media.fetch` (TINB2S08b) runs on its queued topic `job.inbox.media.fetch`, which names a
// message id, a command id and the items to fetch. It reads the inbound row of that id in the
// run's tenant only: an id of A without a stored row ends without a write, and the same event
// naming B's record id (with B's tenant id beside it), B's file ids as stored items, or C's tenant
// id finds nothing in A, so no row or file of B or C is read, downloaded, stored or attached. Its
// downloads go through A's own channel connections only, and the files it stores are A's
// (`tenant.file_objects` and the object store under A's tenant id); with no row there is none.
import { platformApi } from '@erp/db';
import type { JobInputs } from './types.ts';

const TOPIC = 'inbox.message.staged';
const POLL_TOPIC = 'job.inbox.email.poll';
const SEND_TOPIC = 'job.inbox.send';
const SWEEP_TOPIC = 'job.inbox.sweep';
const RECONCILE_TOPIC = 'job.inbox.routes.reconcile';
const TEMPLATES_TOPIC = 'job.inbox.whatsapp.templates.sync';
const MEDIA_TOPIC = 'job.inbox.media.fetch';

/** The items of a media event: a stored file of `fileId`, a WhatsApp media id and a Meta URL. */
const mediaItems = (fileId: string) => [
  {
    index: 0,
    kind: 'image',
    type: 'image/png',
    name: 'roof.png',
    size: 33,
    source: { type: 'storage', fileId },
  },
  {
    index: 1,
    kind: 'image',
    type: 'image/jpeg',
    name: null,
    size: null,
    source: { type: 'provider_media', mediaId: '1003383421387256' },
  },
  {
    index: 2,
    kind: 'image',
    type: null,
    name: null,
    size: null,
    source: { type: 'url', url: 'https://scontent.xx.fbcdn.net/v/roof.png?oh=1' },
  },
];

export const jobs: JobInputs = {
  'inbox.ingest': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { messageId: a.recordId } },
      { topic: TOPIC, payload: { messageId: b.recordId } },
      { topic: TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
  'inbox.email.poll': {
    events: ({ b, c }) => [
      { topic: POLL_TOPIC, payload: {} },
      { topic: POLL_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: POLL_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
  'inbox.send': {
    events: ({ a, b, c }) => [
      { topic: SEND_TOPIC, payload: { messageId: a.recordId } },
      { topic: SEND_TOPIC, payload: { messageId: b.recordId } },
      { topic: SEND_TOPIC, payload: { messageId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: SEND_TOPIC, payload: { messageId: c.tenantId } },
    ],
  },
  'inbox.sweep': {
    events: ({ b, c }) => [
      { topic: SWEEP_TOPIC, payload: {} },
      { topic: SWEEP_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: SWEEP_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
  'inbox.routes.reconcile': {
    events: ({ b, c }) => [
      { topic: RECONCILE_TOPIC, payload: {} },
      { topic: RECONCILE_TOPIC, payload: { tenantId: b.tenantId } },
      { topic: RECONCILE_TOPIC, payload: { tenantId: c.tenantId } },
    ],
    produced: ({ a }) => platformApi().inbox_routes_of(a.tenantId),
  },
  'inbox.media.fetch': {
    events: ({ a, b, c }) => [
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: a.recordId,
          commandId: a.spareRecordId,
          items: mediaItems(a.unscannedFileId),
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: b.recordId,
          commandId: a.spareRecordId,
          items: mediaItems(b.attachmentFileId),
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: b.spareRecordId,
          commandId: a.spareRecordId,
          items: mediaItems(b.unscannedFileId),
          tenantId: b.tenantId,
        },
      },
      {
        topic: MEDIA_TOPIC,
        payload: {
          messageId: c.tenantId,
          commandId: a.spareRecordId,
          items: mediaItems(c.tenantId),
        },
      },
    ],
  },
  'inbox.whatsapp.templates.sync': {
    events: ({ a, b, c }) => [
      { topic: TEMPLATES_TOPIC, payload: {} },
      { topic: TEMPLATES_TOPIC, payload: { channelId: a.recordId } },
      { topic: TEMPLATES_TOPIC, payload: { channelId: b.recordId } },
      { topic: TEMPLATES_TOPIC, payload: { channelId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: TEMPLATES_TOPIC, payload: { tenantId: c.tenantId } },
    ],
  },
};
