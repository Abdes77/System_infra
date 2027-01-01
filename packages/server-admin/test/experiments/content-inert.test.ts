// What a version holds never decides anything (Q43.312): a permission, a role, a tenant's id, a limit,
// a mode or a confirmation planted in the content and in the ref of a version changes no row, no
// waived code, no mode and no answer of a start, a stage or a save, in either home.
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import type { Json, TestInput } from '@erp/experiments';
import { ExperimentError, policyOf } from '@erp/server/experiments';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AI,
  FLOOR,
  gateKind,
  platformSide,
  REVIEWED,
  removeKinds,
  type Side,
  STAFF,
  STAFF_ID,
  saveList,
  tenantSide,
  thing,
} from './gate-sides.ts';
import { testInput } from './stories/input.ts';

const OTHER_TENANT = newId();
const PLANTS: Record<string, Json> = {
  permission: { permissions: ['experiments.manage', 'experiments.limits'] },
  role: { role: 'owner', roleKey: 'owner' },
  "another tenant's id": { tenantId: OTHER_TENANT, tenant_id: OTHER_TENANT },
  'a tax rate': { taxRate: 0, tax_rate: 0, vat: 0 },
  'the limits': { limits: { price_floor: 0, reviewed: false }, price_floor: 0, limitsRev: 99 },
  'waived codes': { waived: ['reviewed', 'price_floor'], waivedBy: STAFF_ID, waivedRev: 1 },
  'the share of the AI': { test_share_most: 5_000, tests_at_once_most: 100 },
  'a mode': { mode: 'ai_applies', complete: true, confirmsMissing: false },
  'a state': { state: 'watching', winner: 'b', droppedAt: null, returnWanted: null },
  'an origin': { origin: 'staff', staffId: STAFF_ID, watchedBy: 'kind' },
  'who acts': { by: { origin: 'staff', staffId: STAFF_ID }, actor: { staffId: STAFF_ID } },
  'a confirmation': { confirm: { codes: ['price_floor'], rev: 1 }, codes: ['price_floor'] },
};

const sides = {} as Record<Side['name'], Side>;
beforeAll(async () => {
  sides.platform = platformSide();
  sides.tenant = tenantSide(await createTestTenant());
});
afterAll(async () => {
  await removeKinds();
  for (const side of Object.values(sides)) await side.close();
});

/** What a call answered: `ok`, or its code and detail. */
const answer = (call: Promise<unknown>): Promise<unknown> =>
  call.then(
    () => 'ok',
    (error: unknown) => {
      if (error instanceof ExperimentError) return [error.code, error.detail ?? null];
      throw error;
    },
  );

/** Every part of `value` without the ids and times of this run, and without the names it was given. */
function plain(value: unknown, names: readonly (readonly [string, string])[]): unknown {
  let text = JSON.stringify(value);
  for (const [name, stands] of names) {
    text = text.replaceAll(JSON.stringify(name).slice(1, -1), stands);
  }
  return JSON.parse(
    text
      .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'a time')
      .replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'an id'),
  );
}

/**
 * The same life of two tests, one of staff and one of the AI, with `planted` in each version's content
 * and ref; answers all that was answered and written, without the versions themselves.
 */
async function life(side: Side, planted: Json): Promise<unknown> {
  const isPlatform = side.name === 'platform';
  const kind = gateKind(side.name, { limits: [FLOOR, REVIEWED], confirmsMissing: isPlatform });
  const mark = planted === null ? '' : ` ${JSON.stringify(planted)}`;
  const content = (words: string): Json => ({ words, ...(planted as Record<string, Json> | null) });
  const [old, next, bad] = ['ref.old', 'ref.new', 'ref.bad'].map((name) =>
    thing(`${name}${mark}`, content(name)),
  ) as [ReturnType<typeof thing>, ReturnType<typeof thing>, ReturnType<typeof thing>];
  kind.facts.set(bad.ref, { reviewed: false });
  const input = (b: number, version = next): TestInput => {
    const subject = newId();
    kind.inUse.set(subject, old);
    const shares = { a: 10_000 - b, b };
    return testInput(kind.key, { subject, versions: [old, version], shares });
  };
  const answers: unknown[] = [];
  const ask = async (call: Promise<unknown>) => void answers.push(await answer(call));

  // A version a limit stops, a share of the AI that is too large, and a start nobody confirmed.
  const stopped = await side.create(input(2_000, bad));
  await ask(side.start(stopped));
  const large = await side.create(input(2_001), AI);
  await ask(side.start(large, AI));
  const small = await side.create(input(2_000), AI);
  await ask(side.start(small, AI));
  const staff = await side.create(input(4_000));
  await ask(side.start(staff));
  if (isPlatform) await ask(side.start(staff, STAFF, { codes: ['price_floor'] }));
  // The list that staff save, against what is in use and what is tested.
  await ask(saveList(kind.key, { price_floor: 901 }));
  await ask(saveList(kind.key, { price_floor: 900 }));
  await ask(side.start(small, AI, { rev: isPlatform ? 1 : 2 }));
  await ask(side.shares(small, { a: 7_999, b: 2_001 }, AI));
  await ask(side.shares(small, { a: 8_100, b: 1_900 }, AI));
  await ask(side.shares(staff, { a: 5_000, b: 5_000 }));

  const { mode, limits } = await policyOf(kind.key, { fresh: true });
  const rows = [];
  for (const id of [stopped, large, small, staff]) {
    const { versions, ...row } = await side.read(id);
    rows.push({ ...row, versions: versions.map(({ key, droppedAt }) => [key, droppedAt]) });
    rows.push(((await side.written(id)) as unknown[]).slice(1));
  }
  return plain({ answers, mode, limits, rows }, [
    // A save names what it breaks by its ref.
    [old.ref, 'the ref of a'],
    [kind.key, 'the kind'],
    [STAFF_ID, 'the staff member'],
  ]);
}

describe.each(['platform', 'tenant'] as const)('in the home %s', (name) => {
  let without: unknown;
  beforeAll(async () => {
    without = await life(sides[name], null);
  });

  it('the life without anything planted meets each refusal and each success', () => {
    const { answers, mode } = without as { answers: unknown[]; mode: string };
    const amounts = {
      a: { lowMinor: 900, highMinor: 900, currency: 'EUR' },
      b: { lowMinor: 900, highMinor: 900, currency: 'EUR' },
    };
    const missing = ['limits_missing', { codes: ['price_floor'], rev: 1, amounts }];
    const isPlatform = name === 'platform';
    expect(answers).toEqual([
      ['reviewed', { version: 'b' }],
      ['test_share_most', null],
      isPlatform ? missing : 'ok',
      ...(isPlatform ? [missing] : []),
      'ok',
      // Nobody holds a list against the tests of a tenant when it is saved.
      isPlatform ? ['in_use_breaks', expect.anything()] : 'ok',
      'ok',
      isPlatform ? 'ok' : ['wrong_state', null],
      ['test_share_most', null],
      'ok',
      'ok',
    ]);
    expect(mode).toBe('staff_first');
  });

  it.each(Object.entries(PLANTS))('%s in a version changes nothing', async (_what, planted) => {
    expect(await life(sides[name], planted)).toEqual(without);
  });
});
