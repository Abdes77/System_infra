// @vitest-environment node
// The shared suite can fail: a fault planted in the functions makes the case fail that is there for it. And
// the cases depend neither on each other nor on their order.
import { describe, expect, it } from 'vitest';
import type { UnitsApi, UnitsHandles } from '../../src/index.ts';
import {
  pretendedHarness,
  type UnitsBench,
  type UnitsCase,
  type UnitsHarness,
  unitsSuite,
} from '../../src/testing/index.ts';

type Bench = UnitsBench<UnitsHandles>;

/** The stand-in with some of its functions replaced. */
function withFault(fault: (b: Bench) => Partial<UnitsApi>): UnitsHarness<UnitsHandles> {
  const sound = pretendedHarness();
  return {
    async open(r) {
      const bench = await sound.open(r);
      return { ...bench, api: { ...bench.api, ...fault(bench) } };
    },
  };
}

/** The cases that fail, with what they say. */
async function failures(cases: UnitsCase[]): Promise<Map<string, string>> {
  const failed = new Map<string, string>();
  for (const c of cases) {
    try {
      await c.run();
    } catch (error) {
      failed.set(c.name, (error as Error).message);
    }
  }
  return failed;
}

describe('the shared suite finds a planted fault', () => {
  it('a receiveUnit that ignores the key', async () => {
    let calls = 0;
    const harness = withFault(({ api }) => ({
      receiveUnit: (c, i) => {
        calls += 1;
        return api.receiveUnit(c, { ...i, key: `${i.key}-${calls}` });
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual([
      '10.2 the same key: receiveUnit, a unit we did not have',
      '10.2 the same key: receiveUnit, an arrival',
    ]);
    expect([...failed.values()]).toEqual(['already_ours', 'already_ours']);
  });

  it('a unitSales that gives a hidden price as null', async () => {
    const harness = withFault(({ api }) => ({
      unitSales: async (ctx, ids) =>
        (await api.unitSales(ctx, ids)).map((p) => ({ ...p, salePrice: p.salePrice ?? null })),
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual([
      '10.2 hidden: a price is absent, and null where there is none',
    ]);
    expect([...failed.values()][0]).toBe(
      'no price, without sale_price: is [null,null,null], should be ["absent",null,null]',
    );
  });

  it('late costs that go to the buyer’s holding', async () => {
    const harness = withFault(({ api }) => {
      const wrong = new Map<string, string>();
      return {
        addUnitCost: async (c, i) => {
          const answer = await api.addUnitCost(c, i);
          const [holding] = (await api.unitHoldings({}, [i.unitId])).filter((h) => h.to === null);
          if (!i.holdingId && holding) wrong.set(answer.id, holding.id);
          return answer;
        },
        unitCostEntries: async (ctx, ids) =>
          (await api.unitCostEntries(ctx, ids)).map((e) => ({
            ...e,
            holdingId: wrong.get(e.id) ?? e.holdingId,
          })),
      };
    });
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toContain(
      'D21 the day decides: a bill after the sale is never the buyer’s',
    );
    for (const message of failed.values()) expect(message).toMatch(/^the holding/);
  });
});

describe('the cases stand alone', () => {
  it('pass in reversed order, and a second time', async () => {
    const cases = unitsSuite(pretendedHarness()).reverse();
    expect([...(await failures(cases))]).toEqual([]);
    expect([...(await failures(cases))]).toEqual([]);
  });

  it('have names of their own that begin with their source', () => {
    const names = unitsSuite(pretendedHarness()).map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^(D\d+a?|10\.2|3\.2|section 18|TIP9)[ ,]/);
  });

  it('close their bench, also when they fail', async () => {
    let open = 0;
    const sound = pretendedHarness();
    const harness: UnitsHarness<UnitsHandles> = {
      async open(r) {
        const bench = await sound.open(r);
        open += 1;
        return {
          ...bench,
          fields: async () => null,
          close: async () => {
            open -= 1;
          },
        };
      },
    };
    const failed = await failures(unitsSuite(harness));
    expect(failed.size).toBeGreaterThan(60);
    expect(open).toBe(0);
  });
});

describe('the bench of the stand-in', () => {
  it('has another rate on each of the last 40 days, and none for the other currency', async () => {
    const bench = await pretendedHarness().open();
    const { withRate, withoutRate } = bench.otherCurrency;
    const amounts = new Set<number | undefined>();
    for (let n = 0; n < 40; n += 1) {
      const at = new Date(Date.parse(`${bench.today}T00:00:00Z`) - n * 86_400_000);
      const day = at.toISOString().slice(0, 10);
      amounts.add((await bench.convert({ amount: 10_000, currency: withRate }, day))?.amount);
      expect(await bench.convert({ amount: 1, currency: withoutRate }, day)).toBeNull();
    }
    expect(amounts.size).toBe(40);
  });

  it('keeps nothing of a change that fails', async () => {
    const bench = await pretendedHarness().open();
    const id = bench.newId();
    const failing = bench.change(async (c) => {
      await bench.api.receiveUnit(c, {
        unitId: id,
        profile: { classKey: bench.classes.plain },
        identifiers: [],
        branchId: null,
        legalEntityId: bench.legalEntities[0],
        holder: 'own',
        source: bench.party(1),
        key: bench.newId(),
      });
      throw new Error('stop');
    });
    await expect(failing).rejects.toThrow('stop');
    expect([await bench.fields(id), await bench.events()]).toEqual([null, []]);
  });
});
