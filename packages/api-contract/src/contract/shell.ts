// `shell`: what the shell asks beside `me.shell`: a module the workspace does not have.
import { z } from 'zod';
import { procedure } from '../meta.ts';

/** Per seat and interval, in minor units; the currency in lower case, as Stripe writes it. */
const priceSchema = z.strictObject({
  unitAmount: z.number().int(),
  currency: z.string(),
  interval: z.enum(['month', 'year']),
});

/** A module `me.shell` shows locked. It names no record, no count and nothing of the data. */
export const shellModuleSchema = z.strictObject({
  key: z.string(),
  /** Keys of the catalog with their namespace: the module's name, and what it does. */
  labelKey: z.string(),
  aboutKey: z.string(),
  /** A name of `NAV_ICON_NAMES` (`@erp/config`). */
  icon: z.string().optional(),
  /** `plan`: the plan lacks the module; `trial`: the plan has it, the free trial leaves it out. */
  reason: z.enum(['plan', 'trial']),
  /**
   * For `plan` the public plans with the module, in their order, at most three; for `trial` the
   * plan in force. `price` is null when the plan has none, or when it could not be read.
   */
  plans: z
    .array(z.strictObject({ key: z.string(), name: z.string(), price: priceSchema.nullable() }))
    .max(3),
  /**
   * What the workspace pays for the plan in force, the price it holds, when that plan is public and has one:
   * given to who may buy (`canBuy`), null for everybody else and while it cannot be read.
   */
  current: priceSchema.nullable(),
  /** The caller is the billing user, signed in by themselves. */
  canBuy: z.boolean(),
  /** Whom to ask, the billing user; null when `canBuy`, or when nobody is known. */
  payer: z.strictObject({ name: z.string(), email: z.string() }).nullable(),
});

export const shell = {
  module: procedure({ feature: 'core', scope: 'tenant', effect: 'read' })
    .input(z.strictObject({ key: z.string().min(1).max(100) }))
    .output(shellModuleSchema),
};
