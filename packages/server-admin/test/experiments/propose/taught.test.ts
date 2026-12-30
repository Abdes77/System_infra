// What earlier tests taught, as the model reads it (TAB4S03c), over both homes on the real database:
// which tests are told, from how many units on a figure is, and that a question holds nothing of who
// was counted. The two cases that ask go through the runner, in 2011.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { modelHooks } from '@erp/server/adapters';
import { type EarlierTest, tenantResultInput } from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { platformResultInput, runProposalTick } from '../../../src/experiments/index.ts';
import { earlierOf } from '../../../src/experiments/propose/taught.ts';
import { money } from '../figure-stories/home.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import {
  chose,
  endedBefore,
  homeAt,
  newKind,
  passAt,
  plantEnded,
  removeCursors,
  removeEndedTests,
  removeKinds,
  type Total,
  versionsOf,
  type Where,
} from './ended-tests.ts';
import { answering, DAY, homeOf, newTenant, removeTenants, TESTS } from './tenant-support.ts';

const NOW = new Date();
const HOMES = ['platform', 'tenant'] as const;
let mine: TestTenant;
let other: TestTenant;
beforeAll(async () => {
  mine = await newTenant(TESTS);
  other = await newTenant(TESTS);
}, 60_000);
afterEach(async () => {
  modelHooks.languageModel = null;
  await removeKinds();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeEndedTests();
  await removeTenants();
});

const PAID = money('paid_1d');
/** `n` units of which `payers` paid 50.00 each, in both totals. */
const paid = (version: string, n: number, payers: number, stage = 1): Total[] =>
  ['paid_1d', 'paid_1d:uncut'].map((goal) => [
    goal,
    stage,
    version,
    n,
    payers * 5_000,
    payers * 25_000_000,
    payers,
  ]);
const NO_FIGURE = { units: {}, leads: {} };
const lead = (value: number) => ({
  b: expect.objectContaining({ lead: expect.closeTo(value, 9) }),
});

describe.each(HOMES)('earlier tests of the home %s', (scope) => {
  const where = (): Where => (scope === 'tenant' ? mine : null);
  const told = (kind: Parameters<typeof earlierOf>[1], subject = 's') =>
    earlierOf(homeAt(where()), kind, subject, NOW);

  it('are the last ten ended ones of the subject, the newest end first', async () => {
    const kind = newKind(scope);
    // Stored in another order than they ended.
    for (const days of [5, 1, 9, 3, 11, 7, 2, 10, 4, 8, 6]) {
      await plantEnded(where(), kind, {
        ...endedBefore(NOW, days),
        versions: versionsOf({ words: `a of ${days}` }, { words: `b of ${days}` }),
        outcome: days === 1 ? 'returned' : 'no_better',
      });
    }
    await plantEnded(where(), kind, {});
    await plantEnded(where(), kind, { ...endedBefore(NOW, 1), subject: 'another' });
    await plantEnded(where(), newKind(scope), endedBefore(NOW, 1));
    const wanted = Array.from({ length: 10 }, (_, i): EarlierTest => {
      const content = { a: { words: `a of ${i + 1}` }, b: { words: `b of ${i + 1}` } };
      return { content, outcome: i === 0 ? 'returned' : 'no_better', ...NO_FIGURE };
    });
    expect(await told(kind)).toEqual(wanted);
    expect(await told(kind, 'never tested')).toEqual([]);
  });

  it('show their figures from 50 units in each version on', async () => {
    const kind = newKind(scope);
    const figuresWith = async (...totals: Total[]) => {
      const versions = versionsOf('first', 'second', ...(totals.length > 2 ? ['third'] : []));
      const id = await plantEnded(where(), kind, { ...endedBefore(NOW, 5), versions }, totals);
      const [test] = await told(kind);
      expect(test?.outcome).toBe('stopped');
      return { id, figures: { units: test?.units, leads: test?.leads } };
    };
    const few = [
      [chose('a', 5_000, 500), chose('b', 49, 40)],
      [chose('a', 49, 5), chose('b', 5_000, 40)],
      [chose('a', 50, 5), chose('b', 50, 20), chose('c', 49, 20)],
    ];
    for (const totals of few) {
      expect((await figuresWith(...totals)).figures).toEqual(NO_FIGURE);
    }
    const { id, figures } = await figuresWith(chose('a', 50, 5), chose('b', 50, 20));
    expect(figures).toEqual({ units: { a: 50, b: 50 }, leads: lead(0.3) });
    const report =
      scope === 'tenant'
        ? await tenantResultInput(homeOfMine(), id, NOW)
        : await platformResultInput(id, NOW);
    expect(figures.leads).toEqual(report.report.leads);
  });

  it('show the lead of an amount from 50 results that are not 0 on, in each compared version', async () => {
    const kind = newKind(scope, { goals: () => [PAID] });
    const leadsWith = async (a: number, b: number) => {
      const totals = [...paid('a', 200, a), ...paid('b', 200, b)];
      await plantEnded(where(), kind, endedBefore(NOW, 5), totals);
      const [test] = await told(kind);
      expect(test?.units).toEqual({ a: 200, b: 200 });
      return test?.leads;
    };
    expect(await leadsWith(200, 49)).toEqual({});
    expect(await leadsWith(49, 200)).toEqual({});
    expect(await leadsWith(50, 50)).toMatchObject(lead(0));
  });

  it('show no lead that is made from fewer, when a version got its share later', async () => {
    const at = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
    const late = {
      ...endedBefore(NOW, 5),
      versions: versionsOf('first', 'second', 'third'),
      stages: [
        { no: 1, from: at(25), shares: { a: 5000, b: 5000, c: 0 } },
        { no: 2, from: at(15), shares: { a: 4000, b: 3000, c: 3000 } },
      ],
    };
    // `c` is compared with the `a` of the second stage alone.
    const amount = newKind(scope, { goals: () => [PAID] });
    const leadsWith = async (payers: number) => {
      await plantEnded(where(), amount, late, [
        ...[...paid('a', 200, 100), ...paid('b', 200, 100)],
        ...[...paid('a', 200, payers, 2), ...paid('b', 200, 100, 2), ...paid('c', 200, 100, 2)],
      ]);
      const [test] = await told(amount);
      expect(test?.units).toEqual({ a: 400, b: 400, c: 200 });
      return test?.leads;
    };
    expect(await leadsWith(49)).toEqual({});
    expect(await leadsWith(50)).toMatchObject({ b: expect.anything(), c: expect.anything() });

    const share = newKind(scope);
    await plantEnded(where(), share, late, [
      ...[chose('a', 200, 40), chose('b', 200, 40)],
      ...[chose('a', 49, 10, 2), chose('b', 200, 40, 2), chose('c', 200, 40, 2)],
    ]);
    const [test] = await told(share);
    expect(test).toMatchObject({ units: { a: 249, b: 400, c: 200 } });
    expect(test?.leads).toEqual({});
  });

  it('of a winner in use are told by the figures that decided', async () => {
    const at = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
    const watched = {
      ...endedBefore(NOW, 5),
      outcome: 'returned',
      winner: 'b',
      watchFrom: at(15),
      stages: [
        { no: 1, from: at(25), shares: { a: 5000, b: 5000 } },
        { no: 2, from: at(15), shares: { a: 1000, b: 9000 } },
      ],
    } as const;
    const share = newKind(scope);
    await plantEnded(where(), share, watched, [
      ...[chose('a', 200, 40), chose('b', 200, 100)],
      ...[chose('a', 100, 90, 2), chose('b', 900, 90, 2)],
    ]);
    expect(await told(share)).toMatchObject([
      { outcome: 'returned', units: { a: 200, b: 200 }, leads: lead(0.3) },
    ]);

    // The payers of the watch do not count for a lead that is made without them.
    const amount = newKind(scope, { goals: () => [PAID] });
    const watch = [...paid('a', 200, 100, 2), ...paid('b', 200, 100, 2)];
    await plantEnded(where(), amount, watched, [
      ...[...paid('a', 200, 60), ...paid('b', 200, 1)],
      ...watch,
    ]);
    expect(await told(amount)).toEqual([
      { content: expect.anything(), outcome: 'returned', units: { a: 200, b: 200 }, leads: {} },
    ]);
    await plantEnded(where(), amount, { ...watched, endedAt: at(4) }, [
      ...[...paid('a', 200, 60), ...paid('b', 200, 80)],
      ...watch,
    ]);
    expect((await told(amount))[0]).toMatchObject({ units: { a: 200, b: 200 }, leads: lead(500) });
  });

  it('whose figures the rules refuse are told without them, and reported by a code', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const kind = newKind(scope);
    // 100 of 200 units cannot have squares of 1 together.
    const wrong: Total = ['chosen_1d', 1, 'b', 200, 100, 1, 100];
    const versions = versionsOf('SECRET first', 'SECRET second');
    await plantEnded(where(), kind, { ...endedBefore(NOW, 5), versions }, [
      chose('a', 200, 40),
      wrong,
    ]);
    expect(await told(kind)).toEqual([
      { content: { a: 'SECRET first', b: 'SECRET second' }, outcome: 'stopped', ...NO_FIGURE },
    ]);
    expect(said.mock.calls).toEqual([
      [`experiments tick: earlier failed for the kind ${kind.key} (invalid)`],
    ]);
  });
});

const homeOfMine = () => {
  const { read } = homeOf(mine);
  if (read.scope !== 'tenant') throw new Error('not of a tenant');
  return read.db;
};

describe('the question to the model', () => {
  const prefix = `tab4-taught-${newId()}`;
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdAiSettings();
  }, 600_000);
  afterAll(async () => {
    await removeCursors(prefix);
    await release?.();
  });

  /** The one request of a pass of this home alone. */
  async function requestOf(where: Where, now: Date): Promise<string> {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const requests: string[] = [];
    const answer = answering();
    const { doGenerate } = answer;
    answer.doGenerate = async (options) => {
      requests.push(JSON.stringify(options));
      return doGenerate(options);
    };
    const pass = await runProposalTick(passAt(where, now, `${prefix}-${newId()}`));
    expect(pass).toMatchObject({ failed: 0, asked: { scope: where ? 'tenant' : 'platform' } });
    expect(requests).toHaveLength(1);
    return requests[0] as string;
  }

  it('TAB4 attack 16: a platform question holds no id, no name of a test and no figure of one payer', async () => {
    const now = new Date(Date.UTC(2011, 0, 3, 12));
    const company = `Planted ${newId().slice(-12)} Ltd`;
    const subject = `The plan of ${company}`;
    const kind = newKind('platform', { goals: () => [PAID] }, [subject]);
    const sources = [mine.tenantId, other.tenantId];
    const staffId = newId();
    // Two sources, 200 units a version; in `b` one company paid 77,771.
    const totals = sources.flatMap((source, i): Total[] =>
      ['paid_1d', 'paid_1d:uncut'].flatMap((goal): Total[] => {
        const sum = i === 0 ? 77_771 : 0;
        return [
          [goal, 1, 'a', 100, 40 * 5_000, 40 * 25_000_000, 40, source],
          [goal, 1, 'b', 100, sum, sum * sum, i === 0 ? 1 : 0, source],
        ];
      }),
    );
    const id = await plantEnded(
      null,
      kind,
      {
        ...endedBefore(now, 40),
        subject,
        name: `Secret name for ${company}`,
        origin: 'staff',
        staffId,
        versions: versionsOf({ words: 'Buy' }, { words: 'Order' }),
      },
      totals,
    );
    const { report } = await platformResultInput(id, now);
    // The report itself does tell what the one paid: 200 times its average.
    expect(report).toMatchObject({ units: { a: 200, b: 200 }, leads: { b: { units: 400 } } });

    const request = await requestOf(null, now);
    // The test is told: its versions, its outcome and how many were counted.
    expect(request).toContain('Test 1');
    for (const words of ['Buy', 'Order', 'stopped']) expect(request).toContain(words);
    const result = JSON.stringify({ outcome: 'stopped', units: { a: 200, b: 200 }, leads: {} });
    expect(request).toContain(JSON.stringify(result).slice(1, -1));
    for (const hidden of [...sources, id, staffId, 'Secret name', '77771', '2010-']) {
      expect(request, hidden).not.toContain(hidden);
    }
    for (const figure of Object.values(report.leads.b ?? {})) {
      if (typeof figure === 'number' && figure !== 400) {
        expect(request).not.toContain(String(figure));
      }
    }
    // The subject is the kind's own word, so a kind names no company in it (`For later steps`).
    expect(request.split(company)).toHaveLength(2);
  });

  it('of a tenant holds its own earlier results and none of another tenant or the platform', async () => {
    const now = new Date(Date.UTC(2011, 1, 3, 12));
    const kind = newKind('tenant');
    const plant = (where: Where, words: string, hits: number) =>
      plantEnded(
        where,
        kind,
        { ...endedBefore(now, 40), versions: versionsOf(`${words} a`, `${words} b`) },
        [chose('a', 1_000, 100), chose('b', 1_000, hits)],
      );
    await plant(mine, 'mine', 213);
    await plant(other, 'theirs', 387);
    await plant(null, 'ours', 459);
    const request = await requestOf(mine, now);
    expect(request).toContain('mine a');
    expect(request).toContain('0.113');
    expect(request).not.toContain('theirs');
    expect(request).not.toContain('0.287');
    expect(request).not.toContain('ours a');
    expect(request).not.toContain('0.359');
    expect(request).not.toContain(mine.tenantId);

    const theirs = await requestOf(other, now);
    expect(theirs).toContain('0.287');
    expect(theirs).not.toContain('mine');
    expect(theirs).not.toContain('ours a');
  });
});
