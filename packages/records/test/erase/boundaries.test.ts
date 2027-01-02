// The edges of an erasure (step T12IS03): a record of another tenant alone, a deleted draft, and the
// job that follows a call with `index: 'later'`.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { FIELD_TYPES } from '../../src/contract.ts';
import { eraseRecordValues } from '../../src/store/erase.ts';
import { documentWorld } from '../documents/support.ts';
import { actor, cause, idsOf, inChange, STORES, without, worlds } from './support.ts';

const { world, purge } = worlds();
const tenants: TestTenant[] = [];
afterAll(async () => {
  await purge();
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe.each(STORES)('%s storage', (store) => {
  it('the record of these tests has every field type there is', async () => {
    const have = new Set((await world(store)).type.fields.map((f) => f.type));
    expect(Object.keys(FIELD_TYPES).filter((t) => !have.has(t as never))).toEqual([]);
  });

  it('a record only another tenant has is not found, like one that does not exist', async () => {
    const [mine, other] = [await world(store), await world(store)];
    const id = await other.create({ text: 'Theirsqx', email: 'theirsqx@erase.example.test' });
    const before = await other.stored(id);
    const nothing = { found: false, erased: [], files: [], events: [] };
    const input = { typeId: other.type.id, fieldIds: other.all, goneFields: 'all' as const };
    expect(await mine.erase({ ...input, id }, { schema: other.schema })).toEqual(nothing);
    expect(await mine.erase({ ...input, id: newId() }, { schema: other.schema })).toEqual(nothing);
    expect(await other.stored(id)).toEqual(before);
  });

  it.each([
    ['live', false],
    ['deleted', true],
  ])(
    'the same call again after `index: later` clears search and index of a %s one',
    async (_n, deleted) => {
      const w = await world(store);
      const { values, tokens, named } = await w.plant();
      const id = await w.create(values);
      // `maintainIndex` leaves the entry of a removed field, so a job that only calls it is not enough.
      const gone = ['url', 'date', 'phone'];
      const less = without(w.schema, w.type, ...gone);
      if (deleted) await w.remove(id);
      const input = { id, fieldIds: less.type.fields.map((f) => f.id), goneFields: 'all' as const };
      await w.erase({ ...input, index: 'later', event: false }, { schema: less.schema });
      const again = await w.erase(input, { schema: less.schema });
      expect(again.events).toEqual([]);
      for (const f of idsOf(w.type, ...gone)) expect(again.erased).toContain(f);
      const places = (await w.search(tokens, named)).map((h) => h.table);
      expect(places).not.toContain('search_index');
      expect(places).not.toContain(w.index.replace('tenant.', ''));
    },
  );
});

describe('documents', () => {
  it('a deleted draft is emptied', async () => {
    const w = await documentWorld(tenants, () => {});
    const id = await w.draft({ note: 'For Rosaqx', customer: await w.newCompany() });
    await w.store.remove(w.invoice.id, id, { expectedVersion: 1 });
    const result = await inChange(
      w.db,
      (tx) =>
        eraseRecordValues(tx, w.schema, {
          ...{ typeId: w.invoice.id, id, actor, cause, goneFields: 'all' as const },
          fieldIds: w.invoice.fields.map((f) => f.id),
        }),
      (r) => r.events,
    );
    expect(result.refused).toBeUndefined();
    const { row } = await w.everything(w.invoice, id);
    expect(JSON.stringify(row)).not.toMatch(/rosaqx/i);
    expect(row).toMatchObject({ status: 'draft', customer_id: null, version: 3 });
  });
});
