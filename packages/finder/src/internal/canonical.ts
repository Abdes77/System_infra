// One text per JSON value, so equal values give equal hashes.

function write(value: unknown, open: Set<object>): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== 'object') {
    throw new TypeError(`canonicalJson: JSON does not hold ${String(value)} (${typeof value})`);
  }
  const list = Array.isArray(value);
  // A plain object of any realm: its prototype is null or has none itself. A Date or Map is not.
  const proto = Object.getPrototypeOf(value);
  if (!list && proto !== null && Object.getPrototypeOf(proto) !== null) {
    throw new TypeError('canonicalJson: only plain objects and arrays');
  }
  if (open.has(value)) throw new TypeError('canonicalJson: the value contains itself');
  open.add(value);
  const record = value as Record<string, unknown>;
  const text = list
    ? // `Array.from` also visits holes, which are refused as `undefined`.
      `[${Array.from(value, (item) => write(item, open)).join(',')}]`
    : `{${Object.keys(record)
        .sort()
        .filter((key) => record[key] !== undefined)
        .map((key) => `${JSON.stringify(key)}:${write(record[key], open)}`)
        .join(',')}}`;
  open.delete(value);
  return text;
}

/** Keys sorted by code unit, `undefined` members left out, no spaces. */
export function canonicalJson(value: unknown): string {
  return write(value, new Set());
}
