// The store of the nightly copies (SPEC Q1.10, docs/design/part-01.md section 2.9): write-once
// storage outside the database host. The key rules, the retain-until date and the errors live
// here; a driver only moves bytes. Driver `file` (`file:<folder>`) is the stand-in for the
// bucket: like Object Lock it refuses to overwrite a key and to delete one before its date.
// Drivers are looked up by the scheme of the spec in `drivers`, so another one (s3) is added
// there without changing the rest.
import { randomBytes } from 'node:crypto';
import {
  chmod,
  copyFile,
  link,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { s3Driver } from './s3.mjs';

export const RETENTION_DAYS = Object.freeze({ daily: 30, monthly: 93 });

const DAY_MS = 24 * 60 * 60 * 1000;
const NAME = /^[a-z0-9][a-z0-9-]*$/;
// <name>/daily/<YYYY-MM-DD>.dump or <name>/monthly/<YYYY-MM>.dump, optionally with `.json`.
const KEY =
  /^([a-z0-9][a-z0-9-]*)\/(?:daily\/(\d{4}-\d{2}-\d{2})|monthly\/(\d{4}-\d{2}))\.dump(\.json)?$/;
const PREFIX = /^(?:[a-z0-9][a-z0-9-]*(?:\/(?:(?:daily|monthly)\/)?)?)?$/;

export class StoreError extends Error {
  /** @param {'KEY_EXISTS'|'RETAINED'|'NOT_FOUND'|'BAD_KEY'|'UNKNOWN_DRIVER'|'BAD_SPEC'} code */
  constructor(code, message) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

function assertName(name) {
  if (typeof name !== 'string' || !NAME.test(name)) {
    throw new StoreError('BAD_KEY', 'a database name must match ^[a-z0-9][a-z0-9-]*$');
  }
}

function assertDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new StoreError('BAD_KEY', 'a key needs a valid date');
  }
}

const day = (date) => date.toISOString().slice(0, 10);
const month = (date) => date.toISOString().slice(0, 7);

/** `<name>/daily/<YYYY-MM-DD>.dump` (UTC). */
export function dailyKey(name, date) {
  assertName(name);
  assertDate(date);
  return `${name}/daily/${day(date)}.dump`;
}

/** `<name>/monthly/<YYYY-MM>.dump` (UTC). */
export function monthlyKey(name, date) {
  assertName(name);
  assertDate(date);
  return `${name}/monthly/${month(date)}.dump`;
}

/** The keys a copy taken at `date` goes under: the daily key and, on the first of a month (UTC), the monthly key. */
export function keysFor(name, date) {
  const keys = [dailyKey(name, date)];
  if (date.getUTCDate() === 1) keys.push(monthlyKey(name, date));
  return keys;
}

export const sidecarKey = (key) => `${key}.json`;

/** A real calendar date or month as written in a key. */
function realDate(text) {
  const full = text.length === 7 ? `${text}-01` : text;
  const d = new Date(`${full}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === full ? d : null;
}

/** Splits a key; anything outside the rules is refused with BAD_KEY. */
export function parseKey(key) {
  const m = typeof key === 'string' ? KEY.exec(key) : null;
  if (!m || !realDate(m[2] ?? m[3])) {
    throw new StoreError('BAD_KEY', `not a key of the store: ${JSON.stringify(String(key))}`);
  }
  return {
    name: m[1],
    kind: m[2] ? 'daily' : 'monthly',
    date: m[2] ?? m[3],
    sidecar: m[4] === '.json',
  };
}

// ---- Driver `file` ----

function notFound(key) {
  return new StoreError('NOT_FOUND', `${key} is not in the store`);
}

function isMissing(e) {
  return e && (e.code === 'ENOENT' || e.code === 'ENOTDIR');
}

/**
 * A folder. A key is the file `<folder>/<key>`; its retain-until date is kept in
 * `<folder>/<key>.retain`. The object is linked into place only when complete, so a half-written
 * file never carries a key, and `link` refuses an existing key atomically.
 */
function fileDriver(location) {
  if (!location) throw new StoreError('BAD_SPEC', 'store spec "file:" names no folder');
  const base = resolve(location);

  const pathOf = (key) => {
    const p = resolve(base, ...key.split('/'));
    if (!p.startsWith(base + sep)) throw new StoreError('BAD_KEY', `${key} leaves the store`);
    return p;
  };
  const retainFile = (key) => `${pathOf(key)}.retain`;
  const temp = (p) => join(dirname(p), `.${randomBytes(8).toString('hex')}.partial`);

  async function retainUntilOf(key) {
    try {
      const at = new Date(JSON.parse(await readFile(retainFile(key), 'utf8')).retainUntil);
      return Number.isNaN(at.getTime()) ? null : at;
    } catch {
      // Written just after the object; missing only after a crash in between. The caller treats
      // an unknown date as retained for ever.
      return null;
    }
  }

  return {
    async put(key, source, { retainUntil }) {
      const target = pathOf(key);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      const data = temp(target);
      const meta = temp(target);
      try {
        if ('file' in source) await copyFile(source.file, data);
        else await writeFile(data, source.body, { mode: 0o600, flag: 'wx' });
        await chmod(data, 0o400);
        await writeFile(meta, JSON.stringify({ retainUntil: retainUntil.toISOString() }), {
          mode: 0o600,
          flag: 'wx',
        });
        try {
          await link(data, target);
        } catch (e) {
          if (e.code === 'EEXIST') throw new StoreError('KEY_EXISTS', `${key} exists already`);
          throw e;
        }
        await rename(meta, retainFile(key));
        return { size: (await stat(target)).size };
      } finally {
        await rm(data, { force: true });
        await rm(meta, { force: true });
      }
    },

    async read(key) {
      try {
        return await readFile(pathOf(key));
      } catch (e) {
        if (isMissing(e)) throw notFound(key);
        throw e;
      }
    },

    async get(key, toFile) {
      try {
        await copyFile(pathOf(key), toFile);
      } catch (e) {
        if (isMissing(e)) throw notFound(key);
        throw e;
      }
      await chmod(toFile, 0o600);
    },

    async head(key) {
      try {
        const s = await stat(pathOf(key));
        if (!s.isFile()) return null;
        return { size: s.size, retainUntil: await retainUntilOf(key) };
      } catch (e) {
        if (isMissing(e)) return null;
        throw e;
      }
    },

    async list() {
      const out = [];
      async function walk(dir, rel) {
        let entries;
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch (e) {
          if (isMissing(e)) return;
          throw e;
        }
        for (const e of entries) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) await walk(join(dir, e.name), r);
          else if (e.isFile()) out.push(r);
        }
      }
      await walk(base, '');
      return out;
    },

    async remove(key) {
      await rm(pathOf(key));
      await rm(retainFile(key), { force: true });
    },
  };
}

/** The drivers by scheme. A driver: `(location, options) => { put, read, get, head, list, remove }`. */
export const drivers = { file: fileDriver, s3: s3Driver };

/**
 * Opens a store. `spec` is `<scheme>:<location>` (`file:<folder>`); `options.now` (`() => Date`)
 * is the clock of the retention rules; every other option goes to the driver.
 */
export function openStore(spec, options = {}) {
  const { now = () => new Date(), ...driverOptions } = options;
  const at = typeof spec === 'string' ? spec.indexOf(':') : -1;
  const scheme = at > 0 ? spec.slice(0, at) : '';
  const make = Object.hasOwn(drivers, scheme) ? drivers[scheme] : null;
  if (!make) {
    throw new StoreError('UNKNOWN_DRIVER', `no store driver for scheme "${scheme}"`);
  }
  const driver = make(spec.slice(at + 1), driverOptions);

  function retainUntilFor(key) {
    const { kind } = parseKey(key);
    return new Date(now().getTime() + RETENTION_DAYS[kind] * DAY_MS);
  }

  return {
    /** Writes a new key from `{ file }` or `{ body }`; an existing key is never overwritten. */
    async put(key, source) {
      parseKey(key);
      if (!source || (!('file' in source) && !('body' in source))) {
        throw new TypeError('put needs { file } or { body }');
      }
      if (await driver.head(key)) throw new StoreError('KEY_EXISTS', `${key} exists already`);
      const retainUntil = retainUntilFor(key);
      const { size } = await driver.put(key, source, { retainUntil });
      return { key, size, retainUntil };
    },

    /** The object as a Buffer (meant for sidecars). */
    async read(key) {
      parseKey(key);
      return driver.read(key);
    },

    /** Copies the object to `toFile` (mode 0600). */
    async get(key, toFile) {
      parseKey(key);
      return driver.get(key, toFile);
    },

    /** `{ size, retainUntil }` or null. */
    async head(key) {
      parseKey(key);
      return driver.head(key);
    },

    /** The keys that start with `prefix`, sorted. */
    async list(prefix = '') {
      if (typeof prefix !== 'string' || !PREFIX.test(prefix)) {
        throw new StoreError('BAD_KEY', `not a prefix of the store: ${JSON.stringify(prefix)}`);
      }
      const keys = (await driver.list(prefix)).filter((k) => {
        if (!k.startsWith(prefix)) return false;
        try {
          parseKey(k);
          return true;
        } catch {
          return false;
        }
      });
      return keys.sort();
    },

    /** Deletes a key whose retain-until date has passed; before it (or when unknown) RETAINED. */
    async remove(key) {
      parseKey(key);
      const head = await driver.head(key);
      if (!head) throw notFound(key);
      if (!head.retainUntil || now().getTime() < head.retainUntil.getTime()) {
        const until = head.retainUntil ? head.retainUntil.toISOString() : 'an unknown date';
        throw new StoreError('RETAINED', `${key} is retained until ${until}`);
      }
      await driver.remove(key);
    },
  };
}

/** The dump and its sidecar are both in the store. */
export async function isComplete(store, key) {
  const [dump, sidecar] = await Promise.all([store.head(key), store.head(sidecarKey(key))]);
  return Boolean(dump && sidecar);
}

async function copyAt(store, key) {
  if (!(await isComplete(store, key))) return null;
  const sidecar = JSON.parse((await store.read(sidecarKey(key))).toString('utf8'));
  return { key, sidecar };
}

async function newestComplete(store, prefix) {
  const keys = (await store.list(prefix)).filter((k) => k.endsWith('.dump')).reverse();
  for (const key of keys) {
    const found = await copyAt(store, key);
    if (found) return found;
  }
  return null;
}

/**
 * The copy to restore, `{ key, sidecar }` or null.
 * - no `date`: the newest complete daily copy, or, when no daily copy is left, the newest
 *   complete monthly one;
 * - `YYYY-MM-DD`: that day's daily copy, or, when it is gone, the monthly copy of that month if
 *   it was taken that day;
 * - `YYYY-MM`: that month's monthly copy.
 */
export async function latestCopy(store, name, date) {
  assertName(name);
  if (date === undefined || date === null) {
    return (
      (await newestComplete(store, `${name}/daily/`)) ??
      (await newestComplete(store, `${name}/monthly/`))
    );
  }
  const when = typeof date === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(date) && realDate(date);
  if (!when) throw new StoreError('BAD_KEY', `not a date or month: ${JSON.stringify(date)}`);
  if (date.length === 7) return copyAt(store, monthlyKey(name, when));
  const daily = await copyAt(store, dailyKey(name, when));
  if (daily) return daily;
  const monthly = await copyAt(store, monthlyKey(name, when));
  if (monthly && String(monthly.sidecar.takenAt ?? '').slice(0, 10) === date) return monthly;
  return null;
}
