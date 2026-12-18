// New in this package (TEVLS05, F-31): what keeps a key out of the files of a run and the reports.
// The package reads no environment variable: the caller names the secrets it holds (a live run
// passes its model key), and a value shaped like a well-known key or bearer token is replaced
// even when nobody named it, should a bot or a model have written one into a conversation.
// Not `redactSecrets` of `@erp/egress`: that one hides the forms a secret takes in an outgoing
// request, in the server-only network gate this pure package may not import.

/** What a hidden value is replaced with. */
export const REDACTED = '[redacted]';

/** Shapes of well-known keys and tokens: model providers (`sk-`, `sk-ant-`), Stripe, GitHub. */
const KEY_SHAPES: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi,
];

function redactString(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(REDACTED);
  for (const shape of KEY_SHAPES) out = out.replace(shape, REDACTED);
  return out;
}

const isPlain = (value: object): boolean => {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * A copy of `value` in which every string has each of `secrets` and every key-shaped value
 * replaced by `[redacted]`. Plain objects and arrays are copied; functions, dates and other
 * objects are kept as they are. Empty secrets are ignored; longer ones are replaced first.
 */
export function hideSecrets<T>(value: T, secrets: readonly string[] = []): T {
  const named = [...new Set(secrets.filter((secret) => secret.trim() !== ''))].sort(
    (a, b) => b.length - a.length,
  );
  const walk = (item: unknown): unknown => {
    if (typeof item === 'string') return redactString(item, named);
    if (Array.isArray(item)) return item.map(walk);
    if (item !== null && typeof item === 'object' && isPlain(item)) {
      return Object.fromEntries(
        Object.entries(item).map(([key, entry]) => [redactString(key, named), walk(entry)]),
      );
    }
    return item;
  };
  return walk(value) as T;
}
