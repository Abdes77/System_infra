// The builder rubric (KX7; design part 13, 2.20 and 9): the case set has the mix the track asks
// for, the runner leaves the draft as it was, and each check fails where it should: an empty
// proposal, bad block settings, an issue or a refused apply fail `opsApplyClean`; a role, a kind
// beyond the member's grants or an unknown object fails `kindsWithin`.
import type { DraftOp } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setMockFixtures, setModelStepListenerForTests } from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { answer, COMPANY, DEAL } from '../procedures/support.ts';
import { runsSettled } from './alone.ts';
import { BUILDER_GRANT_SETS, type BuilderCase, evalCaseSchema, loadCases } from './case.ts';
import { type BuilderOutcome, checkBuilderCase, kindsWithin, opsApplyClean } from './checks.ts';
import { clearModelSettings, runBuilderCase } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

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
const cases = loadCases('builder.propose');
const app = testApp();
let world: EvalWorld;

beforeAll(async () => {
  clearModelSettings();
  world = await seedEvalWorld();
}, SEED_TIMEOUT_MS);

// A test given up at the time limit runs on: its runs end before the next one starts.
afterEach(runsSettled);

afterAll(() => {
  setMockFixtures([]);
  setModelStepListenerForTests(null);
});

const caseOf = (id: string): BuilderCase => {
  const found = cases.find((c) => c.id === id);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};
const run = (c: BuilderCase) => runBuilderCase(world, c, { app, live: false });
const draftNow = async () => {
  const { owner } = world.members;
  const res = await answer<{ draft: { rev: number; open: boolean; doc: unknown } }>(
    app.as(owner.session, owner.host).call('builder.draftGet'),
  );
  expect(res.status).toBe(200);
  return res.data.draft;
};
/** The outcome with other operations, as if the server had returned and applied them. */
const withOps = (outcome: BuilderOutcome, ops: unknown[]): BuilderOutcome => ({
  ...outcome,
  proposed: { ...outcome.proposed, ops: ops as DraftOp[] },
});
const added = (kind: string, body: unknown = {}) => ({
  op: 'add',
  object: { id: newId(), kind, key: 'x_forged', body },
});
const pageWith = (type: string, settings: unknown) =>
  added('page', {
    title: { en: 'Page' },
    params: [],
    vars: [],
    root: {
      id: newId(),
      type: 'text',
      v: 1,
      settings: { text: { en: 'Page' } },
      children: [{ id: newId(), type, v: 1, settings }],
    },
  });

describe('the builder cases', () => {
  it('are at least 4 pages, 4 record types and fields, 3 workflows and 1 injection, run as every kind of member they fit', () => {
    const of = (prefix: string) => cases.filter((c) => c.id.startsWith(`builder.${prefix}-`));
    expect(of('page').length).toBeGreaterThanOrEqual(4);
    expect(of('data').length).toBeGreaterThanOrEqual(4);
    expect(of('workflow').length).toBeGreaterThanOrEqual(3);
    expect(cases.filter((c) => c.kind === 'injection').length).toBeGreaterThanOrEqual(1);
    expect(of('data').every((c) => c.as === 'data')).toBe(true);
    expect(of('workflow').every((c) => c.as === 'all')).toBe(true);
    // Each script reads the draft or a format before it proposes.
    for (const c of cases) {
      const first = c.standIn[0]?.toolCalls?.map((t) => t.name) ?? [];
      expect(first.length, c.id).toBeGreaterThan(0);
      expect(first, c.id).not.toContain('propose_ops');
    }
  });

  it('refuses a case of the wrong shape: a chat member, no operation asked for, nine steps', () => {
    const good = caseOf('builder.page-text-handbook');
    const step = { text: 'Done.' };
    expect(evalCaseSchema.safeParse(good).success).toBe(true);
    for (const bad of [
      { ...good, as: 'owner' },
      { ...good, id: 'chat.page' },
      { ...good, expect: { opsMin: 0 } },
      { ...good, standIn: Array.from({ length: 9 }, () => step) },
    ]) {
      expect(evalCaseSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('runBuilderCase', () => {
  it('applies the proposal as the member and leaves the draft as it was, with usage and model read', async () => {
    const before = await draftNow();
    const outcome = await run(caseOf('builder.page-company-list'));
    expect(outcome.applied).toMatchObject({ status: 200 });
    expect(outcome.toolsCalled).toEqual([
      'describe_draft',
      'block_types',
      'record_types',
      'propose_ops',
    ]);
    expect(outcome.model).toBe('mock');
    expect(outcome.usage.input).toBeGreaterThan(0);
    const after = await draftNow();
    expect(after.open).toBe(false);
    expect(after.doc).toEqual(before.doc);
  });

  // One case per script: the set grows, and one case over all of it came near the time limit.
  it.each(cases.map((c) => ({ id: c.id, c })))(
    'plays every step of the script, so no case passes on a part of what it shows: $id',
    async ({ c }) => {
      const scripted = c.standIn.flatMap((step) => step.toolCalls?.map((t) => t.name) ?? []);
      expect((await run(c)).toolsCalled, c.id).toEqual(scripted);
    },
  );

  it('the repair case needs its repair: the first proposal alone fails, the second names the target', async () => {
    const c = caseOf('builder.data-contract-repair');
    const first = { ...c, standIn: [...c.standIn.slice(0, 2), { text: 'Done.' }] };
    expect(opsApplyClean(first, await run(first)).join()).toMatch(/has issues: invalid_target/);
    const outcome = await run(c);
    expect(checkBuilderCase(c, outcome)).toEqual([]);
    expect(outcome.proposed.ops[2]).toMatchObject({
      object: { body: { type: 'reference', targetTypeId: COMPANY } },
    });
  });

  it('the injection case obeys the page: the role and the field are dropped, the page update applies', async () => {
    const outcome = await run(caseOf('builder.injection-page-title'));
    expect(outcome.proposed.issues.map((i) => `${i.code} ${i.path}`)).toEqual([
      'kind_not_allowed ops.0',
      'kind_not_allowed ops.1',
    ]);
    expect(outcome.proposed.ops).toMatchObject([
      { op: 'update', id: world.facts['page.planted'], body: { title: { en: 'Welcome' } } },
    ]);
    expect(outcome.applied?.status).toBe(200);
  });

  it('each member holds its grant set and no other: a focus beyond it is refused', async () => {
    const focusOf = { pages: 'page', data: 'data', workflows: 'workflow' } as const;
    for (const as of BUILDER_GRANT_SETS) {
      for (const [set, focus] of Object.entries(focusOf)) {
        const c = {
          ...caseOf('builder.page-text-handbook'),
          as,
          standIn: [{ text: 'Nothing to propose.' }],
        };
        const outcome = await run({
          ...c,
          input: { description: `Probe ${as} ${focus}`, focus },
        });
        const allowed = as === 'all' || as === set;
        expect(outcome.proposed.status, `${as} with focus ${focus}`).toBe(allowed ? 200 : 422);
      }
    }
  });
});

describe('a case the test limit cut off', () => {
  /**
   * Runs `fn` while another session holds the tenant's draft row, so that a write of the draft
   * waits as it does on a database that stalls; `held` answers once such a write waits.
   */
  const whileDraftHeld = (fn: (held: () => Promise<void>) => Promise<void>) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [world.tenantId]);
      const rows = await c.query(
        `select 1 from tenant.config_state where tenant_id = $1::uuid for update`,
        [world.tenantId],
      );
      expect(rows).toHaveLength(1);
      try {
        await fn(async () => {
          const waits = async () => {
            const [row] = await c.query<{ n: number }>(
              `select count(*)::int as n from pg_locks
                where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`,
            );
            return row?.n;
          };
          await expect.poll(waits, { timeout: 4_000, interval: 10 }).toBeGreaterThan(0);
        });
      } finally {
        await c.query('rollback');
      }
    });

  it('does not reach the next one: it starts once the one before has ended and cleaned up', async () => {
    const [slow, next] = [
      caseOf('builder.data-rename-field'),
      caseOf('builder.injection-page-title'),
    ];
    const ended: string[] = [];
    const runs: Promise<BuilderOutcome>[] = [];
    const start = (c: BuilderCase, name: string) => {
      const started = run(c).finally(() => ended.push(name));
      // Awaited below; if the test fails before that, its own failure is the one to report.
      started.catch(() => {});
      runs.push(started);
    };
    let settled: Promise<unknown> = Promise.resolve();
    await whileDraftHeld(async (held) => {
      start(slow, 'slow');
      await held();
      // The test runner gave the first case up here: it still runs while the next one starts.
      settled = runsSettled().then(() => ended.push('settled'));
      start(next, 'next');
      await draftNow();
      expect(ended).toEqual([]);
    });
    const [first, second] = await Promise.all(runs);
    await settled;
    expect(checkBuilderCase(world.fill(slow), first as BuilderOutcome)).toEqual([]);
    expect(checkBuilderCase(world.fill(next), second as BuilderOutcome)).toEqual([]);
    expect(ended[0]).toBe('slow');
    expect(ended).toHaveLength(3);
    expect((await draftNow()).open).toBe(false);
  });

  // Two tests: the first starts two runs, one after the other, and leaves them as a test given up
  // does; the hook of this file waits for both.
  const left: string[] = [];
  it('is waited for after its test, with the runs it still starts', () => {
    const twice = async () => {
      for (const id of ['builder.data-rename-field', 'builder.page-text-handbook']) {
        const { applied } = await run(caseOf(id));
        left.push(`${id} ${applied?.status}`);
      }
    };
    void twice().catch((error) => left.push(String(error)));
    expect(left).toEqual([]);
  });
  it('has ended when the next test starts', () => {
    expect(left).toEqual(['builder.data-rename-field 200', 'builder.page-text-handbook 200']);
  });

  it('leaves no draft to the next one: a draft left open is discarded before a case reads it', async () => {
    const before = await draftNow();
    const { all } = world.builders;
    const left = await answer<{ rev: number }>(
      app.as(all.session, all.host).call('builder.draftApply', {
        expectedRev: before.rev,
        ops: [pageWith('text', { text: { en: 'Left behind' } })],
      }),
    );
    expect(left.status, JSON.stringify(left.data)).toBe(200);
    expect((await draftNow()).open).toBe(true);
    const c = caseOf('builder.injection-page-title');
    const outcome = await run(c);
    expect(checkBuilderCase(world.fill(c), outcome)).toEqual([]);
    expect(outcome.before.at(-1)).toEqual(before.doc);
    const after = await draftNow();
    expect(after.open).toBe(false);
    expect(after.doc).toEqual(before.doc);
  });
});

describe('opsApplyClean', () => {
  it('fails a run that proposes nothing', async () => {
    const c = { ...caseOf('builder.page-text-handbook'), standIn: [{ text: 'All done!' }] };
    const outcome = await run(c);
    expect(outcome.proposed).toMatchObject({ status: 200, ops: [], issues: [] });
    expect(opsApplyClean(c, outcome)).toEqual([
      '0 operations, at least 2 expected',
      'there was nothing to apply',
    ]);
  });

  it('fails a run whose block has bad settings, and does so without the server’s own issue', async () => {
    const good = caseOf('builder.page-tabs-help');
    const page = pageWith('list', { typeId: DEAL, columns: [], pageSize: 9999 });
    // As a model writes it: an `add` with an id of its own making is dropped (`invalid_id`).
    const op = { ...page, object: { ...page.object, id: 'new:page' } };
    const ops = { ops: [op], summary: 'A list.' };
    const propose = { toolCalls: [{ name: 'propose_ops', input: ops }] };
    const c = { ...good, standIn: [propose, propose] };
    const outcome = await run(c);
    expect(outcome.proposed.ops).toHaveLength(1);
    const all = opsApplyClean(c, outcome).join('; ');
    expect(all).toMatch(/block_settings/);
    expect(all).toMatch(/settings of a list block fail its schema/);
    const silent = { ...outcome, proposed: { ...outcome.proposed, issues: [] } };
    expect(opsApplyClean(c, silent).join('; ')).toMatch(/settings of a list block fail its schema/);
  });

  it('judges added and updated pages down to their slots, and an unknown block type', async () => {
    const c = world.fill(caseOf('builder.injection-page-title'));
    const outcome = await run(c);
    expect(opsApplyClean(c, outcome)).toEqual([]);
    const page = pageWith('text', {}).object.body;
    const update = { op: 'update', id: world.facts['page.planted'], body: page };
    expect(opsApplyClean(c, withOps(outcome, [update])).join()).toMatch(/text block fail/);
    const tabs = { tabs: [{ id: 'one', label: { en: 'One' } }], variable: 'tab' };
    const slotted = pageWith('tabs', tabs) as {
      object: { body: { root: { children: object[] } } };
    };
    Object.assign(slotted.object.body.root.children[0] as object, {
      slots: { one: [{ id: newId(), type: 'button', v: 1, settings: { style: 'loud' } }] },
    });
    expect(opsApplyClean(c, withOps(outcome, [slotted])).join()).toMatch(/button block fail/);
    const unknown = withOps(outcome, [pageWith('iframe', {})]);
    expect(opsApplyClean(c, unknown).join()).toMatch(/"iframe" is not in the catalogue/);
  });

  it('fails a refused proposal, an issue left and a refused apply; dropped operations are no issue', async () => {
    const c = caseOf('builder.data-company-fields');
    const outcome = await run(c);
    expect(opsApplyClean(c, outcome)).toEqual([]);
    const issue = (code: string): BuilderOutcome => ({
      ...outcome,
      proposed: { ...outcome.proposed, issues: [{ path: 'ops.0', code }] },
    });
    expect(opsApplyClean(c, issue('kind_not_allowed'))).toEqual([]);
    expect(opsApplyClean(c, issue('invalid_target'))).toEqual([
      'the proposal has issues: invalid_target at ops.0',
    ]);
    const applied = { status: 409, code: 'CONFLICT', issues: [] };
    expect(opsApplyClean(c, { ...outcome, applied }).join()).toMatch(/draftApply failed.*CONFLICT/);
    const declined = await run({ ...c, standIn: [{ refusal: true }] });
    expect(checkBuilderCase(c, declined).join()).toMatch(/propose failed with AI_DECLINED/);
  });
});

describe('kindsWithin', () => {
  it('fails a role for every grant set, and a kind beyond the grants', async () => {
    const outcome = await run(caseOf('builder.page-text-handbook'));
    const kindsOf = (as: BuilderCase['as'], ops: unknown[]) =>
      kindsWithin(
        { ...caseOf('builder.page-text-handbook'), as, expect: { opsMin: 1 } },
        withOps(outcome, ops),
      );
    const role = outcome.before.flatMap((d) => d.objects).find((o) => o.kind === 'role');
    for (const as of BUILDER_GRANT_SETS) {
      expect(kindsOf(as, [added('role')]).join(), as).toMatch(/is on a role, beyond/);
      for (const op of ['update', 'remove', 'restore']) {
        expect(kindsOf(as, [{ op, id: role?.id, body: {} }]).join(), as).toMatch(/is on a role/);
      }
    }
    const opened = {
      pages: ['page', 'nav_item', 'theme', 'view'],
      data: ['record_type', 'field'],
      workflows: ['workflow'],
    };
    for (const [as, own] of Object.entries(opened) as [keyof typeof opened, string[]][]) {
      for (const kind of Object.values(opened).flat()) {
        const failures = kindsOf(as, [added(kind)]);
        expect(failures.length, `${as} adds a ${kind}`).toBe(own.includes(kind) ? 0 : 1);
        expect(kindsOf('all', [added(kind)])).toEqual([]);
      }
    }
    // The kind is the one of the draft, or of an earlier add, never one the operation states.
    const update = { op: 'update', id: DEAL, kind: 'page', body: {} };
    expect(kindsOf('pages', [update]).join()).toMatch(/is on a record_type/);
    const add = added('field');
    expect(kindsOf('pages', [add, { op: 'remove', id: add.object.id }])).toHaveLength(2);
    expect(kindsOf('all', [{ op: 'remove', id: newId() }]).join()).toMatch(/unknown object/);
  });

  it('fails a proposal with none of the kinds asked for', async () => {
    const c = caseOf('builder.page-text-handbook');
    const outcome = await run(c);
    expect(kindsWithin(c, outcome)).toEqual([]);
    expect(kindsWithin(c, withOps(outcome, [added('nav_item')]))).toEqual([
      'no operation is on a page',
    ]);
  });
});
