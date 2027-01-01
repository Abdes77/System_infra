// What a start of the AI sends and hears at the gate of track TAB3 (TAB4M3), as the steps that make a test of a
// proposal will call it: a draft of origin `ai`, and `{ codes: [], rev }` without amounts.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { TestInput } from '@erp/experiments';
import { ExperimentError, testKind } from '@erp/server/experiments';
import { afterAll, expect, it } from 'vitest';
import { readerOn } from '../../../src/experiments/policy.ts';
import {
  AI,
  EACH,
  FLOOR,
  type GateKind,
  gateKind,
  platformSide,
  REVIEWED,
  removeKinds,
  saveList,
  thing,
} from '../gate-sides.ts';
import { testInput } from '../stories/input.ts';

const side = platformSide();
const LIST = { price_floor: 500, 'each_floor:EUR': 500 };

afterAll(async () => {
  await removeKinds();
  await side.close();
});

/** A kind whose amounts staff confirm while a value is missing. */
const confirms = () =>
  gateKind('platform', { limits: [FLOOR, EACH, REVIEWED], confirmsMissing: true });
const draft = ({ key }: GateKind, over: Partial<TestInput> = {}) =>
  side.create(
    testInput(key, {
      versions: [thing('old'), thing('new')],
      shares: { a: 8_000, b: 2_000 },
      ...over,
    }),
    AI,
  );
const refusal = async (id: string): Promise<ExperimentError> => {
  const error = await side.start(id, AI).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(ExperimentError);
  return error as ExperimentError;
};

it('starts with a complete list, though it confirms nothing and sends no amounts', async () => {
  const kind = confirms();
  await saveList(kind.key, LIST);
  const id = await draft(kind);
  await side.start(id, AI);
  expect(await side.read(id)).toMatchObject({
    ...{ state: 'running', origin: 'ai', rev: 2, limitsRev: 1 },
    ...{ waived: [], waivedBy: null, waivedRev: null },
  });
});

it('hears what staff have to confirm while a value is missing, and starts nothing', async () => {
  const kind = confirms();
  const id = await draft(kind);
  const { code, detail } = await refusal(id);
  const amount = expect.objectContaining({ currency: 'EUR' });
  expect([code, detail]).toEqual([
    'limits_missing',
    { codes: ['price_floor', 'each_floor:EUR'], rev: 1, amounts: { a: amount, b: amount } },
  ]);
  expect(await side.read(id)).toMatchObject({ state: 'draft', rev: 1, limitsRev: null });
  // The same draft and the same call, once staff have written the values.
  await saveList(kind.key, LIST);
  await side.start(id, AI);
  expect((await side.read(id)).state).toBe('running');
});

it('needs version a as the kind says it now, and not as somebody applied it', async () => {
  const kind = confirms();
  await saveList(kind.key, LIST);
  const subject = newId();
  const applied = thing('old', { price: 1_000 });
  // The kind words what was put into use in its own way.
  kind.inUse.set(subject, thing('old', { price: 1_000, currency: 'EUR' }));
  const asApplied = await draft(kind, { subject, versions: [applied, thing('new')] });
  const { code, detail } = await refusal(asApplied);
  expect([code, detail]).toEqual(['changed_since', undefined]);

  const now = await testKind(kind.key)?.current(readerOn(authDb('admin')), subject);
  const asSaid = await draft(kind, { subject, versions: [now as typeof applied, thing('new')] });
  await side.start(asSaid, AI);
  expect((await side.read(asSaid)).state).toBe('running');
});
