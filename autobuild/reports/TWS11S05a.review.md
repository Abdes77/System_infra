# TWS11S05a: review

No code changes needed. Two notes added to `autobuild/FINDINGS.md`.

## Found

1. **Minor, for TWS16 (no page of this track is internal).** By reading `storeWebsiteFacts`: when a file that was public is read again as internal, a fact of it that is public stays public if the new reading is `kept` before the update, that is when a public fact of a better origin has its category and title, or another active fact its content. The ranking is as the brief says, so the code stays. Added to TWS11-S05a-2 as (d), beside (a) to (c) of the builder.
2. **Minor, for TWS16.** An event of origin `file` without `audience` is read as public. The brief asks for this default, but it stood only in the step's report. Added to TWS11-S05a-2.
3. **Unsteady test outside the track.** `packages/server/test/knowledge/profile.test.ts` (TWS5) failed once in my first wide run: it refuses `555` anywhere in audit rows that hold random ids, and the tenant id of that run contained it. Alone 64 of 64, three times. Row TWS11-S05a-6; the file is TWS5's and was not changed.

## The brief's questions

- **Can a fact of an internal source become public by any order of two events?** A stored internal fact cannot: the update keeps `internal` in SQL on the row's newest version, and its quote does not come back under another key from a public page of the same source. An older public event still queued can add new public facts from other quotes, while the page row holds the same hash; and a fact that was public before can stay so. Both are in TWS11-S05a-2 for TWS16, the first step that makes internal pages.
- **Can an edited fact be overwritten?** No: `edited_by` is checked on reading and again in the update (F-34, tested with a held transaction). Every caller of `updateItem` and `archiveItem` is a procedure with a signed-in user, so an archive by a person always sets `edited_by` and is not revived.
- **Is an event of an older build read as before?** Yes: `website`, `public`, null, null.

## Checked

- Migrations: the statement order, `not valid` and validation, one statement per concurrent file; the runner drops an invalid index of these two names and builds it again. Nothing in the code names the dropped index or uses it in an `on conflict`. Older inserts name no new column.
- Drizzle definitions, row factories, the feature key and its list in the contract test follow.
- `sitemap.test.ts`: the same 11 cases, sizes, best of three and limits; only the building of the input left the clock. Not looser for the reader.
- The tests bite. Three temporary changes to `extract.ts`, each removed again: audience taken from the page (1 red), no regard for `archived_at` (3 red), no internal check (2 red).
- No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row. No floating `fc.assert`.

## Run

- `pnpm db:migrate` twice: the second `ok, 0 file(s) applied`. `pnpm check:migrations`: `migrations ok: 177 migration files`.
- `pnpm test packages/server/test/knowledge packages/server/test/isolation packages/db/test`: first run, with `sitemap.test.ts` and the contract test added, 1 failed (item 3) and 7,162 passed; second run, without those two, exit 0, 218 files, 7,031 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0; `check` again after the last line in `FINDINGS.md`.
- `extract.ts`: 90 added, 35 removed, as the brief allows.
- The full `pnpm verify` was not run, as `TWS11-common.md` says for reviewers; the builder's log ends with `exit 0 in 2160 s`.
