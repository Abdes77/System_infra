// The cases of the capacity limit (Q41.2209, Q41.2210, Q41.2212), written as data before the code they judge:
// `cases/limit.json`, how many accounts a platform may hold by what staff stored, and `cases/places.json`, who
// gets a place, played call by call. This file is their form and their reader; it holds no rule and imports
// none.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { head, instant, platformWord, readTable } from '../platforms/shared/facts-cases.ts';

const list = <T extends z.ZodType>(item: T) => z.array(item).readonly();
const whole = z.number().int().min(0);

// ---------- limit.json ----------

const limitSchema = z.strictObject({
  ...head,
  platform: platformWord,
  /** The whole value stored under the key `capacity`; it may be anything. Left out: nothing is stored. */
  stored: z.unknown().optional(),
  /** The most accounts. */
  limit: whole,
  /** What is in force. A number that is null narrows nothing. */
  setting: z.strictObject({
    on: z.boolean(),
    accounts: whole,
    forms: whole.nullable(),
    dailyRequests: whole.nullable(),
    perAccountDaily: whole.nullable(),
    passes: list(z.string()),
  }),
  /** What was stored and does not count: `<platform>.<member>`, or `<platform>` when the row or the whole
   *  value is none. In no order. */
  broken: list(z.string()),
});
export type LimitCase = z.infer<typeof limitSchema>;

export const parseLimitCases = (text: string): readonly LimitCase[] =>
  readTable('limit.json', text, limitSchema, () => []);

// ---------- places.json ----------

/** Our own names; the player of the cases gives each an id of its own. */
const tenant = z.string().regex(/^tenant_[a-z]+$/);
/** `ext_…`: the platform's id of an account, asked for by a connection. `our_…`: our id of an account, asked
 *  for by a managed request. */
const subject = z.string().regex(/^(?:ext|our)_[a-z0-9_]+$/);
const route = {
  tenant,
  external: z.string().regex(/^ext_[a-z0-9_]+$/),
  ours: z.string().regex(/^our_[a-z0-9_]+$/),
};
/** `platform` of a call or a route is left out where it is the case's own. */
const elsewhere = { platform: platformWord.optional() };

const callSchema = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('take'),
    at: instant,
    ...elsewhere,
    tenant,
    subject,
    /** The limit in force at this call. */
    limit: whole,
    /** The place is held so long: 10 for a connection, 2,160 (36 hours) for a managed request. */
    minutes: z.number().int().min(1),
    /** Why the call may pass a full platform: the tenant's id is in `passes`, or `on` is false. Left out: it
     *  may not. */
    passes: z.enum(['tenant', 'off']).optional(),
    answer: z.enum(['taken', 'wait']),
    /** How many wait at the platform after this call: rows in the state `waiting`, seen in the last 36 hours,
     *  the caller's own with them. */
    waiting: whole,
  }),
  /** Gives back this tenant's place or turn. It answers nothing. */
  z.strictObject({ do: z.literal('free'), at: instant, ...elsewhere, tenant, subject }),
  /** The account got its route: it runs from now on. */
  z.strictObject({ do: z.literal('lives'), at: instant, ...elsewhere, ...route }),
  /** Its route is given back (`released_at`), or closed and kept (`kept_closed`). */
  z.strictObject({
    do: z.literal('ends'),
    at: instant,
    ...elsewhere,
    ...route,
    how: z.enum(['released', 'kept_closed']),
  }),
]);
export type PlaceCall = z.infer<typeof callSchema>;

const placesSchema = z.strictObject({
  ...head,
  platform: platformWord,
  /** Live routes before the first call. `form`: of a lead form, not of an account. */
  live: list(z.strictObject({ ...elsewhere, ...route, kind: z.enum(['account', 'form']) })),
  calls: list(callSchema),
  /** Every row that stands after the last call, in no order; left out: not judged. A place that ended by
   *  itself is still a row. */
  rows: list(
    z.discriminatedUnion('state', [
      z.strictObject({ state: z.literal('waiting'), tenant, subject, askedAt: instant }),
      z.strictObject({ state: z.literal('taken'), tenant, subject, until: instant }),
    ]),
  ).optional(),
});
export type PlacesCase = z.infer<typeof placesSchema>;

const nameOf = (it: { platform?: string; tenant: string; external: string; ours: string }) =>
  [it.platform, it.tenant, it.external, it.ours].join(' ');

function placesProblems({ live, calls }: PlacesCase): string[] {
  const out: string[] = [];
  const runs = new Set(live.map(nameOf));
  for (const [i, it] of calls.entries()) {
    if (Date.parse(it.at) < Date.parse(calls[i - 1]?.at ?? it.at))
      out.push(`calls.${i}.at: earlier than the call before`);
    if (it.do === 'lives') runs.add(nameOf(it));
    if (it.do === 'ends' && !runs.delete(nameOf(it))) out.push(`calls.${i}: no such route runs`);
  }
  if (!calls.some((it) => it.do === 'take')) out.push('calls: nobody asks for a place');
  return out;
}

export const parsePlacesCases = (text: string): readonly PlacesCase[] =>
  readTable('places.json', text, placesSchema, placesProblems);

const textOf = (name: string) => readFileSync(new URL(`./cases/${name}`, import.meta.url), 'utf8');
export const limitCases = (): readonly LimitCase[] => parseLimitCases(textOf('limit.json'));
export const placesCases = (): readonly PlacesCase[] => parsePlacesCases(textOf('places.json'));
