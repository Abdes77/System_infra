// The plans and offers of this moment: the value of the loader `plans.current`. It is foreign, so it
// is read with a schema. One card that does not fit makes the whole value unread: a page never shows
// a part of the prices as if it were all of them.
import { isCurrency } from '@erp/money';
import { z } from 'zod';
import { cleanString, patternString, type Text, textSchema } from '../../doc.ts';
import { keyField, plainField } from '../../fields.ts';

export type PlansCurrent = {
  cards: {
    key: string;
    name: string;
    description: Text;
    /** The users the terms are for, and the link asks for. */
    seats: number;
    /** `amount` in minor units, per user. Null: it cannot be said now. */
    price: {
      amount: number;
      currency: string;
      interval: 'month' | 'year';
      tax: 'exclusive' | 'inclusive';
    } | null;
    offer: {
      /** Null: without an end. */
      days: number | null;
      cardRequired: boolean;
      title: Text | null;
      description: Text | null;
      /** Parts of the plan are left out. */
      leavesOut: boolean;
      /** The most there may be while it runs; null: nothing is said of it. */
      seats: number | null;
      records: number | null;
      /** Only some kinds of record can be added. */
      someKinds: boolean;
    } | null;
    after: { kind: string; title: Text | null } | null;
    seller: string | null;
    link: { plan: string; offer: string | null; seats: number };
  }[];
};
export type PlanCard = PlansCurrent['cards'][0];

/** More than staff will ever have; it only keeps a page from having no end. */
const CARDS = 60;
/** The code of an offer, which may begin with a hyphen. */
const CODE = /^[A-Za-z0-9_-]{1,64}$/;

const count = (min: 0 | 1) => z.number().int().min(min);
// Longer than staff can write them.
const title = () => textSchema(200);
const description = () => textSchema(4_000);

/** Members it does not know are left out: the server may one day send more. */
export const plansCurrentSchema: z.ZodType<PlansCurrent> = z.object({
  cards: z
    .array(
      z.object({
        key: keyField(),
        name: plainField(200),
        description: description(),
        seats: count(1),
        price: z
          .object({
            amount: count(1),
            currency: cleanString(3, (code) =>
              isCurrency(code.toUpperCase()) ? null : 'bad_value',
            ),
            interval: z.enum(['month', 'year']),
            tax: z.enum(['exclusive', 'inclusive']),
          })
          .nullable(),
        offer: z
          .object({
            days: count(1).nullable(),
            cardRequired: z.boolean(),
            title: title().nullable(),
            description: description().nullable(),
            leavesOut: z.boolean(),
            seats: count(0).nullable(),
            records: count(0).nullable(),
            someKinds: z.boolean(),
          })
          .nullable(),
        after: z.object({ kind: plainField(64), title: title().nullable() }).nullable(),
        seller: plainField(200).nullable(),
        link: z.object({
          plan: keyField(),
          offer: patternString(CODE).nullable(),
          seats: count(1),
        }),
      }),
    )
    .max(CARDS),
});

/** The cards in the `data` of a section; none when there is no value or it does not fit. */
export function currentPlans(data: Readonly<Record<string, unknown>>): readonly PlanCard[] {
  const read = plansCurrentSchema.safeParse(data['plans.current']);
  return read.success ? read.data.cards : [];
}
