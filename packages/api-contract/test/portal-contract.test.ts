// The portal contract of track T20A (docs/design/part-20.md 4.3): exactly `portal.me` and
// `portal.profileSet`, each with its feature key, access rule and effect; the name is trimmed and
// 1 to 100 characters.
import { describe, expect, it } from 'vitest';
import { contractToJson, portalContract, portalProfileSetInputSchema } from '../src/index.ts';

describe('portalContract', () => {
  it('holds exactly portal.me and portal.profileSet with their metas', () => {
    const procedures = contractToJson(portalContract).procedures.map((p) => ({
      path: p.path,
      meta: p.meta,
    }));
    expect(procedures).toEqual([
      { path: 'portal.me', meta: { access: 'session-or-link', effect: 'read', feature: 'portal' } },
      {
        path: 'portal.profileSet',
        meta: { access: 'session', effect: 'change', feature: 'portal' },
      },
    ]);
  });

  it('trims the name of profileSet and takes 1 to 100 characters', () => {
    expect(portalProfileSetInputSchema.parse({ name: '  Ada  ' })).toEqual({ name: 'Ada' });
    expect(portalProfileSetInputSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(portalProfileSetInputSchema.safeParse({ name: 'x'.repeat(100) }).success).toBe(true);
    expect(portalProfileSetInputSchema.safeParse({ name: 'x'.repeat(101) }).success).toBe(false);
    expect(portalProfileSetInputSchema.safeParse({}).success).toBe(false);
  });
});
