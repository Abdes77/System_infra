// Track T16V, the planner's check helpers (plain `node`; `.ts` files load by type stripping).
// Not product code. Every check script prints one line on success and the list of problems on
// failure (exit 1).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// T16V_PKG lets the planner try the checks on a prototype; the build never sets it.
export const pkg = process.env.T16V_PKG ?? join(root, 'packages', 'stock');
export const bad = [];
export const ok = (cond, message) => {
  if (!cond) bad.push(message);
};

/** JSON text with bigints as `<n>n`, object keys sorted and undefined members dropped. */
export function canon(value) {
  return JSON.stringify(value, (_key, x) => {
    if (typeof x === 'bigint') return `${x}n`;
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      return Object.fromEntries(
        Object.entries(x)
          .filter(([, y]) => y !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    }
    return x;
  });
}

export const eq = (got, want, what) => {
  if (canon(got) !== canon(want)) bad.push(`${what}: got ${canon(got)}, want ${canon(want)}`);
};

/** The error `fn` throws, or null. */
export function thrown(fn) {
  try {
    fn();
    return null;
  } catch (error) {
    return error ?? new Error('undefined thrown');
  }
}

/** Expects `fn` to throw a StockMathError with `code`. */
export function mathError(m, fn, code, what) {
  const e = thrown(fn);
  if (!(e instanceof m.StockMathError) || e.code !== code) {
    bad.push(`${what}: want StockMathError ${code}, got ${e ? `${e.name} ${e.code ?? e.message}` : 'no error'}`);
  }
}

export const rangeError = (fn, what) => {
  const e = thrown(fn);
  if (!(e instanceof RangeError)) bad.push(`${what}: want RangeError, got ${e ? e.name : 'no error'}`);
};

export const stock = () => import(join(pkg, 'src', 'index.ts'));
export const read = (path) => readFileSync(join(root, path), 'utf8');
/** Source text without block and line comments. */
export const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

export function finish(success) {
  if (bad.length) {
    console.error(bad.map((b) => `- ${b}`).join('\n'));
    process.exit(1);
  }
  console.log(success);
}
