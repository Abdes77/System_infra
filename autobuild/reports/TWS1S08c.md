STATUS: DONE

TWS1S08c "Pictures only of versions that may be shown" (finding TWS1-F1). The work is in the working tree, not committed.

Verify: exit 0 in 4941 s

(`.tmp/verify-TWS1S08c.out`: `verify: ok in 4940.9 s`, `VERIFY EXIT 0`; 3,306 test files passed, 39 skipped; 145,973 tests passed, 86 skipped; 30 December, begun 00:22 UTC. One full run, the first of the tree merged with main 4117a99956. The hash of the changes was taken before it and is the same after it.)

Before it: `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone (65 passed), `vacuum analyze`. The database was new: 0 test tenants before; those of the run were not counted.

What was built: `packages/server/src/sites/shown-pictures.ts` (new). The picture route in `routes.ts` asks it before the file is fetched and once more after. `fileRoute` refuses addresses with a query. `pages.ts` shares its condition as `YES_HOLDS`.

## Done when

The tests of items 1 to 4 were last run in one command, with `search.test.ts` beside them: 10 files, 171 passed. The same files are green in the full verify; the counts below are from there.

1. `shown-pictures.test.ts`: 16 passed.
   - Which versions: live, flagged too; a yes for a test; none, withdrawn, flagged, cleared; the one before, after a new yes and after "back"; the 20th and the 21st.
   - Times: a yes given while a reading runs is served by the next one; withdrawn and flagged are gone at exactly 20 s from the reading's start; a yes withdrawn while the store takes 30 s: 404.
   - Readings: 200 pictures at once, half of them coming while the first reading runs: one. 1,000 made-up ids at once: one; with half of them coming while a reading runs: two; none asks for a picture's row. One after another: 250 ms apart, never two at a time. The second reading opens no known document.
   - A failed reading rejects for all who wait, is not kept, and the next one works. The memory's limit. A document of about 400,000 bytes with 4,900 pictures inside 2 s, and twenty such documents kept.
2. `routes.test.ts` (24) and `preview-pages.test.ts` (15) passed.
   - A draft's picture, and one no version names, is the plain 404 at `/_s/i/`. Below its link the draft's answers with `no-store` and `noindex, nofollow`. With the link expired neither address answers; after the yes both do.
   - Picture, style, font and script with `?x=0` to `?x=24`, with `?` alone and by `HEAD`: the plain 404, 0 calls for the tenant's database and 0 reads of the store. Without it, as before. No address in a page, a style sheet or a preview has a `?`, and each one answers.
3. `isolation/sites.test.ts`: 15 passed, with the new case of two tenants whose ids are the same and two sites of one tenant, asked in turn and at once.
4. `order` (19), `headers` (19), `images` (21), `app` (18) and `keep` (19) passed; the files are unchanged.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `docs/DECISIONS.md` has the four lines.

Planted faults, one at a time, each taken out again: 10, each turned at least one fitting test red. No tenant in the memory's key; no site in it; no second question after the store; the time run from later; no use of the running reading; no pause; a flag that hides the live version; no place for the previous one; known documents opened again; only `?` refused.

## Old tests that changed, for this ruling only

- `routes.test.ts`: S08a3's case of the draft's picture, 200 becomes 404, and 200 after a yes. The pictures of `site`, `sister`, `other` and of "a name the site no longer has" are now named by their site's document; those expectations stay. The file now counts calls of the database and the store, so it starts and ends with fresh modules.
- `preview-pages.test.ts`: one case added; the case of a link's addresses also asks for one with a query, which still answers there.
- `serve-support.ts`: `withPicture` takes the restaurant too.

## Deviations

- **`#` and `%` are refused like `?`.** `/_s/i/%30…` meant the same file as `/_s/i/0…`, so writing letters as `%41` was the same way round the limit. No address we make has either character. It has a DECISIONS line.
- **The statement looks up each version by itself (`lateral`).** Written as one join it took 1.6 s for a site with 3,000 versions with a yes. Now it takes 60 ms once PostgreSQL has statistics of the tables. In a table never analysed it still took 1.0 s (5,000 versions, 3,000 with a yes).
- `shownPictures` also takes `maxBytes`, for the test of the limit (as `sitePages` does).
- `fileRoutes` is no longer exported: nothing outside used it.

What stays as it is, for the reviewer:
- The largest entry fits as the brief counts it (5,000 pictures a document). Documents made of bare ids alone could name about 10,000 each; twenty of those are over 16 MB and are not kept. The answers stay right, but every request then waits for a reading, at most four a second.
- A 404 is kept by the network for 60 s, as every plain 404. Whoever asks for a draft's picture at the public address just before the yes can leave that 404 there for up to a minute.

## Seen red, and what it was

- `door/review-order41.test.ts`, `for=constructor`: red once in a run of `packages/server/test/sites`, the known fault of order in main's test (TWS1-merge-4, point 4). Green in the full verify (20 passed). It was not run alone.
- My own "1,000 made-up ids" was red in several of the runs with planted faults that did not concern it. It sent the requests through the app and allowed two readings, but the app took 0.87 s to take them in when measured, so a third reading was right. The limit of the brief is now proven on `shownPictures` itself; through the app the case allows one reading for each 250 ms that passed.
- `export-secrets.test.ts` is green (13): nothing to report about the `site_…` tables.

Used: `byteMemory` and the condition of `mayBeShown` (`pages.ts`), `WAITS_FOR_STAFF` (`store.ts`), `getTenantDb`, `siteImage`, `ownFileAt`. No package was added. No search for existing code: this is platform-specific (rule 14).

Skipped: none.

Screens owed: none by this step.

For the chain session:
- **TWS6 (picker):** a version it shows must be among the 20: the live one, the previous one, then the newest yes. The pictures of any other are 404s.
- **S08b:** `.` and `..` in a path are resolved before our code sees the request (`/_s/x/../i/…`), so it cannot refuse them. Whether the hosting network keeps such writings apart was not checked here.
- **S12:** a private link has no limit of requests; each one reads the database, and for a picture the store.
- **TWS1-F1** in `autobuild/FINDINGS.md` is repaired by this step; the file was not changed here.
- The review of the merge that the brief asks for (platform 4502, the region line in `serve.ts`, the line in `NEVER_REACTS`) is still owed.
