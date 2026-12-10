// The isolation entry of `comments.notify` (packages/server/test/isolation-jobs/README.md): the
// job runs on the queued topic `job.comments.notify`, payload `{ id: <comment id> }` (the key is
// `id`, see docs/DECISIONS.md, T07CS04). A's event names A's comment (the valid event: it mentions
// A's member, who is told); the others name B's comment and C's tenant in its place. The job reads
// the comment of the payload in A only, so B's and C's ids find nothing and nothing of B or C
// changes. What it produced is the fake inbox of A's member, the one the mention reaches: the
// email is built under the member's record store and holds nothing of B or C.
import { readFakeInbox } from '../../src/adapters/email.ts';
import type { JobInputs } from './types.ts';

const TOPIC = 'job.comments.notify';

export const jobs: JobInputs = {
  'comments.notify': {
    events: ({ a, b, c }) => [
      { topic: TOPIC, payload: { id: a.commentId } },
      { topic: TOPIC, payload: { id: b.commentId } },
      { topic: TOPIC, payload: { id: c.tenantId } },
    ],
    produced: ({ a }) => readFakeInbox(`member.${a.subdomain}@example.test`),
  },
};
