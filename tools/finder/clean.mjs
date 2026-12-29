// Removes the files of the releases nobody can go back to (autobuild/SPEC.md Q39.202). Which those
// are is decided by `platform_api.finder_catalogue_clean` alone (migration 3900): never the release
// in use, nor the one that was in use before it. Run under `tsx`.
//
// A release is marked first, and its files are removed afterwards. A marked release can no longer be
// put in use, and it is answered true again, so what a killed run left is finished by the next one.
import { checkOwner } from './bucket-owner.mjs';
import { FinderLockLostError, withFinderLock } from './lock.mjs';

/** @typedef {{ release: string, files: number }} Cleaned */

/**
 * Marks and removes, release by release, under the lock of the import: throws `FinderBusyError`, and
 * has done nothing, when that is taken, when the key of the store is not proven to reach no tenant's file
 * (`proveLimits` in store.mjs), and when the files are not known to be of this database: beside a
 * marker of another one, beside files without a marker, and where there is nothing although the
 * database knows releases. It never writes the marker. `log` is told of each release once its files are gone.
 *
 * @param {{
 *   sql: import('postgres').Sql,
 *   store: Parameters<typeof checkOwner>[0]['store'] & {
 *     proveLimits(): Promise<void>,
 *     removeRelease(release: string, before: () => Promise<void>): Promise<number>,
 *   },
 *   log?: (line: string) => void,
 * }} options `sql` from `connect` of `@erp/db`, as `erp_finder_import` or the owner of the tables
 * @returns {Promise<Cleaned[]>}
 */
export async function cleanReleases({ sql, store, log = () => {} }) {
  // Here and not in the command, so that no caller can leave it out.
  await store.proveLimits();
  return withFinderLock(sql, async (held) => {
    const cleaned = [];
    // Without the lock an import of the same release may have begun, whose files must stay. So the
    // database answers before every lot that is removed, and no older answer counts.
    const stillHeld = async () => {
      await held.unsafe('select 1').catch((error) => {
        throw new FinderLockLostError(error?.code);
      });
    };
    const rows = await held.unsafe(
      `select release from platform.finder_catalogues order by release collate "C"`,
    );
    const { marked } = await checkOwner({ store, ask: (text) => held.unsafe(text) });
    if (!marked && rows.length > 0)
      throw new Error(
        'finder store: there is no file at all, but the database knows releases; nothing was removed',
      );
    for (const { release } of rows) {
      // A statement of its own on the connection of the lock: the mark is stored before the first
      // file goes, and a run that has lost the lock ends here.
      const [answer] = await held.unsafe(
        'select platform_api.finder_catalogue_clean($1::text) as may_go',
        [release],
      );
      if (answer?.may_go !== true) continue;
      const files = await store.removeRelease(release, stillHeld);
      // Lost during the last lot: then it is not known to be clean.
      await stillHeld();
      cleaned.push({ release, files });
      log(`${release}: ${files} files removed`);
    }
    return cleaned;
  });
}

/**
 * What `cleanReleases` would remove now, by the rule of `finder_catalogue_clean`, which itself
 * cannot be asked without marking. It only reads, and neither takes nor needs the lock.
 *
 * @param {import('postgres').Sql} sql
 * @returns {Promise<{ release: string, state: string, marked: boolean, files: number }[]>} `files`
 *   as the row counts them: those of the countries that were complete
 */
export async function releasesToClean(sql) {
  const age = (row) =>
    `(split_part(${row}.release, '.', 1) collate "C", split_part(${row}.release, '.', 2)::int4)`;
  const rows = await sql.unsafe(
    `select c.release, c.state, c.cleaned_at is not null as marked,
        (select coalesce(sum((entry.value ->> 'files')::int4), 0)::int4
           from jsonb_each(c.countries) entry) as files
       from platform.finder_catalogues c
      where c.cleaned_at is not null
         or (c.state = 'old' and exists (
              select from platform.finder_catalogues later
               where later.state = 'old' and later.cleaned_at is null
                 and later.activated_at > c.activated_at))
         or (c.state in ('ready', 'importing') and exists (
              select from platform.finder_catalogues used
               where used.state = 'active' and ${age('c')} < ${age('used')}))
      order by c.release collate "C"`,
  );
  return rows.map(({ release, state, marked, files }) => ({ release, state, marked, files }));
}
