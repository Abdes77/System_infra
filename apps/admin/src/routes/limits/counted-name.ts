// The name of what an `over.<key>` metric counted, for `/limits` and the usage tab.
import type { useTranslation } from '@erp/i18n';
import { limitName } from '../plans/limit-names';

/**
 * Counted by the platform and in no plan: an import with more rows than one request writes
 * (`records.importCsv`). It is no key of `KNOWN_LIMIT_KEYS`, which the plan pages offer to set.
 */
export const IMPORT_INLINE = 'import.inline';

/** A readable name of a counted limit, else the key itself. `t` is of the namespace `admin`. */
export const countedName = (t: ReturnType<typeof useTranslation>['t'], key: string): string =>
  key === IMPORT_INLINE ? String(t('limitsPage.importInline')) : limitName(t, key);
