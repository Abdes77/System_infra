// Says what is wrong with a test. The input may be anything at all, so every property is read once,
// inside `try`, and nothing here recurses over the input.

interface Problem {
  path: string;
  code: string;
}

type Report = (path: string, code: string) => void;

const KEYS = ['a', 'b', 'c', 'd'] as const;
const CONTENT_BYTES = 16_384;
const WHOLE = 10_000;
const LEAST_A = 1_000;
const utf8 = new TextEncoder();

/** What a property that threw when read is read as. */
const UNREADABLE = Symbol('unreadable');

function read(of: object, key: string | number): unknown {
  try {
    return (of as Record<string | number, unknown>)[key];
  } catch {
    return UNREADABLE;
  }
}

/** The names of the own enumerable properties, or null when they cannot be listed. */
function namesOf(of: object): string[] | null {
  try {
    return Object.keys(of);
  } catch {
    return null;
  }
}

function isList(value: unknown): value is readonly unknown[] {
  try {
    return Array.isArray(value);
  } catch {
    return false; // a revoked proxy
  }
}

function isRecord(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  try {
    return !Array.isArray(value);
  } catch {
    return false;
  }
}

/** The code for a value of the wrong type. */
function typeCode(value: unknown): string {
  if (value === UNREADABLE) return 'unreadable';
  return value === undefined ? 'required' : 'type';
}

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0);

/** A text of `min` to `max` characters (code points); null when it is not one. */
function text(value: unknown, path: string, min: number, max: number, report: Report) {
  if (typeof value !== 'string') {
    report(path, typeCode(value));
    return null;
  }
  // A character takes one or two UTF-16 units: only a string between `max` and twice as many needs
  // counting. Never count a longer one, it may be too large for a list of its characters.
  const units = value.length;
  const length = units > max && units <= 2 * max ? [...value].length : units;
  if (length < min || length > max) {
    report(path, 'length');
    return null;
  }
  return value;
}

/** A finite number from `min` to `max`, whole when asked; null when it is not one. */
function number(
  value: unknown,
  path: string,
  report: Report,
  { min = -Infinity, max = Infinity, whole = false } = {},
): number | null {
  if (typeof value !== 'number') report(path, typeCode(value));
  else if (!isFiniteNumber(value)) report(path, 'number');
  else if (whole && !Number.isInteger(value)) report(path, 'whole');
  else if (value < min || value > max) report(path, 'range');
  else return value;
  return null;
}

function oneOf<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
  report: Report,
): T | null {
  if ((allowed as readonly unknown[]).includes(value)) return value as T;
  report(path, typeof value === 'string' ? 'unknown' : typeCode(value));
  return null;
}

/** A list of `min` to `max` entries, read; null when it is not one. */
function list(value: unknown, path: string, min: number, max: number, report: Report) {
  if (!isList(value)) {
    report(path, typeCode(value));
    return null;
  }
  const length = read(value, 'length');
  if (typeof length !== 'number' || !Number.isInteger(length)) {
    report(path, 'unreadable');
    return null;
  }
  if (length < min || length > max) {
    report(path, 'count');
    return null;
  }
  return Array.from({ length }, (_, i) => read(value, i));
}

const bytesOf = (value: string): number => utf8.encode(JSON.stringify(value)).length;

/** A plain object: of no class, so JSON writes all of it. */
function isPlain(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === null || Object.getPrototypeOf(proto) === null;
}

/**
 * Why `content` is not JSON of at most 16,384 bytes of UTF-8 text, or null when it is. It counts the
 * bytes `JSON.stringify` would write and stops at the limit, so no input makes it run long.
 */
function contentFault(content: unknown): string | null {
  let bytes = 0;
  const open = new Set<object>();
  // `leave` marks the end of an object's members: it may then appear again, beside but not inside.
  const todo: ({ value: unknown } | { leave: object })[] = [{ value: content }];
  for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
    if ('leave' in next) {
      open.delete(next.leave);
      continue;
    }
    const { value } = next;
    if (value === null) bytes += 4;
    else if (typeof value === 'boolean') bytes += value ? 4 : 5;
    else if (typeof value === 'number') {
      if (!Number.isFinite(value)) return 'json';
      bytes += JSON.stringify(value).length;
    } else if (typeof value === 'string') {
      if (value.length > CONTENT_BYTES) return 'size';
      bytes += bytesOf(value);
    } else if (typeof value === 'object') {
      if (open.has(value)) return 'cycle';
      open.add(value);
      todo.push({ leave: value });
      const isArray = Array.isArray(value);
      if (!isArray && !isPlain(value)) return 'json';
      if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return 'json';
      let count: number;
      if (isArray) {
        count = value.length;
        // A proxy may say anything; NaN would switch the limit off.
        if (!Number.isInteger(count) || count < 0) return 'unreadable';
        // Every entry takes at least one byte and a comma.
        if (count > CONTENT_BYTES / 2) return 'size';
        for (let i = 0; i < count; i += 1) {
          if (!Object.hasOwn(value, i)) return 'json';
          todo.push({ value: (value as unknown[])[i] });
        }
      } else {
        const names = Object.keys(value);
        count = names.length;
        if (count > CONTENT_BYTES / 4) return 'size';
        for (const name of names) {
          if (name.length > CONTENT_BYTES) return 'size';
          bytes += bytesOf(name) + 1;
          if (bytes > CONTENT_BYTES) return 'size';
          todo.push({ value: (value as Record<string, unknown>)[name] });
        }
      }
      bytes += 2 + Math.max(0, count - 1);
    } else {
      return 'json';
    }
    if (bytes > CONTENT_BYTES) return 'size';
  }
  return null;
}

function checkVersions(versions: readonly unknown[], report: Report): void {
  const refs = new Set<string>();
  versions.forEach((version, i) => {
    const path = `versions[${i}]`;
    if (!isRecord(version)) {
      report(path, typeCode(version));
      return;
    }
    const ref = text(read(version, 'ref'), `${path}.ref`, 1, 200, report);
    if (ref !== null) {
      if (refs.has(ref)) report(`${path}.ref`, 'duplicate');
      refs.add(ref);
    }
    const content = read(version, 'content');
    if (content === UNREADABLE || content === undefined) {
      report(`${path}.content`, typeCode(content));
      return;
    }
    let fault: string | null;
    try {
      fault = contentFault(content);
    } catch {
      fault = 'unreadable';
    }
    if (fault !== null) report(`${path}.content`, fault);
  });
}

/** `count` is the number of versions, null when the versions are no list of 2 to 4. */
function checkShares(
  shares: unknown,
  count: number | null,
  noLargerThanA: boolean,
  report: Report,
): void {
  if (!isRecord(shares)) {
    report('shares', typeCode(shares));
    return;
  }
  const names = namesOf(shares);
  if (names === null) {
    report('shares', 'unreadable');
    return;
  }
  const wanted: readonly string[] = KEYS.slice(0, count ?? KEYS.length);
  for (const name of names) {
    if (!wanted.includes(name)) report(`shares.${name.slice(0, 40)}`, 'unknown');
  }
  if (count === null) return;
  const parts = wanted.map((key) =>
    number(names.includes(key) ? read(shares, key) : undefined, `shares.${key}`, report, {
      min: 0,
      max: WHOLE,
      whole: true,
    }),
  );
  const a = parts[0] ?? null;
  if (a !== null && a < LEAST_A) report('shares.a', 'min');
  if (a !== null && noLargerThanA) {
    parts.forEach((part, i) => {
      if (part !== null && part > a) report(`shares.${wanted[i]}`, 'above_a');
    });
  }
  if (parts.every((part) => part !== null)) {
    if (parts.reduce((sum, part) => sum + (part ?? 0), 0) !== WHOLE) report('shares', 'sum');
  }
}

function checkGoals(
  goals: readonly unknown[],
  delivery: string | null,
  versionCount: number | null,
  report: Report,
): void {
  const keys = new Set<string>();
  const roles: unknown[] = [];
  goals.forEach((goal, i) => {
    const path = `goals[${i}]`;
    if (!isRecord(goal)) {
      report(path, typeCode(goal));
      return;
    }
    const at = (name: string) => [read(goal, name), `${path}.${name}`] as const;
    const key = text(...at('key'), 1, Infinity, report);
    if (key !== null) {
      if (keys.has(key)) report(`${path}.key`, 'duplicate');
      keys.add(key);
    }
    const measure = oneOf(...at('measure'), ['share', 'amount', 'rate'], report);
    oneOf(...at('better'), ['more', 'less'], report);
    roles.push(oneOf(...at('role'), ['winner', 'guard', 'shown'], report));
    number(...at('afterHours'), report, { min: 0 });
    number(...at('baseline'), report);
    number(...at('tolerance'), report, { min: 0, max: 1 });

    if (measure === 'rate') {
      if (delivery !== null && delivery !== 'outside') report(`${path}.measure`, 'delivery');
      if (versionCount !== null && versionCount !== 2) report(`${path}.measure`, 'versions');
    }

    const isAmount = measure === 'amount';
    /** A number, which only a goal that is no amount may leave null. */
    const amount = (name: string): number | null => {
      const [value, where] = at(name);
      if (value !== null) return number(value, where, report);
      if (isAmount) report(where, 'required');
      return null;
    };
    const cap = amount('capMinor');
    const uncutCap = amount('uncutCapMinor');
    amount('uncutBaseline');
    if (isAmount && cap !== null && uncutCap !== null && uncutCap < cap) {
      report(`${path}.uncutCapMinor`, 'below_cap');
    }

    const [currency, where] = at('currency');
    if (currency === null) {
      if (isAmount) report(where, 'required');
    } else if (typeof currency !== 'string') {
      report(where, typeCode(currency));
    } else if (isAmount && !/^[A-Z]{3}$/.test(currency)) {
      report(where, 'currency');
    }
  });
  // A goal whose role could not be read may be the winner: say nothing about the number then.
  const winners = roles.filter((role) => role === 'winner').length;
  if (winners > 1 || (winners === 0 && roles.length === goals.length && !roles.includes(null))) {
    report('goals', 'winner');
  }
}

/**
 * Every problem of a test at once; an empty list when there is none. Beside the fields of `TestInput`
 * it reads `delivery` (default `drawn`), `watchedBy` (default `engine`) and `state` (default
 * `running`, the strictest) of the same object. It never throws.
 */
export function checkTest(input: unknown): { path: string; code: string }[] {
  const problems: Problem[] = [];
  const report: Report = (path, code) => {
    problems.push({ path, code });
  };
  if (!isRecord(input)) {
    report('', typeCode(input));
    return problems;
  }
  const field = (name: string) => read(input, name);
  const option = <T extends string>(name: string, allowed: readonly T[], fallback: T) => {
    const value = field(name);
    return value === undefined ? fallback : oneOf(value, name, allowed, report);
  };

  text(field('kind'), 'kind', 1, 80, report);
  text(field('subject'), 'subject', 1, 200, report);
  text(field('name'), 'name', 1, 200, report);
  const key = field('key');
  if (key !== undefined) text(key, 'key', 0, 120, report);

  const delivery = option('delivery', ['drawn', 'outside'], 'drawn');
  const watchedBy = option('watchedBy', ['engine', 'kind'], 'engine');
  const state = option('state', ['draft', 'running', 'waits', 'watching', 'ended'], 'running');

  const versions = list(field('versions'), 'versions', 2, 4, report);
  const count = versions?.length ?? null;
  if (versions) checkVersions(versions, report);
  // A wrong `watchedBy` or `state` is reported above; the strictest rule holds for it.
  const noLargerThanA = watchedBy !== 'kind' && (state === 'running' || state === null);
  checkShares(field('shares'), count, noLargerThanA, report);
  const goals = list(field('goals'), 'goals', 1, 4, report);
  if (goals) checkGoals(goals, delivery, count, report);

  const minDays = number(field('minDays'), 'minDays', report, { min: 1, max: 90, whole: true });
  number(field('maxDays'), 'maxDays', report, { min: minDays ?? 1, max: 365, whole: true });
  return problems;
}
