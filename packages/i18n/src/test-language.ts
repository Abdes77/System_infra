const MAP: Record<string, string> = {
  a: 'á',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'í',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ö',
  p: 'þ',
  q: 'ɋ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'ü',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Å',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Í',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ö',
  P: 'Þ',
  Q: 'Ɋ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
};

// Placeholders that must stay intact: {{name}}, {name}, $t(key), <tag>, </tag>.
const KEEP = /(\{\{[^}]*\}\}|\{[^}]*\}|\$t\([^)]*\)|<\/?[a-zA-Z0-9]+[^>]*>)/;

/** Wrap a text as ⟦…⟧ with accented look-alike letters, keeping placeholders intact. */
export function pseudo(value: string): string {
  const body = value
    .split(KEEP)
    .map((part, i) => (i % 2 === 1 ? part : [...part].map((ch) => MAP[ch] ?? ch).join('')))
    .join('');
  return `⟦${body}⟧`;
}

export type Catalog = { [key: string]: string | Catalog };

/** Apply `pseudo` to every string value of a catalog, keeping its shape. */
export function pseudoCatalog(catalog: Catalog): Catalog {
  const out: Catalog = {};
  for (const [k, v] of Object.entries(catalog)) {
    out[k] = typeof v === 'string' ? pseudo(v) : pseudoCatalog(v);
  }
  return out;
}

/** The exact file content of `ar-XB.json` for an English catalog. */
export function renderTestLanguage(en: Catalog): string {
  return `${JSON.stringify(pseudoCatalog(en), null, 2)}\n`;
}
