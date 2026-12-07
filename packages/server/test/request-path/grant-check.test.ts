// The grant check of `meta.grant`: one key, or any key of a list; an empty list refuses.
import { describe, expect, it } from 'vitest';
import type { RequestContext } from '../../src/context.ts';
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
