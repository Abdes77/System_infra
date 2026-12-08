// The PostgreSQL client programs (pg_dump, pg_restore, psql) get their connection only through
// the PG* variables, never in the argument list: other users of the machine can read the
// arguments of a process, not its environment.

/**
 * The PG* variables of a connection URL (`postgres://user:password@host:port/database?sslmode=`).
 * Only what the URL holds is set; `host` and `sslmode` may also come from the query string.
 */
export function pgEnv(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error('not a connection URL');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') {
    throw new Error('a connection URL starts with postgres:// or postgresql://');
  }
  const decode = (s) => decodeURIComponent(s);
  const out = {};
  const host = u.searchParams.get('host') ?? u.hostname.replace(/^\[(.*)\]$/, '$1');
  if (host) out.PGHOST = decode(host);
  if (u.port) out.PGPORT = u.port;
  const user = u.username ? decode(u.username) : u.searchParams.get('user');
  if (user) out.PGUSER = user;
  const password = u.password ? decode(u.password) : u.searchParams.get('password');
  if (password) out.PGPASSWORD = password;
  const database = u.pathname.length > 1 ? decode(u.pathname.slice(1)) : null;
  if (database) out.PGDATABASE = database;
  const sslmode = u.searchParams.get('sslmode');
  if (sslmode) out.PGSSLMODE = sslmode;
  return out;
}

/**
 * The environment of a client program: this process's environment without any PG* variable
 * (a stray PGSERVICE or PGPASSFILE could point it elsewhere), plus those of `url`.
 */
export function pgChildEnv(url, base = process.env) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (!k.startsWith('PG') && v !== undefined) env[k] = v;
  }
  return { ...env, ...pgEnv(url) };
}
