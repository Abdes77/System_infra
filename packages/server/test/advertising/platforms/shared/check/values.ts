// Values, and the places in them that a path of the lists names: `.` goes into an object, `[]` into every
// element of a list, '' is the whole value.

/** An object or a list; a list has its indexes as names. */
export type Branch = Record<string, unknown>;

export const isObject = (x: unknown): x is Branch =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && !(x instanceof Uint8Array);
export const isBranch = (x: unknown): x is Branch => Array.isArray(x) || isObject(x);

/**
 * As JSON; bytes in the form the fixtures write them, `{ $bytes: <base64> }`. What is no number (NaN) is
 * its name: JSON would make null of it, and null has a meaning.
 */
export const asJson = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (_key, part: unknown) => {
      if (part instanceof Uint8Array) return { $bytes: Buffer.from(part).toString('base64') };
      return typeof part === 'number' && !Number.isFinite(part) ? String(part) : part;
    }),
  );

const stepsOf = (path: string): string[] =>
  path === '' ? [] : path.replaceAll('[]', '.[]').replace(/^\./, '').split('.');
export const depthOf = (path: string): number => stepsOf(path).length;

export interface Spot {
  /** The object or the list that holds the value under `key`. */
  owner: Branch;
  key: string;
}

/** Every place the path names below `holder.root`; none where a member is missing. */
export function spotsOf(holder: { root: unknown }, path: string): Spot[] {
  let spots: Spot[] = [{ owner: holder, key: 'root' }];
  for (const step of stepsOf(path)) {
    spots = spots.flatMap(({ owner, key }) => {
      const value = owner[key];
      if (step === '[]') {
        if (!Array.isArray(value)) return [];
        return value.map((_, at) => ({ owner: value as unknown as Branch, key: String(at) }));
      }
      return isObject(value) && Object.hasOwn(value, step) ? [{ owner: value, key: step }] : [];
    });
  }
  return spots;
}

export const valuesAt = (root: unknown, path: string): unknown[] =>
  spotsOf({ root }, path).map(({ owner, key }) => owner[key]);

/** Every text and number of a value, as text. A yes, a no and an empty text are evidence of nothing. */
export function textsOf(value: unknown): string[] {
  if (isBranch(value)) return Object.values(value).flatMap(textsOf);
  return (typeof value === 'string' && value !== '') || typeof value === 'number'
    ? [String(value)]
    : [];
}

/**
 * A text and the whole segments of it, where it is an id or a list of ids. What has a space is written
 * for people, and what has `://` is an address: neither is cut.
 */
export const wholesOf = (text: string): string[] =>
  /\s|:\/\//.test(text) ? [text] : [text, ...text.split(/[:/~,()]+/).filter(Boolean)];

export const show = (value: unknown): string =>
  value === undefined ? 'nothing' : (JSON.stringify(value) ?? String(value)).slice(0, 160);
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
