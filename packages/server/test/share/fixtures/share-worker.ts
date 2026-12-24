// A worker process that mails shares, for packages/server/test/share/kill.slow.test.ts (step
// TAS5S09r), started as the product starts one: `node --import tsx` (so a SIGKILL reaches the
// worker, not a wrapper). Argument: `ShareWorkerConfig` as JSON. It sets the worker's transaction
// limit, defines the send job with a `cut` of its own, starts the client worker on the scratch
// queue of the test and stops on SIGTERM like `pnpm worker`.
//
// The provider is the real Resend driver. This process alone replaces its own `fetch`: calls to
// Resend go to the server of the test, every other host is refused. The product has no switch for it.
import type { BlockNode } from '@erp/config';
import { setTransactionLimitMs } from '@erp/db';
import { startWorker, stopOnSignal } from '@erp/jobs';
import type { ScreenTree } from '../../../src/share/page.ts';
import { type CutForSender, defineScreensShareSend } from '../../../src/share/send.ts';

export interface ShareWorkerConfig {
  /** The scratch queue's pg-boss schema. */
  schema: string;
  /** Every tenant of the test: the worker serves and expires the jobs of these only. */
  tenantIds: string[];
  /** The test's server in the place of the provider. */
  providerUrl: string;
  leaseMs: number;
}

const RESEND = 'https://api.resend.com';

/** The stored screen as it is, whose root block names its one record type. */
const cut: CutForSender = async (_access, _features, screen) => {
  const tree = screen as unknown as ScreenTree;
  const { typeId } = (tree.root as BlockNode).settings as { typeId: string };
  return { screen: tree, removed: 0, typeIds: [typeId] };
};

setTransactionLimitMs(30000);
const config = JSON.parse(process.argv[2] ?? '{}') as ShareWorkerConfig;

process.env.RESEND_API_KEY = 're_test_key';
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== RESEND) throw new Error('share-worker: only the mail provider may be called');
  return realFetch(`${config.providerUrl}${url.pathname}${url.search}`, init);
};

defineScreensShareSend({ cut, leaseMs: config.leaseMs });
const worker = await startWorker({
  role: 'client',
  kind: 'worker',
  queues: ['interactive', 'automation', 'bulk'],
  dispatch: true,
  build: null,
  schema: config.schema,
  databaseIds: ['main'],
  tenantIds: config.tenantIds,
  superviseIntervalSeconds: 1,
  stopGraceMs: 10_000,
});
stopOnSignal(worker);
console.log(`ready ${process.pid}`);
