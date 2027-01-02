// T11FS15a: the driver `postgres` with a clock, for KL3 (loaded by lifecycle-hooks.mjs). A pool made
// from a URL notes, for its database user, every transaction (`begin`, from the call to its commit
// or rollback) and every statement sent outside one (`unsafe`, from its start to its result). Both
// include the wait for a free connection, so a time here is never shorter than the transaction's.
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

// The driver is a dependency of packages/db, not of the repository root.
const require = createRequire(new URL('../../packages/db/package.json', import.meta.url));
const { default: postgres } = await import(pathToFileURL(require.resolve('postgres')).href);

/** @type {{ user: string, kind: 'transaction' | 'statement', text: string, ms: number }[]} */
const noted = [];

/** Takes what was noted so far for the database users `users`, and forgets everything else. */
export function takeTimings(...users) {
  return noted.splice(0).filter((t) => users.includes(t.user));
}

export default function timedPostgres(url, options) {
  const sql = postgres(url, options);
  if (typeof url !== 'string') return sql;
  const user = new URL(url).username;
  const { begin, unsafe } = sql;
  const note = (kind, text, from) =>
    noted.push({ user, kind, text: text.slice(0, 200), ms: performance.now() - from });

  sql.begin = async (...args) => {
    const from = performance.now();
    try {
      return await begin(...args);
    } finally {
      note('transaction', '', from);
    }
  };
  sql.unsafe = (text, ...rest) => {
    const query = unsafe(text, ...rest);
    // A query of the driver is sent when it is first awaited: the clock starts there.
    const then = query.then;
    let started = false;
    // biome-ignore lint/suspicious/noThenProperty: the driver's query is a promise already.
    query.then = function (...handlers) {
      if (!started) {
        started = true;
        const from = performance.now();
        const settled = () => note('statement', String(text), from);
        then.call(this, settled, settled);
      }
      return then.apply(this, handlers);
    };
    return query;
  };
  return sql;
}
Object.assign(timedPostgres, postgres);
