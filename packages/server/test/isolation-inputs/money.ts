// Isolation inputs of part 14 (docs/design/part-14.md section 5), used by
// isolation/part-14.test.ts and, through `procedures`, by the generated suite of the tenant API
// (isolation/procedures.test.ts): the procedures of `money.*`, with tenant B's legal entity id in
// place of A's. Case 1: the batches platform_api.fx_rates_put must refuse whole
// (INVALID_BATCH), as data over the days of the run. Each holds one valid item besides the bad
// one, so a refusal also proves nothing of the batch was stored. Later steps of part 14 add their
// procedures to `procedures`. Each tenant of the world has a manual USD to SEK rate on a day of its
// own (`manualRateDay`): `money.rates.remove` swaps B's day in, so its key is B's row.
//
// erp_test is shared and lasts across runs, and platform.fx_rates has no tenant column: case 1
// owns the codes QB? and the weekdays 75 to 100 days back (UTC). Case 2 runs the cron job
// `money-rates-fetch` with the fixture adapter: it writes only the fixture's own rates on the
// fixture's days (five weekdays before today), which the cron route of other tests also stores,
// and deletes nothing. Case 10: the `legalEntity` field of A's shared type and one entity per
// tenant. Case 11 imports a CSV row into that type, once per company cell.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

/** A code no entity of the tenant has yet (`[A-Z0-9]{1,8}`): each valid create makes a new one. */
const freshCode = (): string => `K${newId().replaceAll('-', '').slice(-7).toUpperCase()}`;

/** Above every number the world's own records take; it rises at each call, as the counter must. */
let nextNumber = 1_000_000;

export const procedures: ProcedureInputs = {
  'money.context': { input: () => undefined, swap: {} },
  'money.entities.list': { input: () => undefined, swap: {} },
  'money.entities.create': {
    input: () => ({ code: freshCode(), name: 'k1 entity', baseCurrency: 'EUR' }),
    swap: {},
  },
  'money.entities.update': {
    input: (t) => ({
      id: t.entityId,
      expectedVersion: t.entityVersion,
      patch: { legalName: 'k1 legal name' },
    }),
    swap: { entityId: 'entityId' },
  },
  'money.entities.setArchived': {
    input: (t) => ({ id: t.entityId, archived: false }),
    swap: { entityId: 'entityId' },
  },
  'money.entities.setDefault': {
    input: (t) => ({ id: t.entityId }),
    swap: { entityId: 'entityId' },
  },
  'money.currencies.list': { input: () => undefined, swap: {} },
  'money.currencies.set': { input: () => ({ codes: ['EUR', 'SEK'] }), swap: {} },
  'money.rates.list': { input: () => undefined, swap: {} },
  'money.rates.table': { input: () => undefined, swap: {} },
  'money.rates.set': {
    input: (t) => ({ base: 'USD', quote: 'SEK', day: t.manualRateDay, rate: '10.5', note: 'k1' }),
    swap: {},
  },
  'money.rates.remove': {
    input: (t) => ({ base: 'USD', quote: 'SEK', day: t.manualRateDay }),
    swap: { manualRateDay: 'manualRateDay' },
    // The valid call removes A's rate: it is set again first, so the call holds on every run.
    prepare: async (call, t) => {
      const res = await call('money.rates.set', {
        base: 'USD',
        quote: 'SEK',
        day: t.manualRateDay,
        rate: '10.5',
      });
      if (res.status !== 200) throw new Error(`money.rates.set answered ${res.status}`);
    },
  },
  'money.numbering.list': { input: () => undefined, swap: {} },
  // No swap: the field id is the same in both tenants, as with two tenants on one template, so
  // B's id in its place is the same call. Part 14 case 12 sends a field and scopes of B alone.
  'money.numbering.setNext': {
    input: (t) => {
      nextNumber += 1;
      return { fieldId: t.numberFieldId, scope: '', next: nextNumber };
    },
    swap: {},
  },
  'money.packs.list': { input: () => undefined, swap: {} },
  'money.packs.status': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
  },
  'money.packs.defaults': { input: () => ({ country: 'SE' }), swap: {} },
  // The world applied it to its entity, where the call would write nothing: `prepare` makes an entity
  // without a pack and puts its id in place of A's, so the valid call installs. Last of the calls
  // that name the entity.
  'money.packs.apply': {
    input: (t) => ({ legalEntityId: t.entityId }),
    swap: { entityId: 'entityId' },
    prepare: async (call, t) => {
      const res = (await call('money.entities.create', {
        ...{ code: freshCode(), name: 'k1 pack entity', baseCurrency: 'SEK', country: 'SE' },
      })) as { status: number; data?: { id?: string } };
      if (res.status !== 200 || !res.data?.id) {
        throw new Error(`money.entities.create answered ${res.status}`);
      }
      t.entityId = res.data.id;
    },
  },
};

/** The band of case 1, in days back from today. */
export const FX_BAND = { from: 100, to: 75 } as const;

const DAY_MS = 86_400_000;
/** `day` moved by `days` (UTC dates, `YYYY-MM-DD`). */
export const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** 1 (Monday) to 7 (Sunday). */
export const isoDow = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
const weekday = (day: string): boolean => isoDow(day) < 6;

/** The days case 1 uses, from today (UTC). */
export interface FxDays {
  /** A weekday of the band, stored first. */
  stored: string;
  /** The next weekday after `stored`. */
  next: string;
  /** A weekday at least 3 days ahead. */
  future: string;
  /** A Saturday of the band. */
  weekend: string;
  /** The newest weekday at least 121 days back. */
  tooOld: string;
}

export function fxDays(today: string): FxDays {
  let stored = shiftDay(today, -90);
  while (!weekday(stored)) stored = shiftDay(stored, -1);
  let next = shiftDay(stored, 1);
  while (!weekday(next)) next = shiftDay(next, 1);
  let future = shiftDay(today, 3);
  while (!weekday(future)) future = shiftDay(future, 1);
  let weekend = shiftDay(today, -FX_BAND.from + 1);
  while (isoDow(weekend) !== 6) weekend = shiftDay(weekend, 1);
  let tooOld = shiftDay(today, -121);
  while (!weekday(tooOld)) tooOld = shiftDay(tooOld, -1);
  return { stored, next, future, weekend, tooOld };
}

/** The rate stored on `stored` for QBA; the 60 % case moves it on `next`. */
export const FX_STORED = { currency: 'QBA', rate: '1.5' } as const;

/** The valid item every refused batch carries besides its bad one. */
export const fxValidItem = (d: FxDays) => ({ day: d.next, currency: 'QBB', rate: '1.25' });

export interface FxRefusal {
  name: string;
  provider: string;
  batch: (d: FxDays) => unknown[];
}

export const fxRefusals: FxRefusal[] = [
  {
    name: 'a future weekday',
    provider: 'ecb',
    batch: (d) => [fxValidItem(d), { day: d.future, currency: 'QBC', rate: '1' }],
  },
  {
    name: 'a weekend day',
    provider: 'ecb',
    batch: (d) => [fxValidItem(d), { day: d.weekend, currency: 'QBC', rate: '1' }],
  },
  {
    name: 'a day 121 days back',
    provider: 'ecb',
    batch: (d) => [fxValidItem(d), { day: d.tooOld, currency: 'QBC', rate: '1' }],
  },
  {
    name: 'a rate of 0',
    provider: 'ecb',
    batch: (d) => [fxValidItem(d), { day: d.next, currency: 'QBC', rate: '0' }],
  },
  {
    name: 'a rate 60 % off the day before',
    provider: 'ecb',
    batch: (d) => [fxValidItem(d), { day: d.next, currency: FX_STORED.currency, rate: '2.4' }],
  },
  {
    name: 'an unknown provider',
    provider: 'fed',
    batch: (d) => [fxValidItem(d)],
  },
  {
    name: 'an extra key',
    provider: 'ecb',
    batch: (d) => [fxValidItem(d), { day: d.next, currency: 'QBC', rate: '1', source: 'k1' }],
  },
  {
    name: '5,001 items',
    provider: 'ecb',
    batch: (d) => Array.from({ length: 5001 }, () => fxValidItem(d)),
  },
];

/** What the client role tries on the table itself: each is refused with 42501. */
export const fxTableStatements: string[] = [
  `select * from platform.fx_rates`,
  `insert into platform.fx_rates (provider, day, base, currency, rate)
     values ('ecb', '2026-01-05', 'EUR', 'QBD', 1)`,
  `update platform.fx_rates set rate = 2 where currency = 'QBA'`,
  `delete from platform.fx_rates where currency = 'QBA'`,
];

/** Case 2: the budget the cron route gives the job (above the job's 12 s threshold). */
export const FX_FETCH_BUDGET_MS = 20_000;

/** Case 10: the key of the `legalEntity` field A's shared type gets, published in A only. */
export const ENTITY_FIELD_KEY = 'x_k1_company';

/** Case 10: the draft operation that adds that field, `fieldId`, to the type `typeId`. */
export const addEntityField = (typeId: string, fieldId: string) => ({
  op: 'add' as const,
  object: {
    id: fieldId,
    kind: 'field' as const,
    key: ENTITY_FIELD_KEY,
    body: { typeId, type: 'legalEntity', name: { en: ENTITY_FIELD_KEY }, order: 93 },
  },
});

/** Case 10: an entity made for it in A and one in B; A has no entity with the code of B's. */
export const CASE_ENTITIES = {
  a: { code: 'K1OWN', name: 'k1 company of A', baseCurrency: 'EUR' },
  b: { code: 'K1BONLY', name: 'k1 company of B', baseCurrency: 'EUR' },
} as const;

/** Case 11: a code no tenant of the case has, the random value beside B's code. */
export const UNKNOWN_CODE = 'K1NONE';

/** Case 11: a CSV file of one row, the name field (`nameKey`) and the company cell `cell`. */
export const companyImport = (nameKey: string, cell: string): string =>
  `${nameKey},${ENTITY_FIELD_KEY}\r\nk1 company row,${cell}\r\n`;
