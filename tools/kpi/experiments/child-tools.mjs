// What the harness tools/kpi/experiments.mjs and all its child processes share: the name of the measurement's own
// database, that no other one is used, and how a child says a line. It imports nothing, so that a child starts fast.
import { writeSync } from 'node:fs';

export const DATABASE = 'erp_experiments_kpi';

/** Throws unless every database URL of `env` names the measurement's own database. */
export function refuseOtherDatabases(env) {
  const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
  const other = urls.find(([, url]) => new URL(url).pathname !== `/${DATABASE}`);
  if (other) throw new Error(`${other[0]} does not name ${DATABASE}`);
  if (urls.length === 0) throw new Error(`no database URL names ${DATABASE}`);
}

/**
 * Writes a whole line before it returns. The output does not block (tsx makes it so), and a plan is up to
 * 100 KB: when the harness is slow to read, a write takes a part of the line, or none (`EAGAIN`).
 */
export function writeLine(line, write = (rest) => writeSync(1, rest)) {
  let rest = Buffer.from(`${line}\n`);
  while (rest.length > 0) {
    try {
      rest = rest.subarray(write(rest));
    } catch (error) {
      if (error.code !== 'EAGAIN') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    }
  }
}
