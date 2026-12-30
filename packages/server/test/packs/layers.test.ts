// The record types an applier of a country pack reads inside its transaction (`publishedSchemaIn`)
// come from the composed layers (Q48.804): the field for the class of a unit has the classes of the
// industry pack beside the neutral one.
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { emptyBase, ownSamples, pinOf, publishLayer } from '../../../config/test/layers/publish.ts';
import { publishedSchemaIn } from '../../src/packs/index.ts';

const base = emptyBase();
const { alpha, pack } = ownSamples();
const actor = { userId: null, staffId: null, requestId: 'packs-layers-test' };
const doc = { schemaVersion: 2, objects: [] };
let tenantId = '';

beforeAll(async () => {
  for (const layer of [base, alpha, pack]) await publishLayer(layer);
  ({ tenantId } = await createTestTenant());
  await commitVersion(getTenantDb(tenantId), actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pinOf(base), pinOf(alpha)],
    doc,
  });
});
afterAll(() => purgeTenant(tenantId));

it('reader: the schema for a country pack has the options of the class', async () => {
  const optionsIn = (schema: Awaited<ReturnType<typeof publishedSchemaIn>>) =>
    schema.types
      .find((type) => type.key === 'alpha_unit')
      ?.fields.find((field) => field.key === 'alpha_class')
      ?.options?.map((option) => option.id);
  const db = getTenantDb(tenantId);
  expect(optionsIn(await db.read(publishedSchemaIn))).toEqual(['other']);
  await commitVersion(db, actor, {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [pinOf(base), pinOf(alpha), pinOf(pack)],
    doc,
  });
  expect(optionsIn(await db.read(publishedSchemaIn))).toEqual([
    'sam_transporter',
    'sam_lift',
    'other',
  ]);
});
