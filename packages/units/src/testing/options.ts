// What a test sets up for the stand-in, and what the stand-in gives beyond `UnitsApi`.
import type { UnitsApi, UnitsHandles } from '../api.ts';
import type { Money, UnitClass } from '../types.ts';

export type PretendedOptions<H extends UnitsHandles = UnitsHandles> = {
  /** Answered by `unitType`; `null`: this workspace has no units. */
  type?: H['type'] | null;
  classes?: UnitClass[];
  currencyOf?: (legalEntityId: string) => string;
  /** The amount in the currency `to` at the rate of `day`; `null` without a rate. */
  convert?: (amount: Money, to: string, day: string) => Money | null;
  now?: () => Date;
  /** The day of a time in the zone of a legal entity; "today" is this day of `now()`. */
  dayOf?: (at: Date, legalEntityId: string) => string;
  newId?: () => string;
};

export type UnitEvent = { name: string; payload: Record<string, unknown> };

export type PretendedUnits<H extends UnitsHandles = UnitsHandles> = UnitsApi<H> & {
  /** A caller from whom these fields are hidden; anything else passed as `ctx` sees all. */
  ctx: (o?: { hidden?: readonly string[] }) => H['ctx'];
  /** The unit's fields by the keys of design 3.2; every key is there, an empty field is `null`. */
  fields: (unitId: string) => Record<string, unknown> | null;
  setAskedPrice: (unitId: string, price: Money | null) => void;
  /** Deciding a hold is a procedure of the server, no function of the api. */
  decideHold: (holdId: string) => void;
  events: () => UnitEvent[];
  onEvent: (listener: (e: UnitEvent) => void) => () => void;
  snapshot: () => unknown;
  restore: (snapshot: unknown) => void;
};
