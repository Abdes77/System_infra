// The files of the catalogue belong to one database: which release is in use, and so which files may
// be written or removed, stands there. The marker beside them (`DATABASE_FILE`) says which one, by
// `platform_api.finder_database_id()` (migration 3902). Not seen here: a copy of a database has the id
// of the first until it is given its own (docs/RUNBOOK.md, "The catalogue of businesses").
import { createHash } from 'node:crypto';
import { DATABASE_FILE } from './store.mjs';

const refuse = (what) => {
  throw new Error(`finder store: ${what}; nothing was written or removed`);
};

/** The id in the marker, '' for a marker that cannot be read, null without one. */
async function markedId(store) {
  const bytes = await store.get(DATABASE_FILE);
  if (bytes === null) return null;
  try {
    const { database } = JSON.parse(Buffer.from(bytes).toString('utf8'));
    return typeof database === 'string' ? database : '';
  } catch {
    return '';
  }
}

/**
 * Throws when the files are of another database, or when there are files and no marker. `marked` is
 * false when there is nothing at all; then `mark` writes the marker, which only an import calls.
 *
 * @param {{
 *   store: {
 *     get(key: string): Promise<Uint8Array | null>,
 *     put(key: string, bytes: Uint8Array, sha256: string): Promise<void>,
 *     isEmpty(): Promise<boolean>,
 *   },
 *   ask: (sql: string) => Promise<any[]>,
 * }} options `ask` on the connection of the lock
 */
export async function checkOwner({ store, ask }) {
  const [row] = await ask('select platform_api.finder_database_id() as id');
  const id = row?.id;
  if (typeof id !== 'string' || id === '') refuse('the database has no id');
  const check = (found) => {
    if (found !== id) refuse('the files there belong to another database');
  };
  const found = await markedId(store);
  if (found !== null) check(found);
  else if (!(await store.isEmpty()))
    refuse('there are files, but no marker says of which database');
  return {
    marked: found !== null,
    async mark() {
      const bytes = Buffer.from(`${JSON.stringify({ database: id })}\n`);
      await store.put(DATABASE_FILE, bytes, createHash('sha256').update(bytes).digest('hex'));
      // Another database may have been quicker: the bucket keeps the first marker.
      check(await markedId(store));
    },
  };
}
