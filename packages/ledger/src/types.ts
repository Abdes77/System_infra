/** Language tag to text; `en` is always present. */
export type LanguageMap = Record<string, string>;

/** The five kinds of account. */
export type AccountKind = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

/** The side of an entry line. */
export type Side = 'debit' | 'credit';
