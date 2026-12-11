// The isolation entries of the print jobs (packages/server/test/isolation-jobs/README.md).
// `print.render` runs on its queued topic `job.print.render`. A's event names A's queued output
// (the valid event); the others name A's output with B's logo id (the logo is re-checked as a
// clean logo of A and is not found, so nothing of B is inlined), B's output and C's tenant id in
// place of A's output: the row is read in A only, so B's and C's ids find nothing and nothing of B
// or C changes. What it produced is what the fake renderer kept during the run: A's document,
// built under A's owner's record store, holding nothing of B or C.
// The scheduled job `print.outputs.cleanup` runs on its queued topic with an empty payload (a
// schedule gives it none): it reads and changes the outputs of the run's tenant only.
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import type { JobInputs } from './types.ts';

const RENDER_TOPIC = 'job.print.render';
const CLEANUP_TOPIC = 'job.print.outputs.cleanup';

/** When the render case wrote its events: the fake renderer's documents from then on are its. */
let renderFrom = '';

export const jobs: JobInputs = {
  'print.render': {
    events: ({ a, b, c }) => {
      renderFrom = new Date().toISOString();
      return [
        { topic: RENDER_TOPIC, payload: { outputId: a.printOutputId } },
        { topic: RENDER_TOPIC, payload: { outputId: a.printOutputId, logoFileId: b.fileId } },
        { topic: RENDER_TOPIC, payload: { outputId: b.printOutputId } },
        { topic: RENDER_TOPIC, payload: { outputId: c.tenantId } },
      ];
    },
    produced: async ({ a }) => {
      const made = readFakePdfs().filter((p) => p.at >= renderFrom);
      // The run made A's document: without it the case would prove nothing.
      if (!made.some((p) => p.html.includes(`${a.subdomain} record`))) {
        throw new Error("print.render made no document of A's output");
      }
      return made;
    },
  },
  'print.outputs.cleanup': {
    events: () => [{ topic: CLEANUP_TOPIC, payload: {} }],
  },
};
