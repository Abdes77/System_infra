// `proposeChanges` (Q41.1159, step TADSS15b): the one way for plans, policies, tests and staff to hand
// changes in. What a caller may not decide by itself is refused here: `safety` passes every mode and every
// check, and `runner` passes the modes, so neither may ever be a way to raise; a removal has no way back.
// The rest is `writeChanges`, and what a change may spend is judged at the claim.
import { type Change, changeKey } from '@erp/ads';
import { type Actor, type TenantDb, type TenantWriteTx, ValidationError } from '@erp/db';
import { commitUnless, NoChange } from '../accounts/rows.ts';
import { adsNow } from '../core/clock.ts';
import { lockSettings } from '../core/settings.ts';
import {
  changesAudit,
  parseChanges,
  refuseChange,
  runnerBasis,
  type WrittenChange,
  writeChanges,
} from './write.ts';

/** The most changes of one call. */
export const PROPOSE_LIMIT = 200;

/** Refuses a change by who asks for it and what it is; the ids are looked at later. */
function checkBasis({ basis, action }: Change, index: number, actor: Actor): void {
  const refuse = (code: string) => refuseChange(index, code, 'basis');
  if (basis.kind === 'safety') throw refuse('safety');
  // Whoever asks: a campaign of an account that is left is removed by `removeLeaving` alone.
  if (action.kind === 'set_status' && action.status === 'removed') throw refuse('removed');
  // `staff` passes the modes `approve` and `suggest`, so it is one of our staff who asks.
  if (basis.kind === 'staff' && actor.staffId === null) throw refuse('staff');
  if (basis.kind !== 'runner') return;
  const isPause = action.kind === 'set_status' && action.status === 'paused';
  if (!isPause || action.objectId === null) throw refuse('runner');
  // Which number the pause gets is the journal's to say.
  if (basis.day.includes(':')) throw refuse('runner');
}

/** Refuses a change of basis `runner` of anything but an ad of ours, by its index. */
async function checkOurAds(tx: TenantWriteTx, changes: readonly Change[]): Promise<void> {
  const asked = changes.flatMap(({ basis, action }, index) =>
    basis.kind === 'runner' && 'objectId' in action ? [{ index, id: action.objectId }] : [],
  );
  if (asked.length === 0) return;
  const rows = await tx.query<{ id: string }>(
    `select id from tenant.ads_objects
      where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'ad' and ours`,
    [tx.tenantId, asked.map(({ id }) => id)],
  );
  const ours = new Set(rows.map(({ id }) => id));
  for (const { index, id } of asked) {
    if (id === null || !ours.has(id)) throw refuseChange(index, 'not_found', 'action.objectId');
  }
}

/** The pause of an ad with the number it needs today: the plain day, unless that key has had its turn. */
async function numbered(tx: TenantWriteTx, change: Change, now: string): Promise<Change> {
  const { accountId, action, basis } = change;
  if (basis.kind !== 'runner') return change;
  const next = await runnerBasis(tx, { accountId, action, day: basis.day, cause: null, now });
  if (next === null) return change;
  return { ...change, basis: next, key: changeKey(accountId, next, action) };
}

/**
 * Hands at most 200 changes in, and answers in their order what became of each, with the key it has. One
 * bad change refuses the whole list with a `ValidationError` whose path is `changes.<its index>`, and
 * nothing is written. A change that is there already is not written twice, and a call that has only such
 * ones writes nothing at all. Every change is written `ready`: the claim asks the modes and the guard, and
 * makes it a proposal where a person decides.
 *
 * The caller has asked whether the actor may do this. `planId`: the plan of changes whose basis is no
 * plan, such as an ad that a test makes under a group of the plan.
 */
export async function proposeChanges(
  db: TenantDb,
  actor: Actor,
  changes: readonly Change[],
  options: { planId?: string } = {},
): Promise<WrittenChange[]> {
  if (Array.isArray(changes) && changes.length > PROPOSE_LIMIT) {
    throw new ValidationError([{ path: 'changes', code: 'too_many' }]);
  }
  const parsed = parseChanges(changes);
  for (const [index, change] of parsed.entries()) {
    checkBasis(change, index, actor);
    // Before the number of a pause makes a new key out of it.
    if (change.key !== changeKey(change.accountId, change.basis, change.action)) {
      throw refuseChange(index, 'key', 'key');
    }
  }
  if (parsed.length === 0) return [];
  const now = adsNow();
  const { written } = await commitUnless(db, {
    actor,
    action: 'advertising.changes.write',
    object: { kind: 'ads_changes', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockSettings(tx);
      await checkOurAds(tx, parsed);
      const asked: Change[] = [];
      for (const change of parsed) asked.push(await numbered(tx, change, now));
      // Who decided each is its basis: what may set a change back hangs on it.
      const planId = options.planId ?? null;
      const written = await writeChanges(tx, { changes: asked, state: 'ready', now, planId });
      const result = { asked, written };
      if (written.every(({ outcome }) => outcome === 'there')) throw new NoChange(result);
      return result;
    },
    audit: ({ asked, written }) => changesAudit(asked, written),
    events: ({ written }) => [
      {
        topic: 'advertising.changes.written',
        payload: {
          changeIds: written.flatMap(({ id, outcome }) => (outcome === 'there' ? [] : [id])),
        },
      },
    ],
  });
  return written;
}
