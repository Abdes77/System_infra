STATUS: DONE

# TWS11S06b · Pictures: hide, remove, make room, and count them as stored

Full local run on 052c6c193a (22:21 to 23:50 UTC, 29 December 2026, 4 CPUs, 0 tenants before, 6,399 after): exit 1 in 5,356 s; 147,072 tests passed, 2 failed: html.test.ts by time (repaired in this step) and packages/server/test/sites/door/review-order41.test.ts, a file of TWS18 (rules.test.ts adds a rule named `constructor` to a list both files share in one worker; passes by itself; reported).
GitHub's run on the draft pull request 293 (7da09908a4): cancelled by rule after more than 20 minutes of waiting for machines; 2 of 13 jobs had ended, green. It proves nothing.
Full local run on 861c59e908 (main 79c123d8e2; 02:16 to 03:41 UTC, 30 December 2026, 4 CPUs): exit 1 in 5,076 s; 148,484 tests passed, 1 failed: packages/ads-wire-google/test/media.test.ts, whose own helper overflows the stack on a large image (main's test, known; repaired by d4d0c906cd, taken in after this run).

Verify: exit 0 in 4830 s
(891960cfb1, main 79c123d8e2 inside; 30 December 2026, 4 CPUs, rebuilt database, 0 tenants before, 6421 after; 148532 passed | 89 skipped (148621))

The independent review was made before the last full run (30 December 2026, 03:45 to 04:45 UTC), so that this run covers its repairs: `TWS11S06b.review.md`. The coordinating session read its changes to `people.ts` and `person-names.ts` (they refuse more; the one place that lets more through is the list behind an illness word: "experience", "training", "class", so "her cancer experience" stays stored; for the next review of that file). It also put a wide clock back behind the counted work of `html.test.ts`.


Two builders worked on this step. The first built it (commit c46dc8ec6c; its notes are of 25 December 2026) and was cut off before the report. The second (30 December 2026) read the code against the brief, repaired the time test, added two cases and wrote this. What only the first ran is marked "first builder, 25 December"; it was not run again.

## The brief, item by item

Tests are in `packages/server/test/knowledge/` unless a path is given: "brand" is `brand-pictures.test.ts`, "pictures" is `pictures.test.ts`.

| Item | Done in | Proved by |
|---|---|---|
| 1 file row, export, quota | `storedChange`, `isStorageFull` of `brand-pictures.ts`; `lifecycle/export.ts` is main's again (no difference to `origin/main`), `storedPictureIds` is gone | brand "has one row that counts as stored bytes, also when the picture comes twice or fails", "is not made for a tenant with room for ..." (2); `export-delete.test.ts` "archives the pictures of the website once ..."; `export.test.ts` "writes each picture of the website once when a slice is cut off among them"; pictures "is given out by no reader of files ..." (new on 30 December) |
| 2 four states | `pictures.ts` (`GONE_COLUMNS`, `CLEARED_COLUMNS`), `knownId`; `isWithdrawn` is gone | brand "what a person hid or removed" (5 cases) |
| 3 making room | `droppedPicture`, `clearPicture`, `nextOf`, `isReadWhole` | brand "room for a new picture" (7 cases) |
| 4 removing the website | `dropWebsitePictures`, called by `removeSource` | brand "stays gone when the website is removed and ... is added" (2), "removing the website keeps the logo a person chose ..."; pictures "removing a website of many pictures ..." |
| 5 the clearing job | `clearPictures`, `jobs.ts` (queue `bulk`, feature `core`, also once a day) | pictures "the job that removes the files" (8 cases); `isolation-jobs/knowledge.ts` |
| 6 procedures | contract, `procedures/knowledge.ts`, isolation inputs, matrix | `test/procedures/knowledge-images.test.ts` (3); pictures "what a person sees and does" (7, with "lists at most 200 ...", new on 30 December); isolation suite; `matrix.test.ts` |
| 7 the logo | `chooseLogo`, `isShownLogo` | brand "the logo a person hid or removed" (3) |
| 8 alternative text | `altOf` in `packages/knowledge/src/profile/brand-pictures.ts` | `brand.test.ts` "keep no private detail of a person in the text alternative" (7) |
| 9 private facts in every category, union | `people.ts`, new `person-names.ts` | `people.test.ts` "a private fact in every category" |
| 10 restore and versions | one entry in `REMOVALS` of `restore/versions.ts` | `restore/record-version.test.ts` (tenant G; its search for deletes in the code) |
| 11 ids and states only | the `audit` and `events` of every change | pictures "writes one audit row and one event a change, with ids and states only", "removes what is gone ... says once that they are gone" |

No item is left out.

Storage count: a picture is one file of the workspace with one row of `file_objects`, counted once with its real size. A site (TWS1) keeps files of its own with ids of their own, so a picture used in both is two files, each counted once. A repeated or failed picture adds nothing (brand, "has one row that counts as stored bytes ..."). Nothing of TWS1's branch was called or copied.

**Lost jobs (item 5).** A daily run of `knowledge.pictures.clear` itself finds them, not `files.sweep`: every rule of that sweep asks for `kind = 'attachment'` and knows no knowledge table, and SQL on knowledge tables stands in the knowledge folder.

**Versions (item 10).** A change that clears a picture away deletes no row: it marks it (`object_key` `cleared`, version + 1, a hash of its own, so the same bytes can have a new row at once). Only the job deletes such rows, under one audit action that names the greatest version among them. So one entry in `REMOVALS` is true for every way a picture is cleared. `HARMLESS_KEYS` was not changed.

## Done when

- **The step's list** (`pnpm test packages/knowledge packages/server/test/knowledge ... packages/server-admin/test/restore`, as in the brief), 30 December: exit 0 in 1,058 s, 310 files, 9,745 passed, 0 failed. `pnpm check:contract`: exit 0.
- **`storage_bytes`**: brand "has one row that counts as stored bytes ...", measured with `measureTenantUsage`, the sweep's own function: up by the exact size, unchanged when hidden, down by it after a removed one's job.
- **Export**: `export-delete.test.ts` "archives the pictures of the website once with their bytes, hidden ones too, none that is gone", with the planted row whose `object_key` names another tenant's object: nothing of it is in the archive.
- **The table of item 2**: brand "stays so when the website is read again, also with the same bytes at another address" and "stays gone when the website is removed and ..." (the same website, another one).
- **Room**: brand "comes from the one that the site dropped, and from no other", "is not made while the site shows them all: nothing is asked for", "is not made for a page that only failed, nor before the reading is whole", "never more than 60 beside a person who shows a hidden one again".
- **The job**: pictures "cut off after the object and before the row ...", "two runs at once end as one", "a store that fails at one keeps its rows ...", "runs also when the plan has no knowledge feature any more", "takes nothing of another tenant, whatever its event names".
- **The tenant's deletion**: `packages/server-admin/test/lifecycle/delete.test.ts` "leaves no object of a picture of the website, whatever its state".
- **Item 9**: `people.test.ts`, 562 passed. "Red before the change": 62 cases red with the old rule (first builder, 25 December). 25 old rows ("refuses %s in a fact of the team") also said that the same text under `other` stays; the ruling contradicts that, so they now expect a refusal, but for three texts that name nobody by form.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`, 30 December, after the last change of code: exit 0 each.

## The time test of `html.test.ts`

"Reads 2 MiB of end tags of paragraphs, deep down in under 1,000 ms" took 1,044 ms in the full run. All six cases with a clock there are now judged by counted work (`tools/test/work.ts`: own code, matching, built-in methods, memory) at 131,072 and 524,288 characters. A character of the larger page may cost at most 1.02 times one of the smaller (memory 1.25 and 2 bytes for its sampling), and at most a bound of the case's own, about a quarter over today. No clock is left in the file; the case's time limit of 30 s was not changed (the longest took about 4 s).

- **Needless work found and repaired:** `isHidden` (`packages/knowledge/src/html.ts`) read and matched a style for each element that has none. End tags deep down now take 4.9 instead of 7.7 matching steps a character, list entries 1.3 instead of 3.5. What is given is the same (content hashes unchanged). Most of the work of that case is htmlparser2 searching and moving 505 open elements at each tag; that is linear in the page.
- **Smaller than before: the pages.** They were 2 MiB, now at most 512 KiB, since counting 2 MiB took up to 14 s a case. Both sizes are past every limit `extractPage` has. A part that takes the square of the page could at 2 MiB be about as much as the rest (a ninth of it where a character costs the same at both sizes).
- **Not counted:** `URL`, `JSON.parse`, `decodeURIComponent` (each once over one link or block), and loops of htmlparser2 that call no method of a string or an array.

Planted faults in `html.ts` and `text.ts`, 30 December, each red and taken out again (checksums the same after it):

| Case | Fault | Red by |
|---|---|---|
| blanks | title not cut before it is cleaned; title copied again from every 1,024th place | bound (matching 1.53 of 1); growth (built-in 19.7 of 8.2) |
| open elements | no stop at 512; stop without `pause` | more than 131 million steps, both |
| end tags | open elements searched at each tag; text parts copied at each line | bound (code 3,963 of 510); too many steps |
| list entries | text made compact every 256 characters without end; parts copied at each line | too many steps, both |
| short lines | lines copied from each line on | too many steps |
| phone links | no limit of 2,000; all links kept and searched | bound (code 238 of 165); growth (built-in 731 of 191) |
| four cases | the `isHidden` repair taken out | bound (matching) |

A first form of one fault stayed green: made compact every 256 characters, but still stopping at `maxChars`. That is no quadratic step (at most 12,000 characters are gathered), so the fault was wrong, not the test.

**`people.test.ts` keeps its clock and its entry in `KEEP_ISOLATED_FILES`.** The method does not serve: tried with eight of its texts, the counter refused each one, because the patterns of `people.ts` look at more than one character ahead and behind and repeat a group by its number. Teaching the counter that changes a tool of other tracks. The brief also says that the 5 ms limit stays. In a process of its own it is green (562 passed, three times on 30 December; about 1.3 ms a fact by the merge report of 29 December). Seven more test files of `packages/knowledge` read processor time (`text`, `merge`, `sitemap`, `details`, `brand`, `personal-number`, `hours`); they were green and were not looked at further.

## Planted faults in the pictures

30 December, six, all red, taken out again: the list without its limit; the kind given out like a logo; "dropped" without asking the pages (7 cases red); hidden ones counted for the 60 (4); the job not asking whether a picture names the file (2); showing again without a free place (2). The first builder planted 12 in `pictures.ts` on 25 December, all red by its notes, which do not list them.

Readers of `file_objects`, read on 30 December: those that give out or list a file by its id ask for a kind of their own, but for the website chat (`inbox/widget/service.ts`, `attachmentOf`), which takes only an id among the uploads the visitor's own session started. No reader gives out a picture. The readers of `knowledge_images` outside this step (`profile.ts`, `read.ts`) were not changed.

## Not found by the rule for people (item 9)

A name in small letters; one word alone beside a telephone number, address or mail ("Anna, 070-..." reads like "Lund, 046-..."); a name in a script without capitals unless a title stands before it; a name whose words are on the lists of trades, places and things. Refused although harmless: see TWS11-S07b-10.

Reused: `storageLeft` and `tenantAllowance` (quota), `signDownload` of the object store, `lockActiveItems`, `commitChange`, `defineSchedule`, `personalFact` for the alternative text, `tools/test/work.ts`. Nothing generic was written, so no package was searched for.

Deviations:
- No `Verify:` line, as said above.
- The daily rule for lost files is a schedule of the job itself (item 5 left the choice).
- "Cleared away" is "no row" only once the job has run; until then a hidden row marked `cleared`, which no list, count or reader takes for a picture.
- The test of S06's rule that a reading shows hidden pictures again went with that rule, as item 2 says.
- `vitest.config.ts` got two lines of comment and `docs/DECISIONS.md` two lines, outside "Owns".

Skipped: none; no live check belongs to this step.

Screens owed: none; `TWS11S10f` builds the screen on `knowledge.images.*`.

## Attempt 1 at the gate

The first gate (30 December 2026, 06:03 UTC) failed without judging the work: its guard was armed on 25 December, before four merges of main, and took the 29 briefs of this track for changed. `git diff` of the commit of issue against HEAD shows the plan and these briefs unchanged; the protected files that differ from main (`extract.ts`, `restore.ts`) are the join with main that the independent review read. The briefs were restored from the commit, the step was issued again, nothing was built anew. Lesson: merge main between two steps only.
