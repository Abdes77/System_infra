// The grant check of `meta.grant`: one key, or any key of a list; an empty list refuses.
import { grantsOf, type RoleDef } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { holdsGrant, type RequestContext } from '../../src/context.ts';
import { noGrants } from '../../src/middleware/context.ts';
import { holdsAnyGrant } from '../../src/middleware/rpc.ts';

const ctx = {} as RequestContext;
const holding = (...held: string[]) => {
  const asked: string[] = [];
  const ask = async (_c: RequestContext, key: string) => {
    asked.push(key);
    return held.includes(key);
  };
  return { ask, asked };
};

describe('holdsAnyGrant', () => {
  it('a single key passes when held and refuses when not', async () => {
    expect(await holdsAnyGrant(ctx, 'customize', holding('customize').ask)).toBe(true);
    expect(await holdsAnyGrant(ctx, 'customize', holding('manageMembers').ask)).toBe(false);
  });

  it('a list passes when one key is held (any of, not all of)', async () => {
    const h = holding('config.publish');
    expect(await holdsAnyGrant(ctx, ['config.edit.pages', 'config.publish'], h.ask)).toBe(true);
    expect(h.asked).toEqual(['config.edit.pages', 'config.publish']);
  });

  it('a list refuses when no key is held', async () => {
    const h = holding('manageMembers');
    expect(await holdsAnyGrant(ctx, ['config.edit.pages', 'config.publish'], h.ask)).toBe(false);
    expect(h.asked).toEqual(['config.edit.pages', 'config.publish']);
  });

  it('an empty list refuses and asks nothing', async () => {
    const h = holding('customize');
    expect(await holdsAnyGrant(ctx, [], h.ask)).toBe(false);
    expect(h.asked).toEqual([]);
  });
});

// The same check with the `holdsGrant` of the request path and the grants `grantsOf` gives.
describe("holdsAnyGrant with the grants of the user's roles", () => {
  const R1 = '0190e000-0000-7000-8000-000000000001';
  // `holdsGrant` reads `ctx.grants` (the published grants) only; `null`: a context without a
  // configuration, whose grants are all false.
  const member = (grants: RoleDef['grants'] | null): RequestContext =>
    ({
      grants: grants === null ? noGrants() : grantsOf([{ id: R1, grants, rules: {} }]),
      config: null,
    }) as unknown as RequestContext;
  const builderKeys = ['config.edit.pages', 'config.publish'] as const;

  it('customize passes a list of builder keys and a single one, not manageMembers', async () => {
    const ctx = member({ customize: true });
    expect(await holdsAnyGrant(ctx, builderKeys, holdsGrant)).toBe(true);
    expect(await holdsAnyGrant(ctx, 'config.edit.roles', holdsGrant)).toBe(true);
    expect(await holdsAnyGrant(ctx, 'manageMembers', holdsGrant)).toBe(false);
    expect(await holdsAnyGrant(ctx, ['manageMembers'], holdsGrant)).toBe(false);
  });

  it('a builder key passes a list that names it and nothing else', async () => {
    const ctx = member({ 'config.publish': true });
    expect(await holdsAnyGrant(ctx, builderKeys, holdsGrant)).toBe(true);
    expect(await holdsAnyGrant(ctx, ['config.edit.pages', 'config.edit.data'], holdsGrant)).toBe(
      false,
    );
    expect(await holdsAnyGrant(ctx, 'customize', holdsGrant)).toBe(false);
    expect(await holdsAnyGrant(ctx, ['customize', 'manageMembers'], holdsGrant)).toBe(false);
  });

  it('refuses a user without grants, a context without a configuration and an unknown key', async () => {
    expect(await holdsAnyGrant(member({}), builderKeys, holdsGrant)).toBe(false);
    expect(await holdsAnyGrant(member(null), builderKeys, holdsGrant)).toBe(false);
    expect(await holdsAnyGrant(member({ customize: true }), [], holdsGrant)).toBe(false);
    expect(await holdsAnyGrant(member({ customize: true }), ['toString'], holdsGrant)).toBe(false);
  });
});

// The grants of a preview (`ctx.config.grants`, the draft's) never count.
describe('holdsGrant reads the published grants only', () => {
  const R1 = '0190e000-0000-7000-8000-000000000001';
  it('refuses when only the configuration of a preview holds the key, and the reverse', async () => {
    const drafted = grantsOf([{ id: R1, grants: { customize: true }, rules: {} }]);
    const previewOnly = {
      grants: noGrants(),
      config: { grants: drafted },
    } as unknown as RequestContext;
    for (const key of ['customize', 'config.publish', 'config.edit.roles']) {
      expect(await holdsGrant(previewOnly, key), key).toBe(false);
    }
    const publishedOnly = {
      grants: drafted,
      config: { grants: noGrants() },
    } as unknown as RequestContext;
    expect(await holdsGrant(publishedOnly, 'config.publish')).toBe(true);
  });
});
