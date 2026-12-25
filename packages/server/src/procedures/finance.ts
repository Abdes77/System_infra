// `finance` (docs/design/part-15.md R1, R5, 4.4 and 4.5): the period locks of the legal entities,
// their tax codes, tax settings, tax registrations and tax provider accounts, and VAT number checks.
// The request path has already checked the feature (`finance.periods`, `finance.tax_provider` for the
// account, else `finance.tax`; without it NOT_FOUND) and, for the admin procedures, the grant
// `customize` (else FORBIDDEN). The handlers only map: the rules live in `../finance/`, and what
// those refuse becomes the contract's code (`NOT_FOUND`, `CONFLICT` with `reason`, `VALIDATION`
// with issues).
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import { FinanceConflict, FinanceNotFound } from '../finance/errors.ts';
import {
  areasOf,
  lockPeriod,
  PeriodConflict,
  type PeriodLock,
  PeriodNotFound,
  periodLocks,
  reopenPeriod,
} from '../finance/periods.ts';
import {
  createRegistration,
  listRegistrations,
  type RegistrationScheme,
  removeRegistration,
  type TaxRegistration,
  updateRegistration,
} from '../finance/registrations.ts';
import { setSettings, settingsOf, type TaxSettings, taxCodeList } from '../finance/tax.ts';
import {
  getProviderAccount,
  type ProviderAccountSetting,
  setProviderAccount,
} from '../finance/tax-provider-accounts.ts';
import { checkVatNumber, type VatCheck, vatHistory } from '../finance/vat.ts';
import { MoneyEntityNotFound } from '../money/entities.ts';
import { impl } from './base.ts';
import { callContext } from './money.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the answers of `../finance/` fit the contract's schemas. */
const lockJson = (lock: PeriodLock): schemas.PeriodLockJson => lock;
const settingsJson = (settings: TaxSettings): schemas.TaxSettingsJson => settings;
const registrationJson = (row: TaxRegistration): schemas.TaxRegistrationJson => row;
const accountJson = (account: ProviderAccountSetting): schemas.TaxProviderAccountJson => account;
const checkJson = (check: VatCheck): schemas.VatCheckJson => check;

/** Runs a handler and raises the contract error for what the finance functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof MoneyEntityNotFound ||
      error instanceof FinanceNotFound ||
      error instanceof PeriodNotFound
    ) {
      throw raise.NOT_FOUND?.();
    }
    if (error instanceof FinanceConflict || error instanceof PeriodConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const finance = {
  periods: {
    list: impl.finance.periods.list.handler(async ({ input, context }) => {
      const { db } = callContext(context);
      const all = await periodLocks(db);
      const entityId = input?.legalEntityId;
      const locks = entityId === undefined ? all : await periodLocks(db, entityId);
      return { locks: locks.map(lockJson), areas: areasOf(all) };
    }),

    lock: impl.finance.periods.lock.handler(({ input, context, errors }) =>
      mapped(errors, async () => lockJson(await lockPeriod(callContext(context), input))),
    ),

    reopen: impl.finance.periods.reopen.handler(({ input, context, errors }) =>
      mapped(errors, async () => lockJson(await reopenPeriod(callContext(context), input))),
    ),
  },
  tax: {
    codes: {
      list: impl.finance.tax.codes.list.handler(({ input, context, errors }) =>
        mapped(errors, () => taxCodeList(callContext(context).db, input.legalEntityId, input.day)),
      ),
    },
    settings: {
      get: impl.finance.tax.settings.get.handler(({ input, context, errors }) =>
        mapped(errors, async () =>
          settingsJson(await settingsOf(callContext(context).db, input.legalEntityId)),
        ),
      ),
      set: impl.finance.tax.settings.set.handler(({ input, context, errors }) =>
        mapped(errors, async () => settingsJson(await setSettings(callContext(context), input))),
      ),
    },
    registrations: {
      list: impl.finance.tax.registrations.list.handler(({ input, context, errors }) =>
        mapped(errors, async () => {
          const rows = await listRegistrations(callContext(context).db, input.legalEntityId);
          return { registrations: rows.map(registrationJson) };
        }),
      ),
      create: impl.finance.tax.registrations.create.handler(({ input, context, errors }) =>
        mapped(errors, async () => {
          // `createRegistration` refuses a scheme the pack does not have (`scheme_not_in_pack`).
          const scheme = input.scheme as RegistrationScheme;
          return registrationJson(
            await createRegistration(callContext(context), { ...input, scheme }),
          );
        }),
      ),
      update: impl.finance.tax.registrations.update.handler(({ input, context, errors }) =>
        mapped(errors, async () =>
          registrationJson(await updateRegistration(callContext(context), input)),
        ),
      ),
      remove: impl.finance.tax.registrations.remove.handler(({ input, context, errors }) =>
        mapped(errors, async () => {
          await removeRegistration(callContext(context), input);
          return { removed: true as const };
        }),
      ),
    },
  },
  taxProvider: {
    get: impl.finance.taxProvider.get.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        accountJson(await getProviderAccount(callContext(context), input)),
      ),
    ),
    set: impl.finance.taxProvider.set.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        accountJson(await setProviderAccount(callContext(context), input)),
      ),
    ),
  },
  vat: {
    check: impl.finance.vat.check.handler(({ input, context, errors }) =>
      mapped(errors, async () => {
        const { vatNumber, legalEntityId } = input;
        const requester = legalEntityId === undefined ? {} : { requester: { legalEntityId } };
        return checkJson(await checkVatNumber(callContext(context), { vatNumber, ...requester }));
      }),
    ),
    history: impl.finance.vat.history.handler(({ input, context, errors }) =>
      mapped(errors, async () => {
        const checks = await vatHistory(callContext(context).db, input.vatNumber);
        return { checks: checks.map(checkJson) };
      }),
    ),
  },
};
