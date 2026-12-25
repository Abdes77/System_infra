// Whose turn it is on a tenant's configuration (`turn.ts`; review of chain F's repairs 9, S2, F4):
// a write that holds the published version keeps every configuration write waiting, and a waiting
// one goes before the next such write, however many of them overlap. Both storages.
import { commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { applyDraftOps, getDraft, holdPublishedVersion, publish } from '../../src/server/index.ts';
import { purgeTenants, type Tenant, tenantWith, userActor } from '../contract/helpers.ts';

afterAll(() => purgeTenants());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A short write that holds the published version until `until` is over. */
const holding = (db: TenantDb, until: (version: number | null) => Promise<void>) =>
  commitChange(db, {
    actor: userActor,
    action: 'turntest.write',
    object: { kind: 'test', id: newId() },
    authorize: async (tx: TenantWriteTx) => until(await holdPublishedVersion(tx)),
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [{ topic: 'turntest.write', payload: {} }],
  });
/** A gate: `open()` lets everything that waits for `opened` go on. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open: () => open(), opened };
}

/** One change of the draft of the tenant. */
async function save(t: Tenant) {
  const draft = await getDraft(t.db);
  return applyDraftOps(t.db, userActor, {
    expectedRev: draft?.rev ?? 0,
    ops: [
      {
        op: 'add',
        object: {
          id: newId(),
          kind: 'record_type',
          key: `x_t${newId().slice(-6)}`,
          body: { name: { en: 'T' }, pluralName: { en: 'Ts' }, storage: 'json' },
        },
      },
    ] as never,
  });
}

describe.each([1, 2] as const)('storage %i', (storage) => {
  const fresh = () => tenantWith({ schemaVersion: 1, objects: [] } as never, [], storage);

  it('a publish waits for the write that holds the version, and the next write sees it', async () => {
    const t = await fresh();
    const draft = await save(t);
    const [entered, leave] = [gate(), gate()];
    const seen: (number | null)[] = [];
    const write = holding(t.db, async (version) => {
      seen.push(version);
      entered.open();
      await leave.opened;
    });
    await entered.opened;
    // Whatever locks the state row itself, without asking for its turn, waits too.
    await expect(
      inTenant('admin', t.target, t.tenantId, (c) =>
        c.query('select 1 from tenant.config_state for update nowait'),
      ),
    ).rejects.toThrow(/could not obtain lock/);
    let published = false;
    const publishing = publish(t.db, userActor, {
      baseVersion: draft.baseVersion,
      expectedRev: draft.rev,
    }).then(() => {
      published = true;
    });
    await sleep(300);
    expect(published).toBe(false);
    leave.open();
    await Promise.all([write, publishing]);
    await holding(t.db, async (version) => {
      seen.push(version);
    });
    expect(seen).toEqual([1, 2]);
  });

  it('the turn is per tenant: a tenant whose save waits keeps no other tenant waiting', async () => {
    const [t, other] = [await fresh(), await fresh()];
    const [entered, leave] = [gate(), gate()];
    const holder = holding(t.db, async () => {
      entered.open();
      await leave.opened;
    });
    await entered.opened;
    let saved = false;
    const saving = save(t).then(() => {
      saved = true;
    });
    await sleep(300);
    try {
      // The other tenant's save asks for the exclusive turn, its write for the shared one.
      const others = (async () => {
        const draft = await save(other);
        await publish(other.db, userActor, {
          baseVersion: draft.baseVersion,
          expectedRev: draft.rev,
        });
        await holding(other.db, async () => {});
        return 'done';
      })();
      others.catch(() => {});
      expect(await Promise.race([others, sleep(3_000).then(() => 'waits')])).toBe('done');
      expect(saved).toBe(false);
    } finally {
      leave.open();
      await Promise.all([holder, saving]);
    }
  });

  it('a configuration write that waits goes before the next write that wants the version', async () => {
    const t = await fresh();
    await save(t);
    const [entered, leave] = [gate(), gate()];
    const order: string[] = [];
    const first = holding(t.db, async () => {
      entered.open();
      await leave.opened;
      order.push('first write');
    });
    await entered.opened;
    const saving = save(t).then(() => order.push('draft save'));
    await sleep(300);
    const second = holding(t.db, async () => {
      order.push('second write');
      await sleep(200);
    });
    await sleep(300);
    // It would be in at once if it could pass the save, which waits for the first write.
    expect(order).toEqual([]);
    leave.open();
    await Promise.all([first, saving, second]);
    expect(order[0]).toBe('first write');
    expect(order).toHaveLength(3);
  });
});
