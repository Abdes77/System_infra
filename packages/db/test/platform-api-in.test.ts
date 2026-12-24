// `platformApiIn(tx)` (TAB3S03c): the functions of `platformApi` over a transaction that is open
// already. It sees what the transaction wrote, says a refusal as `platformApi` does, and takes no
// connection of its own: the pool of a role has 4, and a transaction that waited for a fifth one
// would wait for ever.
import { describe, expect, it } from 'vitest';
import { PlatformApiError, type SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { authDb, platformApi, platformApiIn } from '../src/platform-api.ts';

const db = authDb('admin');
class RolledBack extends Error {}
/** Runs `fn` in a transaction that is rolled back. */
async function rolledBack<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  let result: { value: T } | undefined;
  await db
    .transaction(async (tx) => {
      result = { value: await fn(tx) };
      throw new RolledBack();
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error;
    });
  return (result as { value: T }).value;
}

describe('platformApiIn', () => {
  it('has every function of platformApi', () => {
    const names = Object.keys(platformApi('admin'));
    expect(names.length).toBeGreaterThan(50);
    expect(Object.keys(platformApiIn(db))).toEqual(names);
  });

  it('sees what its transaction wrote, which nobody else does, and writes in it', async () => {
    const name = `test.${newId()}`;
    const seen = await rolledBack(async (tx) => {
      const api = platformApiIn(tx);
      await api.job_cursor_set(name, 'first');
      return [await api.job_cursor_get(name), await platformApi('admin').job_cursor_get(name)];
    });
    expect(seen).toEqual(['first', null]);
    expect(await platformApi('admin').job_cursor_get(name)).toBeNull();
  });

  it('answers as platformApi does, also without parameters', async () => {
    const [inside, outside] = await rolledBack(async (tx) => [
      await platformApiIn(tx).plans_public(),
      await platformApi('admin').plans_public(),
    ]);
    expect(inside).toEqual(outside);
    expect(await rolledBack((tx) => platformApiIn(tx).design_default())).toBe(
      await platformApi('admin').design_default(),
    );
  });

  it('a refusal of a function is a PlatformApiError', async () => {
    const errorOf = (call: Promise<unknown>) =>
      call.then(
        () => null,
        (error: unknown) => error,
      );
    const outside = await errorOf(platformApi('admin').tenant_set_plan(newId(), 'none'));
    const inside = await errorOf(
      db.transaction((tx) => platformApiIn(tx).tenant_set_plan(newId(), 'none')),
    );
    expect(outside).toBeInstanceOf(PlatformApiError);
    expect(inside).toBeInstanceOf(PlatformApiError);
    expect(inside).toEqual(outside);
  });

  it('refuses the function that needs a transaction of its own, and its transaction goes on', async () => {
    const after = await rolledBack(async (tx) => {
      const api = platformApiIn(tx);
      await expect(api.handoff_staff_allowed(newId())).rejects.toThrow(/transaction of its own/);
      return api.design_default();
    });
    expect(after).toBe(await platformApi('admin').design_default());
  });

  it('eight transactions at once, of which four hold every connection, all end', {
    timeout: 20_000,
  }, async () => {
    // Each waits until four are open: from then on the pool has no connection left.
    let open = 0;
    let allOpen = () => {};
    const four = new Promise<void>((resolve) => {
      allOpen = resolve;
    });
    const answers = await Promise.all(
      Array.from({ length: 8 }, () =>
        db.transaction(async (tx) => {
          open += 1;
          if (open === 4) allOpen();
          await four;
          return platformApiIn(tx).experiment_off('test.none', null);
        }),
      ),
    );
    expect(new Set(answers).size).toBe(1);
  });
});
