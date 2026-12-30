// The settings of the personal layer (TUP5S03, docs/design/part-47.md section 8): what holds
// without a stored value, the limits of the two lists, that no preset holds them, and a value set
// and read back through the reader of a request (`moduleSettingsFor`).
import { PERSONAL_LIMITS } from '@erp/config';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { resolveModule, validateSetting } from '@erp/settings-registry';
import { describe, expect, it } from 'vitest';
import {
  PERSONAL_FIELDS,
  PERSONAL_KEEP_VISIBLE,
  PERSONAL_LAYOUT,
  PERSONAL_MODULE,
  PERSONAL_OFF_FOR,
  PERSONAL_PAGES,
  PERSONAL_SHARE,
  PERSONAL_SHARE_MODES,
  personalSettings,
} from '../../src/personal/settings.ts';
import { moduleSettingsFor } from '../../src/settings-module/resolver.ts';
import { setTenantValue } from '../../src/settings-module/store.ts';
import { actorOf, failure, freshTenant } from '../settings-module/fixtures.ts';

const DEFAULTS = {
  [PERSONAL_LAYOUT]: true,
  [PERSONAL_FIELDS]: true,
  [PERSONAL_PAGES]: true,
  [PERSONAL_SHARE]: 'off',
  [PERSONAL_KEEP_VISIBLE]: [],
  [PERSONAL_OFF_FOR]: [],
};
const KEYS = Object.keys(DEFAULTS);
const LISTS = [
  [PERSONAL_KEEP_VISIBLE, 200],
  [PERSONAL_OFF_FOR, 400],
] as const;

const ids = (n: number): string[] => Array.from({ length: n }, () => newId());
const declared = (key: string) => {
  const setting = personalSettings.find(key);
  if (!setting) throw new Error(`no setting ${key}`);
  return setting;
};
/** Where and why a value is refused (`custom` at an entry: named before); none when it is taken. */
const codes = (key: string, value: unknown): string[] => {
  const checked = validateSetting(declared(key), value);
  return checked.ok ? [] : checked.problems.map((p) => [...p.path, p.code].join('.'));
};

type Tenant = { db: TenantDb; planKey: string };
/** Every setting as a request of the tenant reads it: a new context each time. */
const inForce = async ({ db, planKey }: Tenant) => {
  const reader = moduleSettingsFor({ db, runtime: { planKey } } as never);
  const out: Record<string, unknown> = {};
  for (const key of KEYS) out[key] = await reader.value(PERSONAL_MODULE, key);
  return out;
};
const store = (t: Tenant, key: string, value: unknown) =>
  setTenantValue(t.db, actorOf(), {
    module: PERSONAL_MODULE,
    key,
    value: value as never,
    expectedVersion: null,
  });

describe('module personal', () => {
  it('personal settings of a workspace that chose nothing: the three parts on, sharing off, nobody left out', async () => {
    expect(personalSettings.settings.map((s) => s.key).sort()).toEqual([...KEYS].sort());
    expect(await inForce(await freshTenant())).toEqual(DEFAULTS);
  });

  it('personal settings take 200 ids that stay visible and 400 members, and not one more', () => {
    expect([PERSONAL_LIMITS.keepVisible, PERSONAL_LIMITS.offFor]).toEqual([200, 400]);
    for (const [key, most] of LISTS) {
      expect(codes(key, ids(most)), key).toEqual([]);
      expect(codes(key, ids(most + 1)), key).toEqual(['too_big']);
    }
  });

  it('personal settings refuse an id named twice, in other letters too, and a text that is no id', () => {
    for (const [key] of LISTS) {
      const id = newId();
      expect(codes(key, [id, newId(), id]), key).toEqual(['2.custom']);
      expect(codes(key, [id, id.toUpperCase()]), key).toEqual(['1.custom']);
      expect(codes(key, [id.slice(1)]), key).toEqual(['0.too_small']);
      expect(codes(key, [`${id}0`]), key).toEqual(['0.too_big']);
    }
  });

  it('personal settings know three ways to share and refuse a fourth', () => {
    for (const mode of PERSONAL_SHARE_MODES) expect(codes(PERSONAL_SHARE, mode)).toEqual([]);
    expect(PERSONAL_SHARE_MODES).toEqual(['off', 'users', 'users_and_teams']);
    expect(codes(PERSONAL_SHARE, 'everybody')).toHaveLength(1);
  });

  it('personal settings of a preset hold the parts, never sharing (C47-6) nor the two lists', () => {
    const row = (key: string, value: unknown) => ({ key, value, version: null, updatedAt: null });
    const resolved = resolveModule(personalSettings, {
      preset: [
        row(PERSONAL_PAGES, false),
        row(PERSONAL_SHARE, 'users'),
        ...LISTS.map(([key]) => row(key, ids(1))),
      ],
      tenant: [],
    });
    const values = Object.entries(resolved.settings).map(([key, s]) => [key, s.value]);
    expect(Object.fromEntries(values)).toEqual({
      ...DEFAULTS,
      [PERSONAL_PAGES]: false,
    });
    expect(resolved.issues.map((i) => [i.layer, i.key, i.reason]).sort()).toEqual(
      [PERSONAL_SHARE, ...LISTS.map(([key]) => key)]
        .map((key) => ['preset', key, 'scope_not_allowed'])
        .sort(),
    );
  });

  it('personal settings are set by a workspace and read back, each on its own and for that workspace alone', async () => {
    const [own, other] = [await freshTenant(), await freshTenant()];
    const chosen = {
      [PERSONAL_LAYOUT]: false,
      [PERSONAL_FIELDS]: false,
      [PERSONAL_PAGES]: false,
      [PERSONAL_SHARE]: 'users_and_teams',
      [PERSONAL_KEEP_VISIBLE]: ids(200),
      // The longest list the store must take: its size limit is in bytes.
      [PERSONAL_OFF_FOR]: ids(400),
    };
    let expected: Record<string, unknown> = DEFAULTS;
    for (const [key, value] of Object.entries(chosen)) {
      await store(own, key, value);
      expected = { ...expected, [key]: value };
      expect(await inForce(own), key).toEqual(expected);
    }
    expect(await failure(store(other, PERSONAL_OFF_FOR, ids(401)))).toMatchObject({
      issues: [{ path: 'value', code: 'too_big' }],
    });
    expect(await inForce(other)).toEqual(DEFAULTS);
  });
});
