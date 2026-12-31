// The world of K1 (../isolation/world.ts) holds a row of `tenant.personal_users` and two of
// `tenant.personal_pages` for the owner of each of its tenants (TUP5S02, TUP3S02). The fingerprint of a tenant reads every tenant table, also an empty one, so
// without those rows "nothing of B changed" would say nothing of these tables and no case of the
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
            `update tenant.personal_users set has_fields = true where ${own.text}
             returning has_layout, has_pages`,
            [...own.params],
          ),
        true,
      );
      expect(rows).toEqual([{ has_layout: true, has_pages: true }]);
      expect(changed(before, await fingerprint(w[name]))).toEqual(['tenant.personal_users']);
    },
  );

  it.each(['a', 'b'] as const)(
    'personal world: the owner of tenant %s has two pages of their own, and its fingerprint sees a new title',
    async (name) => {
      const { ids, sentinel } = w[name];
      const own = ownRows('personal_pages', personalUser(ids.tenantId, ids.ownerId));
      const pages = await inTenant('client', 'tenant', ids.tenantId, (c) =>
        c.query<{ id: string; title: string; screen: unknown }>(
          `select id::text, title, screen from tenant.personal_pages where ${own.text}
            order by position`,
          [...own.params],
        ),
      );
      expect(pages.map(({ id }) => id)).toEqual([ids.personalPageId, ids.sparePersonalPageId]);
      for (const { title, screen } of pages) {
        expect(title).toContain(sentinel);
        expect(JSON.stringify(screen)).toContain(sentinel);
      }
      const before = await fingerprint(w[name]);
      const renamed = await inTenant(
        'client',
        'tenant',
        ids.tenantId,
        (c) =>
          c.query(
            `update tenant.personal_pages set title = 'another' where ${own.text} and id = $3::uuid
             returning 1 as one`,
            [...own.params, ids.personalPageId],
          ),
        true,
      );
      expect(renamed).toHaveLength(1);
      expect(changed(before, await fingerprint(w[name]))).toEqual(['tenant.personal_pages']);
    },
  );
});
