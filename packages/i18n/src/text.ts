/** A configured label: a map from language tag to text. */
export type LocalizedText = Record<string, string>;

/** The language, then `en`, then the first value; empty string when the map is empty. */
export function text(label: LocalizedText | undefined | null, lang: string): string {
  if (!label) return '';
  const own = label[lang];
  if (own !== undefined) return own;
  const en = label.en;
  if (en !== undefined) return en;
  const first = Object.values(label)[0];
  return first ?? '';
}

const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'yi', 'dv', 'ckb']);

/** Writing direction of a language tag. `ar-XB` is the mirrored test language (rtl). */
export function dirOf(lang: string): 'ltr' | 'rtl' {
  const base = lang.toLowerCase().split('-')[0] ?? '';
  return RTL.has(base) ? 'rtl' : 'ltr';
}
