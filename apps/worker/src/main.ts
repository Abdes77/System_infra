// `pnpm worker`: the client worker (docs/design/part-02.md sections 2.7 and 4, "Processes"). It
// runs the jobs of queues `interactive`, `automation`, `bulk`, `pdf` and `webhooks` as the client
// role, dispatches the due pointers once a second, records the final failures, and writes its
// heartbeat every 10 seconds. Start it with `node --import tsx` (the `tsx` command would put a
// wrapper process in front of it). It refuses to start, with one line on stderr and exit code 1, under a
// database role that could see across tenants or without the queue's connection URL; in a regional
// deployment (`APP_REGION`), which may have no tenant database yet, it waits without one.
import { assertSafeDbRole, setTransactionLimitMs, UnsafeDbRoleError } from '@erp/db';
import { assertDispatchConfigured } from '@erp/db/queue';
import { startWorker, stopOnSignal } from '@erp/jobs';
import { registerServerJobs } from '@erp/server';
import { assertTaxProviderConfig } from '@erp/server/adapters';
import { setTemplateProfiles } from '@erp/server/intake/template-profiles';
import { PROFILES } from '../../../templates/crm/intake/connected.ts';

setTransactionLimitMs(30000); // a worker's transaction limit (design part-02 2.10)
try {
  await assertSafeDbRole('client');
  assertDispatchConfigured();
  assertTaxProviderConfig();
} catch (error) {
  const reason =
    error instanceof UnsafeDbRoleError
      ? `unsafe database role (${error.reason})`
      : error instanceof Error
        ? error.message
        : String(error);
  console.error(`worker refuses to start: ${reason}`);
  process.exit(1);
}

// What the import knows of other systems: `packages/server` reads no template itself.
setTemplateProfiles(PROFILES);
registerServerJobs();
const worker = await startWorker({
  role: 'client',
  kind: 'worker',
  queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'],
  dispatch: true,
  build: process.env.BUILD_ID?.trim() || null,
});
stopOnSignal(worker);
