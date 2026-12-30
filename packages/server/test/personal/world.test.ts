// The world of K1 (../isolation/world.ts) holds a row of `tenant.personal_users` for each of its
// tenants (TUP5S02). The fingerprint of a tenant reads every tenant table, also an empty one, so
// without that row "nothing of B changed" would say nothing of this table and no case of the
// isolation suite would go red.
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
      expect(rows).toEqual([{ has_layout: true, has_fields: false }]);
      expect(changed(before, await fingerprint(w[name]))).toEqual(['tenant.personal_users']);
    },
  );
});
