// What the shared suite needs of the functions it judges. TIP2, TIP3 and TIP7 write a harness for the real
// functions; `pretendedHarness` is the one of the stand-in.
import type { UnitsApi, UnitsHandles } from '../api.ts';
import type { SaleNetReader, SaleScheme } from '../margin.ts';
import { UnitRefusal } from '../refusal.ts';
import type { Money, Subject, UnitClass, UnitProfile } from '../types.ts';
import type { UnitEvent } from './options.ts';
import { createPretendedUnits } from './pretended.ts';

/** An owner is registered and on (`true`), registered and off (`false`), or not registered (absent). */
export type UnitsRegistrations<H extends UnitsHandles> = {
  purchaseOwner?: boolean;
  saleOwner?: boolean;
  saleNet?: Partial<Record<SaleScheme, SaleNetReader<H['ctx']>>>;
};

export type UnitsHarness<H extends UnitsHandles> = {
  /** Exactly these registrations, and none of a case before. */
  open(r?: UnitsRegistrations<H>): Promise<UnitsBench<H>>;
};

export type UnitsBench<H extends UnitsHandles> = {
  api: UnitsApi<H>;
  /** Puts back the registrations that were there before. */
  close(): Promise<void>;
  /** One transaction: it is kept when `work` ends well, also when `work` caught a refusal. */
  change<R>(work: (c: H['change'], tx: H['tx']) => Promise<R>): Promise<R>;
  /** A person who may do and see everything but the fields named. */
  ctx(o?: { hidden?: readonly string[] }): H['ctx'];
  /** Every key of design 3.2 is there; an empty field is `null`, never absent. */
  fields(unitId: string): Promise<Record<string, unknown> | null>;
  /** The events named `unit.*` since `open`, oldest first, and no other: a real change writes its own too. */
  events(): Promise<UnitEvent[]>;
  setAskedPrice(unitId: string, price: Money | null): Promise<void>;
  decideHold(holdId: string): Promise<void>;
  newId(): string;
  party(n: 1 | 2): Subject;
  /** Both have the currency `currency`. */
  legalEntities: readonly [string, string];
  /** A third one, whose currency is another one than `currency`. */
  foreignEntity: string;
  branches: readonly [string, string];
  /** `plain` has a measure and a kind of identifier without a pattern, and requires no field. */
  classes: {
    plain: string;
    withoutMeasure: string;
    /**
     * `field` is the id of the required field, a text, for `profile.fields`; `fieldKey` its key, as in `missing`
     * and in `required` of the class.
     */
    requiring: { key: string; field: string; fieldKey: string };
  };
  today: string;
  currency: string;
  /** The rate of `withRate` is another one on each of the last 40 days. */
  otherCurrency: { withRate: string; withoutRate: string };
  /** Into `currency`, by the rate of the day; `null` without a rate. */
  convert(amount: Money, day: string): Promise<Money | null>;
  /** The code of a refusal; `null` for any other error. */
  codeOf(error: unknown): string | null;
};

const TODAY = '2026-03-16';
const DAY = 86_400_000;
const FOREIGN_ENTITY = 'entity-3';
/** As on the server, the id of the required field is not its key. */
const REQUIRED = { id: 'id-of-needed', key: 'needed' };

/** The stand-in keeps a field by its key; `profile.fields` goes by id. */
function byKey<P extends { profile: UnitProfile }>(input: P): P {
  const { [REQUIRED.id]: value, ...others } = input.profile.fields ?? {};
  if (value === undefined) return input;
  const fields = { ...others, [REQUIRED.key]: value };
  return { ...input, profile: { ...input.profile, fields } };
}

const unitClass = (key: string, more: Partial<UnitClass> = {}): UnitClass => ({
  key,
  pack: 'suite',
  name: { en: key },
  namePlural: { en: key },
  measure: 'hours',
  measureUnit: 'h',
  storable: true,
  retired: false,
  main: null,
  identifiers: ['serial'],
  fields: [],
  required: [],
  publicFields: [],
  ...more,
});

/** Each day has a rate of its own, from 0.900 to 0.949. */
function rated(amount: Money, to: string, day: string): Money | null {
  if (amount.currency === to) return amount;
  if (amount.currency !== 'USD') return null;
  const rate = 900 + ((Date.parse(`${day}T00:00:00Z`) / DAY) % 50);
  return { amount: Math.round((amount.amount * rate) / 1000), currency: to };
}

/** A fresh stand-in for each `open`. */
export function pretendedHarness(): UnitsHarness<UnitsHandles> {
  return {
    async open(r = {}) {
      let ids = 0;
      const newId = () => `id-${String(++ids).padStart(6, '0')}`;
      const units = createPretendedUnits({
        classes: [
          unitClass('plain'),
          unitClass('without-measure', { measure: null, measureUnit: null }),
          unitClass('requiring', { fields: [REQUIRED.key], required: [REQUIRED.key] }),
        ],
        currencyOf: (entity) => (entity === FOREIGN_ENTITY ? 'USD' : 'EUR'),
        convert: rated,
        now: () => new Date(`${TODAY}T10:00:00Z`),
        newId,
      });
      const { purchaseOwner, saleOwner, saleNet = {} } = r;
      if (purchaseOwner !== undefined) {
        units.registerPurchaseOwner({ module: 'buying', isOn: () => purchaseOwner });
      }
      if (saleOwner !== undefined) {
        units.registerSaleOwner({ module: 'sales', isOn: () => saleOwner });
      }
      for (const [scheme, reader] of Object.entries(saleNet)) {
        units.registerSaleNet(scheme as SaleScheme, reader);
      }
      const api: UnitsApi<UnitsHandles> = {
        ...units,
        receiveUnit: (c, i) => units.receiveUnit(c, byKey(i)),
        orderUnit: (c, i) => units.orderUnit(c, byKey(i)),
        intakeUnit: (ctx, i) => units.intakeUnit(ctx, byKey(i)),
        bringInUnits: (ctx, i) =>
          units.bringInUnits(ctx, { ...i, units: i.units.map((row) => byKey(row)) }),
      };
      return {
        api,
        close: async () => {},
        async change(work) {
          const before = units.snapshot();
          const tx = {};
          try {
            return await work(units.unitsJobChange(tx, {}, { why: 'suite', requestId: 'r' }), tx);
          } catch (error) {
            units.restore(before);
            throw error;
          }
        },
        ctx: (o) => units.ctx(o),
        fields: async (unitId) => units.fields(unitId),
        events: async () => units.events(),
        setAskedPrice: async (unitId, price) => units.setAskedPrice(unitId, price),
        decideHold: async (holdId) => units.decideHold(holdId),
        newId,
        party: (n) => ({ typeId: 'person', id: `party-${n}` }),
        legalEntities: ['entity-1', 'entity-2'],
        foreignEntity: FOREIGN_ENTITY,
        branches: ['branch-1', 'branch-2'],
        classes: {
          plain: 'plain',
          withoutMeasure: 'without-measure',
          requiring: { key: 'requiring', field: REQUIRED.id, fieldKey: REQUIRED.key },
        },
        today: TODAY,
        currency: 'EUR',
        otherCurrency: { withRate: 'USD', withoutRate: 'XTS' },
        convert: async (amount, day) => rated(amount, 'EUR', day),
        codeOf: (error) => (error instanceof UnitRefusal ? error.code : null),
      };
    },
  };
}
