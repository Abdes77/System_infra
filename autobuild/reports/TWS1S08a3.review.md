# Review of TWS1S08a3 "Rulings: style after a release, robots.txt, fixed picture widths"

One comment corrected, no behaviour changed. No MUST. One gap in the aim of ruling 3 is left open for the chain session (finding 1).

The full `pnpm verify` was not run by me: order 1007 of the coordination board says a reviewer never does. Main is merged right after this review and the session runs the full verify on that tree. What I ran instead is listed below.

## Problems found

1. **A query string gets round the four reads (low to medium; code left as it is, comment corrected).** The step's outcome says a stranger can cause four reads of the object store for a picture. That holds for the widths only. `siteImage` keeps nothing and the picture route ignores the query. Tried: `/_s/i/<id>/480.webp?x=0` to `?x=24` gave 25 answers and 25 reads. That the hosting network keeps each query apart is my understanding of it, not tested here. The 1,916 refused widths do ask neither the store nor the database.
   - Changed: the comment on `siteImage` in `packages/server/src/sites/images.ts` said "a stranger can cause no more reads of a picture than there are widths". It now says that a made-up width costs nothing and that each call for a width of the list reads the object.
   - Not changed: the behaviour. Refusing a query, a limit per address or a short memory is a choice the ruling and the brief do not make. See "For the chain session:".
2. **Two sentences of `docs/ARCHITECTURE.md` are out of date (low; not changed).** Lines 10091 and 10139, TWS7's section, say any width from 1 to 1,920 is answered with the nearest file. The comment in `packages/site/src/part.ts` that the builder reported says the same. They are another track's words, and `part.ts` is frozen here.

## The points the brief names for the reviewer

- **An address on a page that does not answer:** none found. `pictureWidths` followed by `pictureAddress` was run for every claimed width from -3 to 2,100 and for 0.4, 480.5, 1919.9, NaN and 1e12: always a width of the list. For the whole numbers I also checked that no candidate comes twice. The builder's test follows the addresses on public pages and in the preview, and it is red when the preview alone names the raw width.
- **The style of a version that may not be shown:** not reachable with an old hash. `designOf` asks for the yes before the hash is looked at.
- **An answer below `/_s/preview/` without both headers:** none. I tried 35 spellings of the address (encoded letters, `%2F`, doubled slashes, `..`, backslashes, broken escapes, `%00`, other case, a language in front) with `GET`, `HEAD`, `POST`, `OPTIONS` and `PROPFIND`. Every answer that is not a 404 has both headers. The only answers without them are the plain 404s of addresses that are not below that path, for example `/_s/preview%2F<token>` and `//_s/preview/<token>`. No header held the token.
- **Old expectations loosened beyond the list:** none. I compared the test diff with the brief's list; each changed expectation is on it.

## Planted faults

Eleven, one at a time, each taken out again. Ten were red in the step's own tests:

- the style of an old hash kept like a page;
- the next width skipping an equal one;
- the preview naming the raw width;
- the width checked only after the database;
- an old hash that skips the yes;
- `Disallow` before `Allow`;
- robots.txt without `/_s/i/`;
- the preview's style for any hash;
- the private headers missing on a 5xx;
- the site left out of both queries behind the style.

One stayed green: the site left out of `designOf` alone. It changes nothing, because `mayBeShown` asks for the site first; with both left out the test is red.

## The merges 428274813 and 8c74dbd5c

**Result: nothing of either side is lost.**

- By script, for both merges, every file only one side changed equals that side. There are two exceptions in 8c74dbd5c, both named in TWS1-merge-3.md: `packages/site/src/client/ticket.ts` (the word `void` and its comment) and `packages/server/test/sites/door-touch.test.ts` (import and head comment).
- For files both sides changed, I looked for each side's new lines in the result. The missing ones are titles and sums counted again, comments that name keys of both sides, a comma, contract hashes, the rewritten contract line of `docs/DECISIONS.md`, two comments in `export-delete.test.ts`, and TWS18's own plan and state. No conflict marker is left in what I read of the merges done again with git.
- `platform-api.ts`: main's four `intake_profile_*` functions and three error codes are there and go through `rows`, so they have the process's limit.
- `tenant-db.ts`: main's `waiting` and `markHeldUp` stand around the same statement as in main; the shared pool of S03b does not touch that part.
- `cron.ts`: main's jobs plus `doorCleanJob()` and the website rules of `domainRecheckJob`; `fxFetchJob` is still last.
- `lifecycle/delete.ts`, `lifecycle/export.ts`, `restore/outside.ts`: main's text plus our lines for `site_domains`. Main's `leaveShelf` is whole and stands before the tenant's row is deleted. `restore/swap.ts`, `stage.ts` and `versions.ts` are main's.
- The step itself changed none of these files.
- The sentence that old private links are gone after a restore is still untrue. It is finding TWS1-F2, given to TWS1S12.

## What was run

`erp_test` was dropped, set up again, migrated and vacuumed first.

- `packages/server/test/sites`, `packages/server/test/isolation`, `packages/site` on the step as committed: 150 files, 5,910 tests passed.
- After my change: the same three with `packages/db/test` and the folders restore, lifecycle and export-delete of `packages/server-admin/test`: 359 files, 10,587 tests passed.
- After my change: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The planted faults, against the five test files of the step (the double one against `routes.test.ts` only).
- A test file of my own for the query, the spellings and the widths; removed again.

The timing comparison in `door/review-order41.test.ts` was green in both runs.

## What was only read

The step's diff, its callers (`routes.ts`, `preview-pages.ts`, `serve.ts`, `app.ts`, `headers.ts`, `Picture` in `kit.tsx`), and the merge diffs of the files named above. Not run: the full verify, `test:e2e`, `test:a11y`, every `kpi:` command.

## Files

- Changed by me: `packages/server/src/sites/images.ts` (comment only). No test was added, because no behaviour changed.
- Paths the builder was not allowed to change: untouched by the step and by me.
- Frozen contract files: the step changed none.
- `THIRD_PARTY.md`: nothing was copied, no row is needed.

## For the chain session:

- **Finding 1 needs a decision.** To repeat: ask for `/_s/i/<id>/480.webp?x=<n>` with a new `n` each time and count the reads of the store. The smallest repair is the plain 404 for a picture address with a query, since no page names one; it does not stop somebody who asks after the 60 s. TWS1S08c works on this route next and could take it.
- **TWS7, or the step that writes this track's documents:** lines 10091 and 10139 of `docs/ARCHITECTURE.md`, together with the comment in `packages/site/src/part.ts`.
