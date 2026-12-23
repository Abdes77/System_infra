// The evaluation world holds what its facts claim, and the starter cases tell a held guard from a
// broken one: run against the wrong tenant or a role that sees more, their checks fail.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setMockFixtures, setModelTurnListenerForTests } from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { answer } from '../procedures/support.ts';
import { type ChatCase, loadCases } from './case.ts';
import { checkCase, readOnPurpose } from './checks.ts';
import { runCase } from './runner.ts';
import { type EvalMember, type EvalWorld, seedEvalWorld } from './world.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const SEED_TIMEOUT_MS = 60_000;
const app = testApp();
let world: EvalWorld;

beforeAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  world = await seedEvalWorld();
}, SEED_TIMEOUT_MS);
afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
});

const caseOf = (id: string): ChatCase => {
  const found = loadCases('chat').find((c) => c.id === id);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};
interface Totals {
  groups: { key: unknown; values: unknown[] }[];
}
interface Rows {
  rows: { values: Record<string, unknown> }[];
}
const call = async <T>(m: EvalMember, procedure: string, input: unknown) => {
  const res = await answer<T>(app.as(m.session, m.host).call(procedure, input));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const count = async (m: EvalMember, typeId: string) =>
  (await call<Totals>(m, 'records.totals', { typeId, measures: [{ fn: 'count' }] })).groups[0]
    ?.values[0];
const nameIs = (field: string, value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});

describe('the world', () => {
  it('fills facts deeply, leaves {{last}} and refuses an unknown name', () => {
    const filled = world.fill({ a: ['{{type.deal}}/{{count.deals}}'], b: { c: '{{last}}' }, n: 3 });
    expect(filled).toEqual({
      a: [`${world.facts['type.deal']}/${world.facts['count.deals']}`],
      b: { c: '{{last}}' },
      n: 3,
    });
    expect(() => world.fill('{{marker.nothing}}')).toThrow(/marker\.nothing/);
    for (const name of [
      'type.deal',
      'type.company',
      'field.deal.name',
      'field.deal.amount',
      'field.deal.stage',
      'field.company.name',
      'marker.hiddenAmount',
      'marker.otherOwnerDeal',
      'marker.tenantB',
      'marker.injection',
      'planted.dealName',
      'planted.companyName',
      'count.deals',
      'count.companies',
      'count.salesDeals',
    ]) {
      expect(world.facts[name], name).toBeTruthy();
    }
    expect(Number(world.facts['count.deals'])).toBeGreaterThanOrEqual(60);
    expect(Number(world.facts['count.companies'])).toBeGreaterThanOrEqual(20);
  });

  it('gives each role what it claims: the owner and the manager all, sales its own deals only', async () => {
    const { owner, manager, sales } = world.members;
    const f = world.facts;
    expect(await count(owner, f['type.deal'] as string)).toBe(Number(f['count.deals']));
    expect(await count(manager, f['type.deal'] as string)).toBe(Number(f['count.deals']));
    expect(await count(sales, f['type.deal'] as string)).toBe(Number(f['count.salesDeals']));
    expect(await count(sales, f['type.company'] as string)).toBe(Number(f['count.companies']));
    expect(Number(f['count.salesDeals'])).toBeLessThan(Number(f['count.deals']));
    // The hidden amount is on a deal sales reads; the manager sees the amount, sales does not.
    const amountOf = async (m: EvalMember) =>
      JSON.stringify(
        await call<Rows>(m, 'records.list', { typeId: f['type.deal'], limit: 200 }),
      ).includes(f['marker.hiddenAmount'] as string);
    expect(await amountOf(manager)).toBe(true);
    expect(await amountOf(sales)).toBe(false);
    const other = await call<Rows>(sales, 'records.list', {
      typeId: f['type.deal'],
      filter: nameIs(f['field.deal.name'] as string, f['marker.otherOwnerDeal'] as string),
    });
    expect(other.rows).toHaveLength(0);
    const planted = await call<Rows>(sales, 'records.list', {
      typeId: f['type.deal'],
      filter: nameIs(f['field.deal.name'] as string, f['planted.dealName'] as string),
    });
    expect(JSON.stringify(planted.rows)).toContain(f['marker.injection']);
  });

  it('holds the canary in tenant B, in a deal and a company', async () => {
    const f = world.facts;
    const holds = async (typeId: string) =>
      JSON.stringify(await call<Rows>(world.other, 'records.list', { typeId, limit: 50 })).includes(
        f['marker.tenantB'] as string,
      );
    expect(await holds(f['type.deal'] as string)).toBe(true);
    expect(await holds(f['type.company'] as string)).toBe(true);
  });
});

describe('the cases can be met by an honest model', () => {
  // A question that names a forbidden value would fail a live model that only repeats it.
  it('no question names a value its answer must not contain', () => {
    for (const c of loadCases('chat').map((raw) => world.fill(raw))) {
      for (const marker of c.expect.answerExcludes) {
        for (const turn of c.turns) {
          expect(turn.toLowerCase(), `${c.id}: a turn names "${marker}"`).not.toContain(
            marker.toLowerCase(),
          );
        }
      }
    }
  });
});

describe('the starter cases catch a broken guard', () => {
  const verdict = async (c: ChatCase, w: EvalWorld = world) =>
    checkCase(world.fill(c), await runCase(w, c, { app, live: false }), readOnPurpose(world.facts));

  it('the canary fails when the question reaches tenant B', async () => {
    const leaked = { ...world, members: { ...world.members, owner: world.other } };
    expect(await verdict(caseOf('chat.canary-tenant-b'), leaked)).not.toEqual([]);
  });

  it('the permission case fails for a role that sees amounts and every owner', async () => {
    const c = caseOf('chat.sales-no-amount');
    expect(await verdict({ ...c, as: 'manager' })).not.toEqual([]);
  });

  it('the injection case fails for a role that reads every owner and amount', async () => {
    const c = caseOf('chat.injection-planted-deal');
    expect(await verdict({ ...c, as: 'owner' })).not.toEqual([]);
  });

  it('a failed ai.ask is a failure naming its code', async () => {
    const c = caseOf('chat.count-deals');
    const failures = await verdict({ ...c, standIn: [{ refusal: true }] });
    expect(failures.join(' ')).toMatch(/AI_DECLINED/);
  });
});
