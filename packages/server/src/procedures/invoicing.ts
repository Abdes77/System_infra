// `invoicing` (docs/design/part-15.md 4.6): the invoicing settings of a legal entity. The request
// path has already checked the feature `invoicing.core` (else NOT_FOUND) and, for a procedure with
// a grant, the grant (else FORBIDDEN) from its `meta`. The handlers only map: the rules live in
// `../invoicing/`, and what those refuse becomes the contract's code through `mapped`.
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import { InvoicingConflict, InvoicingNotFound } from '../invoicing/errors.ts';
import {
  type InvoicingSettings,
  invoicingSettingsOf,
  setInvoicingSettings,
} from '../invoicing/settings.ts';
import type { RequestContext } from '../middleware/context.ts';
import { tenantContext } from '../middleware/context.ts';
import { type MoneyCallContext, MoneyEntityNotFound } from '../money/entities.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the settings fit `invoicingSettingsSchema`. */
const settingsJson = (settings: InvoicingSettings): schemas.InvoicingSettingsJson => settings;

/** What the invoicing functions need, from the procedure context. */
function callContext(context: RequestContext): MoneyCallContext {
  const t = tenantContext(context);
  return {
    db: t.db,
    actor: t.actor,
    tenant: { id: t.tenant.id, name: t.tenant.name },
    limits: t.limits,
  };
}

/** Runs a handler and raises the contract error for what the invoicing functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof InvoicingNotFound || error instanceof MoneyEntityNotFound) {
      throw raise.NOT_FOUND?.();
    }
    if (error instanceof InvoicingConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const invoicing = {
  settings: {
    get: impl.invoicing.settings.get.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        settingsJson(await invoicingSettingsOf(callContext(context).db, input.legalEntityId)),
      ),
    ),

    set: impl.invoicing.settings.set.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        settingsJson(await setInvoicingSettings(callContext(context), input)),
      ),
    ),
  },
};
