// `lastFieldTypesIn` (review G of chain F, G9): the type a field had in the newest version that held
// it, in documents (storage 1), in rows per object (storage 2) and in pinned template layers.
import { newId } from '@erp/db/id';
import { afterAll, expect, it } from 'vitest';
import type { DraftOp } from '../../src/index.ts';
import { applyDraftOps, getDraft, lastFieldTypesIn, publish } from '../../src/server/index.ts';
import {
  publishVersion,
  purgeTenants,
  staffActor,
  type Tenant,
  tenantWith,
} from '../contract/helpers.ts';

afterAll(() => purgeTenants());

const TYPE = newId();
const field = (id: string, type: string) => ({
  id,
  kind: 'field',
  key: `x_f${id.slice(-8)}`,
  body: { typeId: TYPE, type, name: { en: 'F' }, order: 10 },
});
async function change(t: Tenant, op: unknown) {
  const before = await getDraft(t.db);
  const d = await applyDraftOps(t.db, staffActor, {
    expectedRev: before?.rev ?? 0,
    ops: [op as DraftOp],
  });
  await publish(t.db, staffActor, { baseVersion: d.baseVersion, expectedRev: d.rev });
}

it.each([1, 2] as const)('storage %i: the newest type wins', async (storage) => {
  const template = newId();
  const layered = newId();
  await publishVersion(template, 1, {
    schemaVersion: 1,
    objects: [
      {
        id: TYPE,
        kind: 'record_type',
        key: 'thing',
        rev: 1,
        body: { name: { en: 'T' }, pluralName: { en: 'Ts' }, storage: 'json' },
      },
      { ...field(layered, 'date'), key: 'layered', rev: 1 },
    ],
  });
  const t = await tenantWith(
    { schemaVersion: 1, objects: [] } as never,
    [{ templateId: template, version: 1 }],
    storage,
  );
  const [turned, back] = [newId(), newId()];
  for (const [id, types] of [
    [turned, ['text', 'number']],
    [back, ['number', 'date', 'text']],
  ] as const) {
    for (const type of types) {
      await change(t, { op: 'add', object: field(id, type) });
      await change(t, { op: 'remove', id });
    }
  }
  const last = await t.db.read((tx) =>
    lastFieldTypesIn(tx, [turned, back, layered, newId(), 'no id']),
  );
  expect(last).toEqual(
    new Map([
      [turned, 'number'],
      [back, 'text'],
      [layered, 'date'],
    ]),
  );
});
