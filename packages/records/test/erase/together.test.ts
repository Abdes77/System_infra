// An erasure beside other writes of the same record (step T12IS03): a save never brings a value back
// unless its client had seen the emptied record, and nothing of a unique value is left by a job that
// builds the keys at that moment.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import { ConflictError } from '../../src/index.ts';
import { byId, idOf, idsOf, STORES, worlds } from './support.ts';

const { world, purge } = worlds();
afterAll(purge);
const ROUNDS = 200;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.each(STORES)('an erasure beside a save, %s storage', (store) => {
  it(`${ROUNDS} rounds, both orders: empty, or saved after it by a client that knew`, async () => {
    const w = await world(store);
    const id = await w.create({ text: 'Roundqx', email: 'roundqx@erase.example.test' });
    const text = idOf(w.type, 'text');
    const save = (expectedVersion: number, value: string) =>
      w.storeOf().update(w.type.id, id, { expectedVersion, values: byId(w.type, { text: value }) });
    const seen = { conflict: 0, before: 0, after: 0 };
    for (let n = 0; n < ROUNDS; n += 1) {
      await save(await w.version(id), `Filled ${n}`);
      const known = await w.version(id);
      let based = known;
      const erasing = () => w.erase({ id, fieldIds: [text] });
      const saving = async () => {
        // Every fourth client opens the record a little later: it may know the emptied one.
        if (n % 4 === 3) {
          await pause(n % 32);
          based = (await w.storeOf().get(w.type.id, id))?.version as number;
        }
        return save(based, `Late ${n}`).then(
          (row) => row.version,
          (e: unknown) => {
            if (e instanceof ConflictError) return null;
            throw e;
          },
        );
      };
      const first = n % 2 === 0 ? erasing() : saving();
      if (n % 5 === 0) await pause(1);
      const second = n % 2 === 0 ? saving() : erasing();
      const [a, b] = await Promise.all([first, second]);
      const saved = (n % 2 === 0 ? b : a) as number | null;
      const erased = ((n % 2 === 0 ? a : b) as Awaited<ReturnType<typeof erasing>>).events[0]
        ?.payload as { version: number };
      const now = (await w.storeOf().get(w.type.id, id))?.values[text] ?? null;
      if (saved === null || saved < erased.version) {
        expect([n, now]).toEqual([n, null]);
        seen[saved === null ? 'conflict' : 'before'] += 1;
      } else {
        expect([n, now]).toEqual([n, `Late ${n}`]);
        expect(based).toBeGreaterThanOrEqual(erased.version);
        seen.after += 1;
      }
    }
    // Each of the three was there, else the rounds prove nothing.
    for (const [what, count] of Object.entries(seen))
      expect([what, count > 0]).toEqual([what, true]);
  }, 120_000);
});

describe('an erasure beside the job that builds unique keys', () => {
  it('waits for its page and leaves no key of the value', async () => {
    const w = await world('split');
    const id = await w.create({ text: 'Keyqx', email: 'keyqx@erase.example.test' });
    const [text] = idsOf(w.type, 'text') as [string];
    const keys = async () =>
      (await w.rowsOf('record_unique_keys')).record_unique_keys?.filter((k) => k.includes(text));
    expect(await keys()).toHaveLength(1);
    // A page as the job runs it: it holds the lock of the field, has read the value, and writes its
    // key last. The key of the save is gone, as before the build.
    let go: () => void = () => {};
    const gate = new Promise<void>((r) => {
      go = r;
    });
    let ready: () => void = () => {};
    const locked = new Promise<void>((r) => {
      ready = r;
    });
    const page = commitChange(w.db, {
      actor: { userId: null, staffId: null, requestId: 'test.page' },
      action: 'test.page',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(`select pg_advisory_xact_lock(hashtextextended($1::text, 0))`, [
          `records.unique.field:${text}:${tx.tenantId}`,
        ]);
        const gone = await tx.query(
          `delete from tenant.record_unique_keys
            where tenant_id = $1::uuid and field_id = $2::uuid returning value_hash, type_id`,
          [tx.tenantId, text],
        );
        ready();
        await gate;
        await tx.query(
          `insert into tenant.record_unique_keys (tenant_id, field_id, value_hash, type_id, record_id)
           values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid)`,
          [tx.tenantId, text, gone[0]?.value_hash, gone[0]?.type_id, id],
        );
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.page', payload: {} }],
    });
    await locked;
    let ended = false;
    const erasing = w.erase({ id, fieldIds: [text] }).then((r) => {
      ended = true;
      return r;
    });
    await pause(300);
    expect(ended).toBe(false);
    go();
    await page;
    expect((await erasing).found).toBe(true);
    expect(await keys()).toEqual([]);
  });
});
