// The isolation entry of `knowledge.crawl` (packages/server/test/isolation-jobs/README.md; design
// part 37 section 5; autobuild/SPEC.md Q37.9): the job runs on its queued topic
// `job.knowledge.crawl`, which names only a source id. It reads the source of that id in the
// run's tenant only (`ctx.db`), so A's event naming an id of A that is no source ends without a
// write, and the same event naming B's record id (with B's tenant id beside it) or C's tenant id
// finds nothing in A: nothing of B or C is read, requested or changed. With no source there is no
// call through the gate, and the job writes only tenant rows of A, so it has no `produced`.
import type { JobInputs } from './types.ts';

const CRAWL_TOPIC = 'job.knowledge.crawl';

export const jobs: JobInputs = {
  'knowledge.crawl': {
    events: ({ a, b, c }) => [
      { topic: CRAWL_TOPIC, payload: { sourceId: a.recordId } },
      { topic: CRAWL_TOPIC, payload: { sourceId: b.recordId } },
      { topic: CRAWL_TOPIC, payload: { sourceId: b.spareRecordId, tenantId: b.tenantId } },
      { topic: CRAWL_TOPIC, payload: { sourceId: c.tenantId } },
    ],
  },
};
