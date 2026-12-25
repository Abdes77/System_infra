// `loadAccess`: the configuration of a member names nothing their own policy hides (configuration.md
// §5.5, §5.8), from the first answer, from the cache and in a preview; members with the rights of
// their roles still share one result. This is the one place every procedure gets `ctx.config` from
// (`config.resolved`, the assistant's schema, print and reports). The case is that of
// ../member-policy.test.ts.
import { ORG_ATTRIBUTES_CAP } from '@erp/permissions';
import type { AttributeCache } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  type ConfigDoc,
  loadAccess,
  loaderStats,
  type PreviewOptions,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import { purgeTenants, type Tenant, tenantWith } from '../contract/helpers.ts';
import { AMOUNT, HELD, id, input, NAME, TEAM_FIELD, TEAM_ONLY } from '../member-policy-support.ts';

const FEW = id(91);
const OTHER_FEW = id(92);
const MANY = id(93);
const colleagues = Array.from({ length: ORG_ATTRIBUTES_CAP + 1 }, (_, i) => id(1000 + i));
const attributes: AttributeCache = {
  get: async (_db, userId) => ({
    orgUnits: [],
    orgUnitsBelow: [],
    groups: [],
    colleagues: userId === MANY ? colleagues : [userId],
    primaryOrgUnit: null,
  }),
  clear: () => undefined,
};

let tenant: Tenant;
beforeAll(async () => {
  tenant = await tenantWith(input.doc as ConfigDoc, []);
});
beforeEach(() => resetLoaderCaches());
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

const ask = async (userId: string, preview?: PreviewOptions) => {
  const access = await loadAccess({
    tenantId: tenant.tenantId,
    user: { id: userId },
    features: input.features,
    roles: { get: async () => [...HELD], clear: () => undefined },
    attributes,
    preview,
  });
  return { ...access, text: JSON.stringify([access.config, access.drawn ?? null]) };
};
const names = (text: string) => [AMOUNT, TEAM_ONLY, TEAM_FIELD].filter((n) => text.includes(n));

it('names nothing to a member that their policy hides, in any order of asking', async () => {
  for (const order of [
    [FEW, MANY, FEW, MANY],
    [MANY, FEW, MANY, FEW],
  ]) {
    resetLoaderCaches();
    for (const user of order) {
      const { text } = await ask(user);
      expect(names(text)).toEqual(user === MANY ? [] : [AMOUNT, TEAM_ONLY, TEAM_FIELD]);
      expect(text).toContain(NAME);
    }
    // One computation for each of the two policies; the second time both come from the cache.
    expect(loaderStats()).toEqual({ resolved: 2, hits: 2 });
  }
});

it('members with the rights of their roles share one result', async () => {
  const one = await ask(FEW);
  const two = await ask(OTHER_FEW);
  expect(two.config).toBe(one.config);
  expect(loaderStats()).toEqual({ resolved: 1, hits: 1 });
});

it('holds in every preview', async () => {
  for (const stack of ['full', 'pages'] as const) {
    for (const asRoles of [undefined, HELD]) {
      const preview = { stack, readOnly: true, ...(asRoles ? { asRoles } : {}) } as PreviewOptions;
      expect(names((await ask(MANY, preview)).text), `${stack} ${asRoles ?? ''}`).toEqual([]);
      expect(names((await ask(FEW, preview)).text)).toContain(AMOUNT);
    }
  }
});
