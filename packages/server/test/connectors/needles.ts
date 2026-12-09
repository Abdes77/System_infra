// The forms of a planted secret that count as a leak (KW2 and K1 case 2 of
// docs/design/part-08.md): the value as planted, its hex, URL-encoded and base64 forms, and the
// base64 of any longer text that holds it (`user:password`, a JSON map of secrets, a whole
// header), which starts the value at any of three positions of the base64 alphabet's groups.

export interface Needle {
  label: string;
  value: string;
}

/**
 * What the base64 of a text that holds `value` always shows, for each of the three positions the
 * value can start at in a group of three bytes: the characters that depend on the value alone,
 * not on what stands before or after it. Position 0 without the end is the start of the value's
 * own base64.
 */
export function base64Inside(value: string): string[] {
  const bytes = Buffer.from(value, 'utf8');
  const out: string[] = [];
  for (let offset = 0; offset < 3; offset += 1) {
    const text = Buffer.concat([Buffer.alloc(offset), bytes]).toString('base64');
    // Characters that mix in the bytes before the value: none, two or three.
    const skip = offset === 0 ? 0 : offset + 1;
    // Characters that mix in the bytes after it: the last one of an unfinished group.
    const rest = (offset + bytes.length) % 3;
    const end = Math.floor((offset + bytes.length) / 3) * 4 + (rest === 0 ? 0 : rest);
    out.push(text.slice(skip, end));
  }
  return out;
}

/**
 * For a search too large to run with every needle (a whole database): the few forms of a part
 * that every planted value shares. A text that holds any form of such a value holds one of these
 * (lower case), so rows without any of them need no further look.
 */
export function rootsOf(part: string): string[] {
  const roots = [part, Buffer.from(part, 'utf8').toString('hex'), ...base64Inside(part)];
  return [...new Set(roots.flatMap((r) => [r.toLowerCase(), urlAlphabet(r).toLowerCase()]))];
}

function urlAlphabet(base64: string): string {
  return base64.replaceAll('+', '-').replaceAll('/', '_');
}

/** Every searched form of one planted value. */
export function formsOf(name: string, value: string): Needle[] {
  const out: Needle[] = [
    { label: `${name} (plain)`, value },
    { label: `${name} (base64)`, value: Buffer.from(value).toString('base64') },
    { label: `${name} (base64url)`, value: Buffer.from(value).toString('base64url') },
    { label: `${name} (url-encoded)`, value: encodeURIComponent(value) },
    { label: `${name} (hex)`, value: Buffer.from(value).toString('hex') },
  ];
  base64Inside(value).forEach((inner, position) => {
    out.push({ label: `${name} (inside base64, position ${position})`, value: inner });
    out.push({
      label: `${name} (inside base64url, position ${position})`,
      value: urlAlphabet(inner),
    });
  });
  return out;
}

/** The labels of the needles found in a text (case-insensitive: hex escapes vary in case). */
export function foundIn(text: string, needles: readonly Needle[]): string[] {
  const lower = text.toLowerCase();
  return needles.filter((n) => lower.includes(n.value.toLowerCase())).map((n) => n.label);
}
