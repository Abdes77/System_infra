// What staff set for managed accounts (Q41.1204), read through `platform_api.ads_managed_setting` as
// erp_client. The file writes `platform.ads_managed_settings`, so it works in a scratch database.
import { platformApi } from '@erp/db';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../../db/test/dated/scratch.ts';
import { PLATFORM_RULES } from '../../../src/advertising/managed/rules.ts';
import {
  type ManagedSettings,
  managedSetting,
  type SettingKey,
  settingSchemas,
} from '../../../src/advertising/managed/settings.ts';

const scratch = scratchDatabases('erp_ads_settings_');
let owner: ReturnType<ScratchDb['connect']>;
let api: ReturnType<typeof platformApi>;

beforeAll(async () => {
  const db = await scratch.createMigrated();
  owner = db.connect('migrator');
  api = platformApi('client', db.env);
}, SCRATCH_TIMEOUT_MS);
afterEach(async () => {
  await owner`delete from platform.ads_managed_settings`;
  vi.restoreAllMocks();
});

const store = (key: string, value: unknown) =>
  owner`insert into platform.ads_managed_settings (key, value)
    values (${key}, ${JSON.stringify(value)}::text::jsonb)
    on conflict (key) do update set value = excluded.value`;
const read = <K extends SettingKey>(key: K) => managedSetting(key, api);

const shut = {
  all: false,
  google: false,
  meta: false,
  microsoft: false,
  tiktok: false,
  linkedin: false,
};
const HELD = [
  'locksmith',
  'garage_doors',
  'finance',
  'health',
  'legal_claims',
  'gambling',
  'alcohol',
  'weapons',
  'adult',
  'other',
];
const SLOTS = {
  google: { active: 50, perWeek: 15 },
  meta: { active: 5, perWeek: 5 },
  microsoft: { active: 20, perWeek: 20 },
  tiktok: { active: 1000, perWeek: 100 },
  linkedin: { active: 1000, perWeek: 25 },
};
const address = {
  street: 'Example Street 1',
  city: 'Berlin',
  region: '',
  postalCode: '10115',
  country: 'DE',
};

const UNSET: ManagedSettings = {
  opening: shut,
  slots: SLOTS,
  deposits: { on: false },
  heldTrades: HELD,
  tiktokTrades: null,
  ourAddress: null,
  centerCurrency: null,
  leaveAfterDays: 90,
  ourLegalName: null,
};
const KEYS = Object.keys(UNSET) as SettingKey[];

/** Per key: what is stored, and what it reads as. */
const SET: { [K in SettingKey]: [unknown, ManagedSettings[K]] } = {
  opening: [
    { all: true, google: true },
    { ...shut, all: true, google: true },
  ],
  slots: [
    { meta: { active: 0, perWeek: 2 }, google: { active: 2500 } },
    { ...SLOTS, meta: { active: 0, perWeek: 2 }, google: { active: 2500, perWeek: 15 } },
  ],
  deposits: [{ on: true }, { on: true }],
  heldTrades: [['bakery'], ['bakery']],
  tiktokTrades: [{ bakery: '290000000001' }, { bakery: '290000000001' }],
  ourAddress: [address, address],
  centerCurrency: ['EUR', 'EUR'],
  leaveAfterDays: [30, 30],
  ourLegalName: ['  Example Ltd  ', 'Example Ltd'],
};

/** Values of the wrong form; each reads as if the key were not set. */
const BROKEN: Record<SettingKey, unknown[]> = {
  opening: [
    true,
    'open',
    [],
    { google: true },
    { all: 'true', google: true },
    { all: true, google: 1 },
    { all: true, google: true, amazon: true },
  ],
  slots: [1, 'many', [], { meta: 5 }, { meta: { active: '9', perWeek: -1 } }],
  deposits: [true, {}, { on: 'true' }, { on: 1 }, { on: true, more: 1 }],
  heldTrades: [[], 'bakery', {}, [1], ['no_such_trade'], ['Locksmith']],
  tiktokTrades: [[], { bakery: 290 }, { bakery: '0' }, { bakery: 'food' }, { nothing: '1' }],
  ourAddress: [
    {},
    'Berlin',
    { ...address, street: '' },
    { ...address, country: 'Germany' },
    // What Microsoft's wire refuses: no state or no code in the US and Canada, a street that does not
    // fit four lines of 35 characters.
    { ...address, country: 'US' },
    { ...address, country: 'US', region: 'WA', postalCode: ' ' },
    { ...address, country: 'CA', region: 'CA-', postalCode: 'K1A 0B1' },
    { ...address, street: 'x'.repeat(36) },
    { ...address, street: Array(5).fill('x'.repeat(20)).join(' ') },
  ],
  centerCurrency: ['eur', 'EURO', 978],
  leaveAfterDays: [0, -1, 1.5, '30', 3651],
  ourLegalName: ['', '   ', 7, ['Example Ltd'], 'x'.repeat(513)],
};

describe('the staff settings', () => {
  it('has a schema for every key', () => {
    expect(Object.keys(settingSchemas)).toEqual(KEYS);
    expect(Object.keys(SLOTS)).toEqual(Object.keys(PLATFORM_RULES));
  });

  it.each(KEYS)('%s: unset reads as the closed default, without a log line', async (key) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await read(key)).toStrictEqual(UNSET[key]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(KEYS)('%s: set reads as set; a change is read at once', async (key) => {
    const [stored, expected] = SET[key];
    expect(await read(key)).toStrictEqual(UNSET[key]);
    await store(key, stored);
    expect(await read(key)).toStrictEqual(expected);
    await owner`delete from platform.ads_managed_settings where key = ${key}`;
    expect(await read(key)).toStrictEqual(UNSET[key]);
  });

  it.each(KEYS)('%s: broken reads as the closed default and logs the key only', async (key) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const value of BROKEN[key]) {
      await store(key, value);
      expect(await read(key), JSON.stringify(value)).toStrictEqual(UNSET[key]);
      expect(warn).toHaveBeenLastCalledWith('ads.managed_setting_invalid', { key });
    }
    expect(warn).toHaveBeenCalledTimes(BROKEN[key].length);
  });

  it('a default is a fresh value: changing it changes no later read', async () => {
    (await read('opening')).google = true;
    (await read('heldTrades')).length = 0;
    expect((await read('opening')).google).toBe(false);
    expect(await read('heldTrades')).toStrictEqual(HELD);
  });

  it('slots: a number that can be read holds beside one that cannot, as in the database', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store('slots', { meta: { active: 0, perWeek: 'x' }, google: { active: 1e9 } });
    expect(await read('slots')).toStrictEqual({ ...SLOTS, meta: { active: 0, perWeek: 5 } });
  });

  it('heldTrades: a broken list holds the defaults and every trade it names', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store('heldTrades', ['bakery', 'no_such_trade']);
    expect(await read('heldTrades')).toStrictEqual([...HELD, 'bakery']);
  });

  it('ourAddress: what the wire takes is set, up to four full lines', async () => {
    for (const value of [
      { ...address, country: 'US', region: 'US-WA', postalCode: '98052' },
      { ...address, country: 'CA', region: 'ON', postalCode: 'K1A 0B1' },
      { ...address, street: Array(4).fill('x'.repeat(34)).join(' ') },
      { ...address, postalCode: '', country: 'IE' },
    ]) {
      await store('ourAddress', value);
      expect(await read('ourAddress')).toStrictEqual(value);
    }
  });

  it.each([
    [0, null],
    [1, 'x'],
    [512, 'x'.repeat(512)],
    [513, null],
  ])('ourLegalName of %i characters', async (length, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store('ourLegalName', 'x'.repeat(length));
    expect(await read('ourLegalName')).toBe(expected);
  });
});
