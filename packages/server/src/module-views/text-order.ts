// How a list in memory orders texts: as the database does with `und-x-icu`, whatever the language of
// the process. It imports nothing, so that a test can load it in a process of another language.

/**
 * English has no rules of its own, so its order is the root one of `und-x-icu`. `'und'` is no
 * language to Node, which then takes the one of the process: with a Swedish environment `ö` would
 * stand after `z`.
 */
export const TEXT_COLLATOR = new Intl.Collator('en');

/** Texts that differ only in what the collator does not weigh stand by their code points. */
export const compareText = (a: string, b: string): number =>
  // UTF-8 bytes have the order of code points; the units of `<` have not, beyond U+FFFF.
  TEXT_COLLATOR.compare(a, b) || Buffer.compare(Buffer.from(a), Buffer.from(b));
