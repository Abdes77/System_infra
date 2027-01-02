// The staff tasks `tenants.postedDocuments` and `tenants.reopen` (track T12H): what `tenants.delete`
// (`../../procedures/delete.ts`) asks a tenant's database before there is an operation, and what
// `tenants.reopen` (`../../procedures/reopen.ts`) leaves to be done there once the workspace is open.
//
// Neither writes a row in the tenant's log, and neither asks whether a deletion runs or has begun: the
// first answers a number and nothing else, and a tenant that a failed deletion closed takes no row, so
// its deletion could never be asked for again; the second reads ids and topics of events only, and its
// change logs itself (`jobs.rebuild`).
import { scrubError } from '@erp/server/adapters';
import { countPosted } from '../../lifecycle/documents.ts';
import { sendWaitingEvents } from '../../lifecycle/waiting-events.ts';
import { conflict } from '../access-log.ts';
import { registerStaffTaskKind } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

interface TenantInput {
  tenantId: string;
}

registerStaffTaskKind<TenantInput, { posted: number }>({
  name: 'tenants.postedDocuments',
  permission: 'tenants.write',
  access: null,
  mode: 'read',
  tenantOf: knownTenant,
  async run(_input, context) {
    const tenantId = loggedTenant(context);
    try {
      return { output: { posted: await countPosted(tenantId) } };
    } catch (error) {
      // No clear number, whatever the reason: the deletion is refused, and that is an answer, no failure.
      console.error(
        `lifecycle: posted_documents.unreadable tenant ${tenantId} ${scrubError(error)}`,
      );
      throw conflict('posted_unreadable');
    }
  },
});

registerStaffTaskKind<TenantInput, { ok: true }>({
  name: 'tenants.reopen',
  permission: 'tenants.write',
  access: null,
  mode: 'write',
  // An earlier opening may have read the events already that have come since.
  perRequest: true,
  tenantOf: knownTenant,
  async run(_input, context) {
    await sendWaitingEvents(loggedTenant(context), true);
    return { output: { ok: true } };
  },
  // Nobody waits for the answer, so the log says what was not done; `pnpm jobs:rebuild` does it.
  async withoutAnswer({ tenantId }) {
    console.error('tenants.reopen_events_failed', { tenantId, code: 'task_without_answer' });
  },
});
