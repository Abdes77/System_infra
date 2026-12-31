// The world of K1 (../isolation/world.ts) holds a row of `tenant.personal_users` (TUP5S02), two own
// fields and an own value (TUP2S02) for each of its tenants. The fingerprint of a tenant reads every
// tenant table, also an empty one, so without those rows "nothing of B changed" would say nothing of
// these tables and no case of the isolation suite would go red.
import { ownRows, personalUser } from '@erp/db';
import { beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { testApp } from '../../src/testing.ts';
import { changed, createWorld, fingerprint, type World } from '../isolation/world.ts';

let w: World;
beforeAll(async () => {
  w = await createWorld(testApp());
}, 240_000);

describe('the world of the isolation suite', () => {
  it.each(['a', 'b'] as const)(
    'personal world: the owner of tenant %s has a layer, and its fingerprint sees a change of it',
    async (name) => {
      const { ids } = w[name];
      const own = ownRows('personal_users', personalUser(ids.tenantId, ids.ownerId));
      const before = await fingerprint(w[name]);
      const rows = await inTenant(
        'client',
        'tenant',
        ids.tenantId,
        (c) =>
          c.query(
            `update tenant.personal_users set has_pages = true where ${own.text}
             returning has_layout, has_fields`,
            [...own.params],
          ),
        true,
      );
      expect(rows).toEqual([{ has_layout: true, has_fields: true }]);
      expect(changed(before, await fingerprint(w[name]))).toEqual(['tenant.personal_users']);
    },
  );

  it.each(['a', 'b'] as const)(
    'personal world: the owner of tenant %s has own fields and a value, and its fingerprint sees a change of each',
    async (name) => {
      const { ids, sentinel, ownIds } = w[name];
      const who = personalUser(ids.tenantId, ids.ownerId);
      const run = (text: string, params: readonly unknown[]) =>
        inTenant('client', 'tenant', ids.tenantId, (c) => c.query(text, params), true);
      const fields = ownRows('personal_fields', who);
      const values = ownRows('personal_values', who);

      expect(
        await run(
          `select id::text, type_id::text, label, removed_at from tenant.personal_fields
            where ${fields.text} order by position`,
          [...fields.params],
        ),
      ).toEqual([
        {
          id: ids.personalFieldId,
          type_id: ids.sharedTypeId,
          label: `${sentinel} own field`,
          removed_at: null,
        },
        {
          id: ids.sparePersonalFieldId,
          type_id: ids.sharedTypeId,
          label: `${sentinel} spare own field`,
          removed_at: null,
        },
      ]);
      expect(
        await run(
          `select type_id::text, record_id::text, data from tenant.personal_values
            where ${values.text}`,
          [...values.params],
        ),
      ).toEqual([
        {
          type_id: ids.sharedTypeId,
          record_id: ids.recordId,
          data: { [ids.personalFieldId]: `${sentinel} own value` },
        },
      ]);
      // An answer to another tenant that holds one of the ids is a leak.
      expect(ownIds).toEqual(
        expect.arrayContaining([ids.personalFieldId, ids.sparePersonalFieldId]),
      );

      const start = await fingerprint(w[name]);
      await run(
        `update tenant.personal_fields set position = 5 where ${fields.text} and id = $3::uuid`,
        [...fields.params, ids.sparePersonalFieldId],
      );
      const between = await fingerprint(w[name]);
      expect(changed(start, between)).toEqual(['tenant.personal_fields']);
      await run(
        `update tenant.personal_values set updated_at = now() + interval '1 second'
          where ${values.text}`,
        [...values.params],
      );
      expect(changed(between, await fingerprint(w[name]))).toEqual(['tenant.personal_values']);
    },
  );
});
