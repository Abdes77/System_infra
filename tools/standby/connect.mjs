// The connections of the standby commands: how they are opened, closed and given a time limit. Apart
// from roles.mjs so that registry.mjs, which the commands import (`commandConfig`), needs none of them.
import postgres from 'postgres';
import { StandbyError } from './secrets.mjs';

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
  });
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
