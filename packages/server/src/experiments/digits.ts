// The decimals of a currency's minor unit, for a package that may not import `@erp/money`.
import { currencyDigits } from '@erp/money';

/** The digits after the point of amounts of `currency` in minor units: 2 for EUR, 0 for JPY. */
export const minorDigits = (currency: string): number => currencyDigits(currency);
