// The connections of a tenant move (docs/design/part-30.md 2.17, 2.19): the only file of this folder
// that opens one. Each lane is a direct connection of `erp_migrator` that belongs to one backend for
// its whole life. The driver opens a new connection by itself when one is lost, and there a `commit`
// succeeds that has written nothing; so a lane reserves its connection, which the driver never
// replaces. Once it is lost, every later statement of the lane is refused, the `commit` included,
// and the caller opens new lanes.
//
// The other way round, a `commit` that fails with a lost connection may have been written: what the
// caller does next must be right in both cases.
import type { Row, SqlRunner } from '../contract.ts';
import type { Env } from '../env.ts';
import { connect } from '../migrate.ts';
import { platformRunner } from '../move-guard.ts';
import { databaseUrl } from '../registry.ts';
import { scrubUrlError } from '../url-scrub.ts';
import type { CopySide } from './session.ts';

export interface OpenCopySide extends CopySide {
  /** Ends the lanes; a statement that still runs gets 5 s. */
  close(): Promise<void>;
}

interface Lane {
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

/**
 * Opens `lanes` connections of the migrator to the tenant database `databaseId`, all or none. A
 * pooler's URL is refused; no error holds a URL or a password.
 */
export async function openCopySide(databaseId: string, env: Env, lanes = 4): Promise<OpenCopySide> {
  if (!Number.isInteger(lanes) || lanes < 1)
    throw new TypeError('a copy side has at least one lane');
  const url = await databaseUrl(databaseId, 'migrator', env);
  const tried = await Promise.allSettled(Array.from({ length: lanes }, () => openLane(url)));
  const open = tried.flatMap((lane) => (lane.status === 'fulfilled' ? [lane.value] : []));
  const close = async (): Promise<void> => {
    await Promise.all(open.map((lane) => lane.close()));
  };
  const failed = tried.find((lane) => lane.status === 'rejected');
  if (failed) {
    await close();
    throw scrubUrlError(failed.reason, url);
  }
  return { databaseId, lanes: open.map((lane) => lane.runner), close };
}
