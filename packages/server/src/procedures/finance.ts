// `finance` (docs/design/part-15.md R1 and 4.5): the tax codes, tax settings and tax registrations
// of a legal entity, VAT number checks, and the alerts of the sales tax thresholds (R6). The request
// path has already checked the feature (`finance.nexus` for `nexus.*`, `finance.tax` for the rest,
// else NOT_FOUND) and, for the admin procedures, the grant `customize` (else
// FORBIDDEN). The handlers only map: the rules live in `../finance/`, and what those refuse becomes
// the contract's code (`NOT_FOUND`, `CONFLICT` with `reason`, `VALIDATION` with issues).
import type { schemas } from '@erp/api-contract';
import { ValidationError } from '@erp/db';
import { FinanceConflict, FinanceNotFound } from '../finance/errors.ts';
import {
  acknowledgeNexusAlert,
  type NexusAlert,
  NexusAlertNotFound,
} from '../finance/nexus-alerts.ts';
import {
  createRegistration,
  listRegistrations,
  type RegistrationScheme,
  removeRegistration,
  type TaxRegistration,
  updateRegistration,
} from '../finance/registrations.ts';
import { setSettings, settingsOf, type TaxSettings, taxCodeList } from '../finance/tax.ts';
import { checkVatNumber, type VatCheck, vatHistory } from '../finance/vat.ts';
import { MoneyEntityNotFound } from '../money/entities.ts';
import { impl } from './base.ts';
import { callContext } from './money.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Typed, so `tsc` proves that the answers of `../finance/` fit the contract's schemas. */
const settingsJson = (settings: TaxSettings): schemas.TaxSettingsJson => settings;
const registrationJson = (row: TaxRegistration): schemas.TaxRegistrationJson => row;
const checkJson = (check: VatCheck): schemas.VatCheckJson => check;
const alertJson = (alert: NexusAlert): schemas.NexusAlertJson => alert;

/** Runs a handler and raises the contract error for what the finance functions refused. */
async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof MoneyEntityNotFound ||
      error instanceof FinanceNotFound ||
      error instanceof NexusAlertNotFound
    ) {
      throw raise.NOT_FOUND?.();
    }
    if (error instanceof FinanceConflict) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

export const finance = {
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
  nexus: {
    acknowledge: impl.finance.nexus.acknowledge.handler(({ input, context, errors }) =>
      mapped(errors, async () =>
        alertJson(await acknowledgeNexusAlert(callContext(context), input)),
      ),
    ),
  },
};
