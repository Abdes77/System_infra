// The connections of the standby commands: how they are opened, closed and given a time limit. Apart
// from roles.mjs so that registry.mjs, which the commands import (`commandConfig`), needs none of them.
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { StandbyError } from './secrets.mjs';

/**
 * How many pairs a switch-over works on at the same time. A pair holds at most four connections to one
 * server at once, so a run holds at most 48 there.
 */
export const LOOK_AT_ONCE = 12;
/** How long a server that this run has found gone is waited for when a later stage asks it again. */
export const ASK_AGAIN_SECONDS = 3;

/**
 * A connection of the standby commands: one at a time, no prepared statements (a host's pooler
 * is refused by the configuration, but the statements here are mostly one-off), no notices.
 * The connect timeout is the URL's `connect_timeout` when it has one.
 */
export function connectDb(url, application = 'erp-standby') {
  return postgres(url, {
    max: 1,
    max_lifetime: null,
    idle_timeout: 0,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: application },
    types: JSON_TYPES,
  });
}

/** `url` with a connect timeout of `seconds`, or its own when that is shorter. */
export function answeringWithin(url, seconds) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const own = Number(u.searchParams.get('connect_timeout'));
  if (own > 0 && own <= seconds) return url;
  u.searchParams.set('connect_timeout', String(seconds));
  return u.toString();
}

/**
 * `connect`, waiting only ASK_AGAIN_SECONDS for a server to answer when the URL is one of `silent`: the
 * sides of which this run has heard already that nobody answers. A side that is back answers within that;
 * once it has, nothing is shorter than for any other.
 */
export function connectKnowing(connect, silent) {
  return (url, application) =>
    connect(silent.has(url) ? answeringWithin(url, ASK_AGAIN_SECONDS) : url, application);
}

/** Ends a connection without waiting long and without letting an error of the end escape. */
export async function closeDb(sql) {
  await sql.end({ timeout: 1 }).catch(() => {});
}

/** Runs `run()`; after `ms` it calls `abort()` and rejects. */
export async function withDeadline(ms, label, run, abort) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      Promise.resolve(abort?.()).catch(() => {});
      reject(new StandbyError('TIMEOUT', `${label} did not finish within ${ms / 1000} s`));
    }, ms);
  });
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
