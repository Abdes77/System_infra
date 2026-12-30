// The record types an applier of a country pack reads inside its transaction (`publishedSchemaIn`)
// come from the composed layers (Q48.804): the field for the class of a unit has the classes of the
// industry pack beside the neutral one.
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantReadTx } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ownSamples, pinOf, publishLayer } from '../../../config/test/layers/publish.ts';
import { publishedSchemaIn } from '../../src/packs/index.ts';

const { alpha, pack } = ownSamples();
let tenantId = '';

beforeAll(async () => {
  await publishLayer(alpha);
  await publishLayer(pack);
  ({ tenantId } = await createTestTenant());
  await commitVersion(
    getTenantDb(tenantId),
    { userId: null, staffId: null, requestId: 'packs-layers-test' },
    {
      source: 'provision',
      expectedVersion: null,
      pins: [pinOf(alpha)],
      doc: { schemaVersion: 2, objects: [] },
    },
  );
});
afterAll(() => purgeTenant(tenantId));

/** `tx` where the published version pins the pack too: a store takes one pin until TIP8S06. */
const withPack = (tx: TenantReadTx): TenantReadTx =>
  ({
    tenantId: tx.tenantId,
    query: async (text: string, params?: unknown[]) =>
      (await tx.query(text, params)).map((row) =>
        Object.hasOwn(row, 'pins') ? { ...row, pins: [pinOf(alpha), pinOf(pack)] } : row,
      ),
  }) as unknown as TenantReadTx;

it('reader: the schema for a country pack has the options of the class', async () => {
  const optionsIn = (schema: Awaited<ReturnType<typeof publishedSchemaIn>>) =>
    schema.types
      .find((type) => type.key === 'alpha_unit')
      ?.fields.find((field) => field.key === 'alpha_class')
      ?.options?.map((option) => option.id);
  const db = getTenantDb(tenantId);
  expect(optionsIn(await db.read(publishedSchemaIn))).toEqual(['other']);
  const composed = await db.read((tx) => publishedSchemaIn(withPack(tx)));
  expect(optionsIn(composed)).toEqual(['sam_transporter', 'sam_lift', 'other']);
});
