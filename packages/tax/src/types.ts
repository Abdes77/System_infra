// Shared type names of the tax package (types only, no runtime value).

/** EU VAT category codes of UNCL5305. */
export type TaxCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M';

/** The values of the `tax_codes.rate_class` column. */
export type RateClass =
  | 'standard'
  | 'reduced'
  | 'reduced2'
  | 'super_reduced'
  | 'parking'
  | 'zero'
  | 'none';

/** language tag to text; `en` is always present */
export type LanguageMap = Record<string, string>;
