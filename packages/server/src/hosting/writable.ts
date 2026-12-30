// Whether a tenant's database takes a write now, asked before something that cannot be taken back is
// done elsewhere: a change in the sign-in library's own tables whose audit row follows it, a call to an
// outside system, a question to a model (TS6DS10c; design part 30, 2.4). While the workspace moves, the
// refusal then comes first and nothing is half done. A move that begins between the question and the
// write is still possible: the write is refused then, as before.
import { type Actor, commitChange, type TenantDb } from '@erp/db';

/** Ends the write of `assertTenantWritable` once the database has let it in; never leaves it. */
class Writable extends Error {}

/**
 * Resolves when the tenant's database takes writes; throws its refusal otherwise (`TenantMovingError`,
 * `TenantMovedError`, `TenantNotHostedError` of `@erp/db`, which every API answers with
 * `TENANT_MOVING`). A `commitChange` that ends itself before its change: `hosting.enter` has decided by
 * then, and nothing is written, neither an audit row nor an event.
 */
export async function assertTenantWritable(db: TenantDb, actor: Actor): Promise<void> {
  try {
    await commitChange(db, {
      actor,
      action: 'hosting.writable',
      object: { kind: 'tenant', id: db.tenantId },
      authorize: async () => {},
      validate: async () => {
        throw new Writable();
      },
      apply: async () => {},
      audit: () => ({}),
      events: () => [],
    });
  } catch (error) {
    if (!(error instanceof Writable)) throw error;
  }
}
