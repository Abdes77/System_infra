// The connections of a tenant move (docs/design/part-30.md 2.17, 2.19): the only file of this folder
// that opens one. Each lane is a direct connection of `erp_migrator` that belongs to one backend for
// its whole life. The driver opens a new connection by itself when one is lost, and there a `commit`
// succeeds that has written nothing; so a lane reserves its connection, which the driver never
// replaces. Once it is lost, every later statement of the lane is refused, the `commit` included,
// and the caller opens new lanes.
//
// The other way round, a `commit` that fails with a lost connection may have been written: what the
// caller does next must be right in both cases.
import type postgres from 'postgres';
import type { Row, SqlRunner } from '../contract.ts';
import { type Env, loadDbEnv } from '../env.ts';
import { connect } from '../migrate.ts';
import { platformRunner } from '../move-guard.ts';
import { databaseUrl, environmentUrl, forgetCredential } from '../registry.ts';
import { scrubUrlError } from '../url-scrub.ts';
import type { CopySide } from './session.ts';

export interface OpenCopySide extends CopySide {
  /** Ends the lanes; a statement that still runs gets 5 s. */
  close(): Promise<void>;
}

export interface Lane {
  runner: SqlRunner;
  close(): Promise<void>;
}

async function openLane(url: string): Promise<Lane> {
  const sql = connect(url);
  try {
    const reserved = await sql.reserve();
    const { query } = platformRunner(reserved);
    return {
      runner: {
        async query<R extends Row = Row>(text: string, params?: readonly unknown[]) {
          try {
            return await query<R>(text, params);
          } catch (error) {
            throw scrubUrlError(error, url);
          }
        },
      },
      async close() {
        reserved.release();
        await sql.end({ timeout: 5 });
      },
    };
  } catch (error) {
    await sql.end({ timeout: 0 });
    throw error;
  }
}

/** The platform connection of a run, a lane as well: a session lock it holds ends only with it. */
export async function openPlatformLane(env: Env): Promise<Lane> {
  const { platformUrl } = loadDbEnv('migrator', env);
  try {
    return await openLane(platformUrl);
  } catch (error) {
    throw scrubUrlError(error, platformUrl);
  }
}

const WRONG_PASSWORD = '28P01';

/**
 * Calls `open` with the migrator's URL of a tenant database. An opened credential of the registry is
 * kept for 5 minutes: when the password was changed since, it is read once more. No error holds a
 * URL or a password.
 */
async function withUrl<T>(
  databaseId: string,
  env: Env,
  open: (url: string) => Promise<T>,
): Promise<T> {
  const attempt = async (): Promise<T> => {
    const url = await databaseUrl(databaseId, 'migrator', env);
    try {
      return await open(url);
    } catch (error) {
      throw scrubUrlError(error, url);
    }
  };
  try {
    return await attempt();
  } catch (error) {
    const sealed = environmentUrl(databaseId, 'migrator', env) === undefined;
    if (!sealed || (error as { code?: unknown } | null)?.code !== WRONG_PASSWORD) throw error;
    forgetCredential(databaseId, 'migrator', env);
    return attempt();
  }
}

/** Runs `fn` on a connection of the migrator to a tenant database, for work that is no copy. */
export const withOwner = <T>(
  databaseId: string,
  env: Env,
  fn: (sql: postgres.Sql) => Promise<T>,
): Promise<T> =>
  withUrl(databaseId, env, async (url) => {
    const sql = connect(url);
    try {
      return await fn(sql);
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

/**
 * Opens `lanes` connections of the migrator to the tenant database `databaseId`, all or none. A
 * pooler's URL is refused; no error holds a URL or a password.
 */
export async function openCopySide(databaseId: string, env: Env, lanes = 4): Promise<OpenCopySide> {
  if (!Number.isInteger(lanes) || lanes < 1)
    throw new TypeError('a copy side has at least one lane');
  return withUrl(databaseId, env, async (url) => {
    const tried = await Promise.allSettled(Array.from({ length: lanes }, () => openLane(url)));
    const open = tried.flatMap((lane) => (lane.status === 'fulfilled' ? [lane.value] : []));
    const close = async (): Promise<void> => {
      await Promise.all(open.map((lane) => lane.close()));
    };
    const failed = tried.find((lane) => lane.status === 'rejected');
    if (failed) {
      await close();
      throw failed.reason;
    }
    return { databaseId, lanes: open.map((lane) => lane.runner), close };
  });
}
