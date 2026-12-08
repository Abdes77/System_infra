// `canonicalJson` (docs/design/part-08.md 4.2a, 2.32): one text per JSON value whatever its key
// order, for the definition hash. Rules (docs/DECISIONS.md, T08BS06): object keys sorted by the
// default string order at every depth, arrays keep their order, no whitespace, scalars as
// `JSON.stringify` writes them (`-0` is `0`); `undefined`, a function or a symbol is left out of
// an object and is `null` in an array; a `TypeError` for anything a hash must not silently turn
// into something else: `undefined`, a function or a symbol at the top level, a `bigint`, a
// non-finite number, an object with a `toJSON` method (a `Date` too), a cycle.

const isSkipped = (v: unknown) =>
  v === undefined || typeof v === 'function' || typeof v === 'symbol';

function write(value: unknown, path: object[]): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError(`canonicalJson: ${value} is not JSON.`);
      return JSON.stringify(value);
    case 'bigint':
      throw new TypeError('canonicalJson: a bigint is not JSON.');
    case 'object':
      break;
    default:
      throw new TypeError(`canonicalJson: a ${typeof value} is not JSON.`);
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.toJSON === 'function') {
    throw new TypeError('canonicalJson: an object with toJSON (a Date too) is not plain JSON.');
  }
  if (obj instanceof BigInt) throw new TypeError('canonicalJson: a bigint is not JSON.');
  if (obj instanceof Number || obj instanceof String || obj instanceof Boolean) {
    return write(obj.valueOf(), path);
  }
  if (path.includes(obj)) throw new TypeError('canonicalJson: the value has a cycle.');
  path.push(obj);
  let text: string;
  if (Array.isArray(obj)) {
    const items: string[] = [];
    for (let i = 0; i < obj.length; i++) {
      const item: unknown = obj[i];
      items.push(isSkipped(item) ? 'null' : write(item, path));
    }
    text = `[${items.join(',')}]`;
  } else {
    const members: string[] = [];
    for (const key of Object.keys(obj).sort()) {
      const member = obj[key];
      if (!isSkipped(member)) members.push(`${JSON.stringify(key)}:${write(member, path)}`);
    }
    text = `{${members.join(',')}}`;
  }
  path.pop();
  return text;
}

export function canonicalJson(value: unknown): string {
  return write(value, []);
}
