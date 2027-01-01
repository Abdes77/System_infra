// A pool for callers that may not have all its connections at once. The platform's pool of a website
// server has two (`setDbLimits`), and what strangers send is counted on it (`door_count`): each count
// may take 1.5 s, and a page needs several short answers of the platform, each behind the last
// count. So one connection is always left to the pages.
import type postgres from 'postgres';
import type { LeasingPool } from './platform-api.ts';

const GIVEN_UP = 'the wait for a connection was given up';

/** `pool`, of which at most `most` connections are given out at once; the others wait in order. */
export function shareOf(pool: LeasingPool, most: number): LeasingPool {
  let taken = 0;
  const line: (() => void)[] = [];
  const next = (): void => {
    const first = line.shift();
    // The turn is handed on, so `taken` stays.
    if (first) first();
    else taken -= 1;
  };
  const reserve = () => {
    let inner: ReturnType<LeasingPool['reserve']> | undefined;
    let givenUp = false;
    let go = (): void => {};
    let leave = (_error: Error): void => {};
    const turn = new Promise<void>((resolve, reject) => {
      go = resolve;
      leave = reject;
    });
    if (taken < most) {
      taken += 1;
      go();
    } else line.push(go);
    const lease = turn.then(async (): Promise<postgres.ReservedSql> => {
      try {
        // Given up between its turn and this: the pool is not asked at all.
        if (givenUp) throw new Error(GIVEN_UP);
        inner = pool.reserve();
        const conn = await inner;
        const { release } = conn;
        let held = true;
        conn.release = () => {
          if (!held) return;
          held = false;
          try {
            release();
          } finally {
            next();
          }
        };
        return conn;
      } catch (error) {
        next();
        throw error;
      }
    });
    const cancel = async (): Promise<void> => {
      givenUp = true;
      const at = line.indexOf(go);
      if (at === -1) return inner?.cancel();
      line.splice(at, 1);
      leave(new Error(GIVEN_UP));
    };
    return Object.assign(lease, { cancel }) as unknown as ReturnType<LeasingPool['reserve']>;
  };
  return { reserve };
}
