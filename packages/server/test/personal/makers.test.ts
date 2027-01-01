// The makers of a `PersonalUser` (docs/design/part-47.md section 4): each gives the user of what
// its caller holds, and a wrong id is refused without being named.
import { readFileSync } from 'node:fs';
import { ownRows, type PersonalUser } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import type { TenantContext } from '../../src/middleware/context.ts';
import * as makers from '../../src/personal/makers.ts';

/** A context of `tenantId` whose signed-in user is somebody else than the one asked for. */
const context = (tenantId: string) =>
  ({ tenant: { id: tenantId }, user: { id: newId() } }) as unknown as TenantContext;

/** Every maker as a function of the two ids, in the form its caller holds them. */
const MAKERS: Record<string, (tenantId: string, userId: string) => PersonalUser> = {
  sweepUser: (tenantId, userId) => makers.sweepUser({ tenantId, userId }),
  forgetUser: (tenantId, userId) => makers.forgetUser(tenantId, userId),
  sharedPageOwner: (tenantId, ownerId) => makers.sharedPageOwner({ tenantId, ownerId }),
  resetUser: (tenantId, userId) => makers.resetUser(context(tenantId), userId),
  exportUser: (tenantId, userId) => makers.exportUser(tenantId, userId),
};

describe('the makers', () => {
  it.each(Object.entries(MAKERS))(
    'maker %s: the tenant and the user its caller holds',
    (_, make) => {
      const [tenantId, userId] = [newId(), newId()];
      const who = make(tenantId, userId);
      expect({ ...who }).toEqual({ tenantId, userId });
      // A real one: the builder of the condition takes it.
      expect(ownRows('personal_users', who).params).toEqual([tenantId, userId]);
    },
  );

  it.each(Object.entries(MAKERS))('maker %s: a wrong id is refused and not named', (_, make) => {
    const good = newId();
    for (const bad of ['somebody', `${good}x`, '']) {
      expect(() => make(bad, good)).toThrow(
        new TypeError('personalUser: the tenant id must be a UUID'),
      );
      expect(() => make(good, bad)).toThrow(
        new TypeError('personalUser: the user id must be a UUID'),
      );
    }
  });

  it('maker exportUser: the head of makers.ts and the check name its one importer', () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
    const line = read('../../src/personal/makers.ts')
      .split('\n')
      .find((text) => text.startsWith('// | `exportUser`'));
    expect(line?.split('|').at(-2)?.trim()).toBe('export.ts');
    expect(read('../../../../tools/checks/personal-tables.mjs')).toContain(
      "  exportUser: ['packages/server/src/personal/export.ts'],\n",
    );
    expect(read('../../src/personal/export.ts')).toContain(
      "import { exportUser } from './makers.ts';",
    );
  });

  it('maker resetUser: the user named, in the tenant of the context, not the signed-in admin', () => {
    const ctx = context(newId());
    const userId = newId();
    const who = makers.resetUser(ctx, userId);
    expect([who.tenantId, who.userId]).toEqual([ctx.tenant.id, userId]);
    expect(who.userId).not.toBe(ctx.user.id);
  });
});
