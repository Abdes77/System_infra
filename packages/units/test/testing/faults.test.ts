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

/** The bench of the stand-in with some of its members replaced. */
function withBench(change: (b: Bench) => Partial<Bench>): UnitsHarness<UnitsHandles> {
  const sound = pretendedHarness();
  return {
    async open(r) {
      const bench = await sound.open(r);
      return { ...bench, ...change(bench) };
    },
  };
}

/** The stand-in with some of its functions replaced. */
const withFault = (fault: (b: Bench) => Partial<UnitsApi>) =>
  withBench((bench) => ({ api: { ...bench.api, ...fault(bench) } }));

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

  it('fields that are absent where they should be null', async () => {
    const harness = withBench((bench) => ({
      fields: async (unitId) => {
        const all = await bench.fields(unitId);
        return all && Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null));
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect(failed.get('3.2 back from sold: a unit that never was on sale')).toBe(
      'sale_price, sold_on and sold_internally: is ["(absent)","(absent)",false], should be [null,null,false]',
    );
  });

  it('a unitHolder that names the owner to whom the holder is hidden', async () => {
    const harness = withFault(({ api }) => ({
      unitHolder: async (ctx, id, at) => {
        const [open] = await api.unitHoldings(ctx, [id]);
        return open ? api.unitHolder({}, id, at) : { kind: 'unknown' };
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual([
      'D16 hidden: the party of a holding, the holdings, the identifiers',
    ]);
  });

  it('a closeSalePeriod that takes every reason for a sale', async () => {
    const harness = withFault(({ api }) => ({
      closeSalePeriod: (c, i) => api.closeSalePeriod(c, { ...i, reason: 'sold' }),
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual([
      '10.2 closeSalePeriod: withdrawn, which is no sale',
      '10.2 closeSalePeriod: other, which is no sale',
    ]);
  });

  it('a cost converted into the currency of who bore it', async () => {
    const harness = withFault((bench) => ({
      unitCostEntries: async (ctx, ids) =>
        (await bench.api.unitCostEntries(ctx, ids)).map((e) =>
          e.legalEntityId === bench.foreignEntity ? { ...e, base: null } : e,
        ),
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual([
      'D21 borne by another entity: the holding’s entity has the currency',
    ]);
  });

  it('a purchase cost that is one per unit, not one per holding', async () => {
    const harness = withFault(({ api }) => ({
      unitCostEntries: async (ctx, ids) => {
        const list = await api.unitCostEntries(ctx, ids);
        const standing = list.filter((e) => e.kind === 'purchase' && !e.expected && !e.reversed);
        return list.map((e) =>
          standing.includes(e) && standing.some((o) => o.unitId === e.unitId && o.date > e.date)
            ? { ...e, reversed: true }
            : e,
        );
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toContain(
      'D19 a whole life: bought back, then undone: sale_not_last',
    );
  });

  it('a unitHolders that names the owner to whom the holder is hidden', async () => {
    const harness = withFault(({ api }) => ({
      unitHolders: (_ctx, ids, at) => api.unitHolders({}, ids, at),
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual([
      'D16 hidden: the party of a holding, the holdings, the identifiers',
    ]);
  });

  it('a unitHolder that answers own for a hidden holder', async () => {
    const harness = withFault(({ api }) => ({
      unitHolder: async (ctx, id, at) => {
        const answer = await api.unitHolder(ctx, id, at);
        const seen = await api.unitHolder({}, id, at);
        // Only where the holdings are seen, so that it is the party that is hidden.
        const holdings = await api.unitHoldings(ctx, [id]);
        const hidden = answer.kind === 'unknown' && seen.kind === 'other' && holdings.length > 0;
        return hidden ? { kind: 'own' } : answer;
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toContain(
      'D16 hidden: the party of a holding, the holdings, the identifiers',
    );
  });

  it('a decision that ends every hold of the unit', async () => {
    const harness = withBench((bench) => {
      const holds = new Map<string, string[]>();
      return {
        api: {
          ...bench.api,
          placeUnitHold: async (c, i) => {
            const placed = await bench.api.placeUnitHold(c, i);
            holds.set(i.unitId, [...(holds.get(i.unitId) ?? []), placed.id]);
            return placed;
          },
        },
        decideHold: async (holdId) => {
          const all = [...holds.values()].find((ids) => ids.includes(holdId)) ?? [];
          for (const id of all) await bench.decideHold(id);
        },
      };
    });
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual(['D23 a hold stops while one of two is open']);
  });

  it('a unit_class that names a required field by its id', async () => {
    const harness = withBench((bench) => ({
      api: {
        ...bench.api,
        unitClass: async (ctx, key) => {
          const found = await bench.api.unitClass(ctx, key);
          const { field, fieldKey } = bench.classes.requiring;
          return (
            found && { ...found, required: found.required.map((k) => (k === fieldKey ? field : k)) }
          );
        },
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual(['10.2 unitClass: known or unknown']);
  });

  it('costs by their day and sale periods by their first one, not as written', async () => {
    const harness = withFault(({ api }) => ({
      unitCostEntries: async (ctx, ids) =>
        (await api.unitCostEntries(ctx, ids)).sort((a, b) => a.date.localeCompare(b.date)),
      unitSales: async (ctx, ids) =>
        (await api.unitSales(ctx, ids)).sort((a, b) => a.from.localeCompare(b.from)),
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toEqual(
      expect.arrayContaining([
        '10.2 unitSales: in the order the rows were written',
        '10.2 unitCostEntries: in the order the rows were written',
      ]),
    );
  });

  it('a margin of the last sale that stands, on sale again or not', async () => {
    const harness = withFault(({ api }) => ({
      unitMargin: async (ctx, id) => {
        const margin = await api.unitMargin(ctx, id);
        const sold = (await api.unitSales(ctx, [id])).findLast(
          (p) => p.endReason === 'sold' && !p.undone && p.holdingId === margin?.holdingId,
        );
        return margin && sold?.salePrice ? { ...margin, net: sold.salePrice } : margin;
      },
    }));
    const failed = await failures(unitsSuite(harness));
    expect([...failed.keys()]).toContain(
      'D19 undoesSale for a unit that came back before without it',
    );
  });
});

/** TIP2 runs the `unit` cases and TIP7 the `checks` ones, whether TIP3 is there or not. */
describe('the cases without money', () => {
  it('need no function of costs, prices or sale periods', async () => {
    const missing = async (): Promise<never> => {
      throw new Error('not there yet');
    };
    const harness = withBench(({ api }) => ({
      api: {
        ...api,
        unitCostEntries: missing,
        unitSales: missing,
        unitMargin: missing,
        addUnitCost: missing,
        setUnitPurchaseCost: missing,
        reverseUnitCost: missing,
        openSalePeriod: missing,
        setSalePrice: missing,
        closeSalePeriod: missing,
        canSeeUnitCosts: () => {
          throw new Error('not there yet');
        },
      },
      setAskedPrice: missing,
      convert: missing,
    }));
    const cases = unitsSuite(harness);
    const without = cases.filter((c) => c.needs !== 'money');
    expect(new Set(without.map((c) => c.needs))).toEqual(new Set(['unit', 'checks']));
    expect([...(await failures(without))]).toEqual([]);
    expect((await failures(cases.filter((c) => c.needs === 'money'))).size).toBeGreaterThan(0);
  });
});

/** The server's functions differ from the stand-in in this, so the suite must not lean on it. */
describe('the suite fits a harness of the server', () => {
  it('whose field has an id that is not its key', async () => {
    const id = 'id-of-the-field';
    const harness = withBench((bench) => {
      const { requiring } = bench.classes;
      return {
        classes: { ...bench.classes, requiring: { ...requiring, field: id } },
        api: {
          ...bench.api,
          receiveUnit: (c, i) => {
            const { [id]: value, ...others } = i.profile.fields ?? {};
            const fields =
              value === undefined ? others : { ...others, [requiring.fieldKey]: value };
            return bench.api.receiveUnit(c, { ...i, profile: { ...i.profile, fields } });
          },
        },
      };
    });
    expect([...(await failures(unitsSuite(harness)))]).toEqual([]);
  });

  it('whose changes write events of their own', async () => {
    const harness = withBench((bench) => {
      let others = 0;
      return {
        change: async (work) => {
          const answer = await bench.change(work);
          others += 1;
          return answer;
        },
        // A real harness leaves these out (harness.ts); the case on 200 units does not lean on it.
        events: async () => [
          ...(await bench.events()),
          ...Array.from({ length: others }, () => ({ name: 'record.changed', payload: {} })),
        ],
      };
    });
    expect([...(await failures(unitsSuite(harness)))]).toEqual([]);
  });

  it('that keeps what a run before left in the workspace', async () => {
    let kept: Bench | undefined;
    const harness: UnitsHarness<UnitsHandles> = {
      async open(r) {
        // Registrations end with the case, which only a fresh stand-in can do.
        if (r) return pretendedHarness().open(r);
        kept ??= await pretendedHarness().open();
        const bench = kept;
        const before = (await bench.events()).length;
        return { ...bench, events: async () => (await bench.events()).slice(before) };
      },
    };
    for (const c of unitsSuite(harness)) {
      kept = undefined;
      expect([...(await failures([c, c]))]).toEqual([]);
    }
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
