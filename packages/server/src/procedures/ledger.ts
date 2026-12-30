// `ledger` (docs/design/part-18.md 4.2): the chart of accounts and the ledger settings of a legal
// entity, and the check, the posting and the reversal of a journal entry. The request path has
// already checked the feature `ledger.core` (else NOT_FOUND) and, for `chart.install` and
// `settings.set`, the grant `customize` (else FORBIDDEN): the functions of `../ledger/` do not ask
// for that grant. The action `post` they ask themselves, on the entry. The handlers only map: what
// the functions refuse becomes the contract's code, with codes and never a figure or a name.
import { ForbiddenError } from '@erp/db';
import { ConflictError } from '@erp/records';
import { installChart } from '../ledger/accounts.ts';
import {
  type LedgerCallContext,
  LedgerNotInstalled,
  requireLedgerTypes,
} from '../ledger/context.ts';
import { checkEntryFor, LedgerFieldsHidden, postManualEntry } from '../ledger/post.ts';
import { reverseEntry } from '../ledger/reverse.ts';
import { LedgerSettingsConflict, ledgerSettings, setLedgerSettings } from '../ledger/settings.ts';
import { type RequestContext, tenantContext } from '../middleware/context.ts';
import { MoneyEntityNotFound } from '../money/entities.ts';
import { mapped as storeMapped } from '../store-errors.ts';
import { impl } from './base.ts';
import { callContext } from './money.ts';
import { requestLang } from './print.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The contract's error for what only the ledger refuses; anything else as it is. */
function refusalOf(raise: Raise, error: unknown): unknown {
  if (error instanceof LedgerNotInstalled) {
    return raise.NOT_FOUND?.({ data: { reason: error.reason } });
  }
  // Another tenant's id and one of nothing: the same answer, without a reason.
  if (error instanceof MoneyEntityNotFound) return raise.NOT_FOUND?.();
  if (error instanceof LedgerFieldsHidden) {
    return raise.FORBIDDEN?.({ data: { reason: error.reason } });
  }
  if (error instanceof LedgerSettingsConflict) {
    return raise.CONFLICT?.({ data: { reason: error.reason } });
  }
  if (error instanceof ConflictError) {
    return raise.CONFLICT?.({ data: { reason: 'version', current: error.current } });
  }
  return error;
}

/**
 * Runs `call` with the caller's ledger context and raises the contract error for what was refused.
 * The ledger types come first: without them every procedure answers `ledger_not_installed`, before
 * anything asks for a country pack.
 */
function answered<T>(
  context: RequestContext,
  errors: Record<string, unknown>,
  call: (ctx: LedgerCallContext) => Promise<T>,
): Promise<T> {
  return storeMapped(errors, async () => {
    const { schema, policy, store } = tenantContext(context);
    try {
      requireLedgerTypes(schema);
      return await call({ ...callContext(context), schema, policy, store });
    } catch (error) {
      throw refusalOf(errors as Raise, error);
    }
  });
}

/**
 * The settings name accounts by id, so nobody reads them who may read no account. The change answers
 * them too: an empty one would read them.
 */
async function requireAccounts({ schema, store }: LedgerCallContext): Promise<void> {
  const { type } = requireLedgerTypes(schema).account;
  if (!(await store.allows(type.id, 'read'))) throw new ForbiddenError();
}

export const ledger = {
  chart: {
    install: impl.ledger.chart.install.handler(({ input, context, errors }) =>
      answered(context, errors, (ctx) => installChart(ctx, input)),
    ),
  },
  entries: {
    check: impl.ledger.entries.check.handler(({ input, context, errors }) =>
      answered(context, errors, (ctx) => checkEntryFor(ctx, input.id)),
    ),
    post: impl.ledger.entries.post.handler(({ input, context, errors }) =>
      answered(context, errors, (ctx) => postManualEntry(ctx, input)),
    ),
    // The text of a reversal without a description is in the caller's language.
    reverse: impl.ledger.entries.reverse.handler(({ input, context, errors }) =>
      answered(context, errors, (ctx) =>
        reverseEntry(ctx, { ...input, lang: requestLang(context.headers) }),
      ),
    ),
  },
  settings: {
    get: impl.ledger.settings.get.handler(({ input, context, errors }) =>
      answered(context, errors, async (ctx) => {
        await requireAccounts(ctx);
        return ledgerSettings(ctx, input.legalEntityId);
      }),
    ),
    set: impl.ledger.settings.set.handler(({ input, context, errors }) =>
      answered(context, errors, async (ctx) => {
        await requireAccounts(ctx);
        return setLedgerSettings(ctx, input);
      }),
    ),
  },
};
