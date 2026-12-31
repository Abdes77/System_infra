// The one form of bytes of a document (Q56.1806): members sorted by code unit, no space, no
// `undefined`. A server hashes this text, so two sides must get the same.

export function bytesOf(doc: object): string {
  return write(doc);
}

function write(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(write).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null';
  const members = value as Readonly<Record<string, unknown>>;
  const written = Object.keys(members)
    .sort()
    .filter((name) => members[name] !== undefined)
    .map((name) => `${JSON.stringify(name)}:${write(members[name])}`);
  return `{${written.join(',')}}`;
}
