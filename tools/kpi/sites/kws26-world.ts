// KWS26 (./kws26.mjs): the plans and offers behind one site, and what staff change about them between
// two visits, each step drawn from the numbers it is given. Prices are made as staff make them
// (`linedPlan` of the billing tests), offers as rows, as the tests of the websites do.

import { newId } from '../../../packages/db/src/id.ts';
import type { PlanPrice } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import {
  type LinedPlan,
  type LineInput,
  linedPlan,
} from '../../../packages/server/test/billing/price-lines.ts';
import type { BillingRig } from '../../../packages/server/test/billing/support.ts';

type Random = () => number;
type Line = Required<Pick<LineInput, 'amountMinor' | 'currency' | 'interval' | 'tax'>>;
interface Offer {
  id: string;
  family: string;
  /** Whether a visitor gets it now. */
  open: boolean;
  /** It has a number of places; the first version says so for all (the triggers of migration 4201). */
  limited: boolean;
  /** What staff wrote: null days are no end, and `own` its own price, null for the plan's. */
  days: number | null;
  card: boolean;
  own: Line | null;
}
/** A plan that the page names, and the code of an offer beside it. */
export interface Slot {
  plan: LinedPlan;
  code: string;
  isPublic: boolean;
  /** Sold by its lookup key, until it gets a line: the site cannot say that price, signup can. */
  byKey: boolean;
  /** The newest offer with the code, and the one for the whole plan, which needs none. */
  coded: Offer | null;
  whole: Offer | null;
  /** The lines in use, the one put in use first before the others. */
  lines: { line: PlanPrice; of: Line }[];
  /** The plan's sale currency, as the platform holds it. */
  sale: string | null;
}

const CURRENCIES = ['EUR', 'USD', 'SEK', 'JPY', 'KWD', 'HUF'] as const;

const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const upTo = (random: Random, most: number): number => 1 + Math.floor(random() * most);
const oneOf = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)] as T;

/** One digit to seven, so that every way of writing an amount is met. */
function amountOf(random: Random, currency: string): number {
  const amount = upTo(random, 10 ** upTo(random, 7));
  // Stripe takes thousandths only in steps of ten.
  return currency === 'KWD' ? amount * 10 : amount;
}

/** Puts a line in use, in the place of the one of its currency and interval. */
async function sell(slot: Slot, of: Line): Promise<void> {
  const line = await slot.plan.sell(of);
  slot.byKey = false;
  slot.lines = [
    ...slot.lines.filter((l) => l.of.currency !== of.currency || l.of.interval !== of.interval),
    { line, of },
  ];
}
async function stop(slot: Slot, which: (of: Line) => boolean): Promise<void> {
  for (const { line } of slot.lines.filter(({ of }) => which(of))) await slot.plan.stop(line);
  slot.lines = slot.lines.filter(({ of }) => !which(of));
}
/** A line in use with another amount, or the first one of a plan that has none. */
function anew(slot: Slot, random: Random): Line {
  const of = slot.lines.length > 0 ? oneOf(random, slot.lines).of : null;
  const currency = of?.currency ?? oneOf(random, CURRENCIES);
  return {
    currency,
    interval: of?.interval ?? oneOf(random, ['month', 'month', 'year'] as const),
    tax: of?.tax ?? oneOf(random, ['exclusive', 'inclusive'] as const),
    amountMinor: amountOf(random, currency),
  };
}

/** Inserts an offer, or the next version of `before`, which is no longer offered. */
async function put(
  slot: Slot,
  random: Random,
  scope: 'campaign' | 'plan',
  before: Offer | null,
): Promise<Offer> {
  const id = newId();
  const endless = random() < 0.2;
  const card = !endless && random() < 0.5;
  const limited = random() < 0.6;
  const currency = oneOf(random, CURRENCIES);
  const own =
    random() < 0.4
      ? { ...anew(slot, random), currency, amountMinor: amountOf(random, currency) }
      : null;
  const line = own && (await slot.plan.ready(own));
  const days = endless ? null : upTo(random, 90);
  if (before) {
    await sql('update platform.trial_offers set offered = false where id = $1::uuid', [before.id]);
  }
  const family = before?.family ?? id;
  const uses = limited ? Math.floor(random() * 3) : 0;
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, price_id, limits, max_uses, uses, family,
        created_by)
     values ($1::uuid, $2, $3, $4, $5::int, $6, $7::uuid, $8::text::jsonb, $9::int, $10::int,
             $11::uuid, $1::uuid)`,
    [
      id,
      scope,
      scope === 'campaign' ? slot.code : null,
      slot.plan.key,
      days,
      card,
      line?.id ?? null,
      JSON.stringify(random() < 0.3 ? { seats: upTo(random, 6) } : {}),
      limited ? uses + upTo(random, 3) : null,
      uses,
      family,
    ],
  );
  const places = before?.limited ?? limited;
  return { id, family, open: true, limited: places, days, card, own };
}

/** Takes the offer with the code away, in one of the ways there are. */
const close = (text: string) => async (slot: Slot) => {
  const offer = slot.coded;
  if (!offer?.open) return false;
  await sql(`update platform.trial_offers set ${text} where id = $1::uuid`, [offer.id]);
  offer.open = false;
  return true;
};

/** What staff do to a plan; false: it is not possible now, and nothing was done. */
type Change = (slot: Slot, random: Random) => Promise<boolean>;
const CHANGES: Record<string, { weight: number; change: Change }> = {
  'new price': {
    weight: 4,
    change: async (slot, random) => {
      await sell(slot, anew(slot, random));
      return true;
    },
  },
  'other tax': {
    weight: 1,
    change: async (slot, random) => {
      const of = anew(slot, random);
      await sell(slot, { ...of, tax: of.tax === 'inclusive' ? 'exclusive' : 'inclusive' });
      return true;
    },
  },
  'second currency': {
    weight: 2,
    change: async (slot, random) => {
      const before = anew(slot, random);
      const currency = oneOf(
        random,
        CURRENCIES.filter((one) => one !== before.currency),
      );
      await sell(slot, { ...before, currency, amountMinor: amountOf(random, currency) });
      // The first one stays what is shown, unless it is no longer sold.
      if (random() < 0.6) await stop(slot, (of) => of.currency !== currency);
      return true;
    },
  },
  yearly: {
    weight: 2,
    change: async (slot, random) => {
      const of = anew(slot, random);
      const interval = of.interval === 'year' ? 'month' : 'year';
      await sell(slot, { ...of, interval });
      if (random() < 0.7) await stop(slot, (l) => l.interval !== interval);
      return true;
    },
  },
  'sold no more': {
    weight: 1,
    change: async (slot) => {
      if (slot.lines.length === 0) return false;
      await stop(slot, () => true);
      return true;
    },
  },
  'price of the other mode': {
    weight: 1,
    change: async (slot, random) => {
      const of = anew(slot, random);
      await slot.plan.sell({ ...of, livemode: true });
      return true;
    },
  },
  'offer made': {
    weight: 6,
    change: async (slot, random) => {
      if (slot.coded?.open) return false;
      // One that is used up still has the code.
      if (slot.coded) {
        await sql('update platform.trial_offers set offered = false where id = $1::uuid', [
          slot.coded.id,
        ]);
      }
      slot.coded = await put(slot, random, 'campaign', null);
      return true;
    },
  },
  'offer changed': {
    weight: 3,
    change: async (slot, random) => {
      if (!slot.coded?.open) return false;
      slot.coded = await put(slot, random, 'campaign', slot.coded);
      return true;
    },
  },
  'offer ended': { weight: 1, change: close(`status = 'ended'`) },
  'offer out of time': { weight: 1, change: close(`valid_until = now() - interval '1 second'`) },
  'offer paused': { weight: 1, change: close('offered = false') },
  'offer used up': {
    weight: 2,
    change: async ({ coded }) => {
      if (!coded?.open || !coded.limited) return false;
      await sql(
        `update platform.trial_offers set uses = max_uses
          where family = $1::uuid and max_uses is not null`,
        [coded.family],
      );
      coded.open = false;
      return true;
    },
  },
  'offer for the whole plan': {
    weight: 1,
    change: async (slot, random) => {
      if (slot.whole) {
        await sql('update platform.trial_offers set offered = false where id = $1::uuid', [
          slot.whole.id,
        ]);
        slot.whole = null;
      } else {
        slot.whole = await put(slot, random, 'plan', null);
      }
      return true;
    },
  },
};
/** Every kind of change there is. */
export const KINDS = Object.keys(CHANGES);
const NAMES = Object.entries(CHANGES).flatMap(([name, { weight }]) =>
  Array<string>(weight).fill(name),
);

/** Reads the sale currency again, which the platform sets when a line is put in use or taken out. */
async function readSale(slot: Slot): Promise<void> {
  const [row] = await sql('select sale_currency from platform.plans where key = $1', [
    slot.plan.key,
  ]);
  slot.sale = (row?.sale_currency as string | null) ?? null;
}

/**
 * What staff sell with this plan now, and with this offer of it (the id signup names): from what was
 * written here, never from `plan-terms`, which the site and signup share. `by key`: at the price with the
 * lookup key, which no line says. Of the lines: the sale currency, or that of the one in use the longest;
 * by the month before by the year.
 */
export function soldBy({ coded, whole, byKey, lines, sale }: Slot, offerId: string | undefined) {
  const offer = [coded, whole].find((one) => one?.open && one.id === offerId) ?? null;
  const currency = lines.some(({ of }) => of.currency === sale) ? sale : lines[0]?.of.currency;
  const among = lines.flatMap(({ of }) => (of.currency === currency ? [of] : []));
  const line = offer?.own ?? among.find(({ interval }) => interval === 'month') ?? among[0];
  return {
    price: line
      ? {
          amount: line.amountMinor,
          currency: line.currency.toLowerCase(),
          interval: line.interval,
          tax: line.tax,
        }
      : byKey
        ? ('by key' as const)
        : null,
    offer: offer && { days: offer.days, cardRequired: offer.card },
    ownPrice: Boolean(offer?.own),
  };
}

/** Changes one thing about one of these plans and answers what it was. */
export async function changeOne(slots: readonly Slot[], random: Random): Promise<string> {
  for (;;) {
    const slot = oneOf(random, slots);
    const name = oneOf(random, NAMES);
    if (await CHANGES[name]?.change(slot, random)) {
      await readSale(slot);
      return name;
    }
  }
}

/**
 * The plans of one site: one that is sold by a line, one by its lookup key until it gets a line, or as
 * the first, and one that is not public, which only its offer opens.
 */
export async function makeSlots(rig: BillingRig, random: Random): Promise<Slot[]> {
  const kinds = [
    { isPublic: true, byKey: false },
    { isPublic: true, byKey: random() < 0.5 },
    { isPublic: false, byKey: false },
  ];
  return Promise.all(
    kinds.map(async ({ isPublic, byKey }, at) => {
      const seatMin = oneOf(random, [1, 1, 1, 2, 3]);
      const plan = await linedPlan(rig, 'kws26', {
        public: isPublic,
        seatMin,
        ...(byKey ? { unitAmount: 1_900 } : {}),
      });
      const code = `kws26-${newId().slice(-12)}-${at}`;
      return { plan, code, isPublic, byKey, coded: null, whole: null, lines: [], sale: null };
    }),
  );
}
/** The first price of each, and the offer that opens the last. */
export async function openSlots(slots: readonly Slot[], random: Random): Promise<void> {
  for (const slot of slots) {
    if (!slot.byKey) await sell(slot, anew(slot, random));
    if (!slot.isPublic || random() < 0.5) slot.coded = await put(slot, random, 'campaign', null);
    await readSale(slot);
  }
}

/** Takes the plans of a site that is gone off the list of public ones. */
export async function retire(slots: readonly Slot[]): Promise<void> {
  await sql(
    `update platform.plans set status = 'retired', public = false where key = any($1::text[])`,
    [slots.map(({ plan }) => plan.key)],
  );
}
