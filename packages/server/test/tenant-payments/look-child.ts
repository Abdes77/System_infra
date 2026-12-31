// A worker of its own process that runs the jobs waiting in one queue (look.test.ts), so that the
// test can kill it with SIGKILL. Started as `node --import tsx look-child.ts '<json>'` with the
// environment of the tests and STRIPE_MOCK_URL set to the test's stand-in. `{ schema, killed }`: the
// queue's schema, and where the process ends: `before` (Stripe has answered, everything is written
// and not committed) or `after` (the commit is done, and the queue does not know it). It prints
// `running <pid>` first; a line `finished` means that nothing killed it.
import { registerPreCommitCheck } from '@erp/db';
import { openQueue } from '@erp/db/queue';
import { jobByName, runJob } from '@erp/jobs';
import { registerServerJobs } from '../../src/index.ts';
import { PAYMENTS_LOOK_JOB } from '../../src/tenant-payments/jobs.ts';
// Defines the purpose of the test's payments.
import './payments-rig.ts';

const { schema, killed } = JSON.parse(process.argv[2] ?? '{}') as {
  schema: string;
  killed: 'before' | 'after';
};
/** Not left after the signal: the event loop does not turn again. */
const end = () => {
  process.kill(process.pid, 'SIGKILL');
  return new Promise<void>((resolve) => setTimeout(resolve, 1_000));
};
registerServerJobs();
const look = jobByName(PAYMENTS_LOOK_JOB);
if (look === undefined) throw new Error('the job is not registered');
if (killed === 'before') registerPreCommitCheck(end);
else {
  const { handler } = look;
  look.handler = (ctx) =>
    handler({
      ...ctx,
      async commit(change) {
        const result = await ctx.commit(change);
        await end();
        return result;
      },
    });
}
const queue = await openQueue({ schema });
const jobs = await queue.fetch('automation', { batchSize: 10 });
console.log(`running ${process.pid}`);
for (const job of jobs) await runJob(job, { queue });
console.log('finished');
process.exit(0);
