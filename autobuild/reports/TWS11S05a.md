STATUS: DONE

# TWS11S05a · Facts from other sources, and migrations 4545 to 4548

Verify: exit 0 in 2160 s

## The full runs

Four, of which the last is the proof. It ran after the last change to code, `docs/DECISIONS.md` and `autobuild/FINDINGS.md`, with nothing beside it.

1. 2,501 s, exit 1, database not fresh. Only failure: `tools/kpi/test/kpi.test.ts`, `beforeAll` of 'runSuite' (10 s hook limit). Alone: 22 of 22. Finding TWS11-S05a-3.
2. 2,490 s, exit 1, database not fresh. Two failures outside the track, neither a time limit; alone 19 of 19. Finding TWS11-S05a-4:
   - `packages/db/test/registry/sealed-path.test.ts`, case 5b: the run crossed midnight UTC, so one more daily part of `tenant.outbox_v2` was due than global setup had made.
   - `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has": another test file added a plan in between.
3. 2,199 s, exit 1, database rebuilt; started by the coordinator. Only failure: this track's own `packages/knowledge/test/profile/sitemap.test.ts`, "ends in time for attributes" (219.6 not below 171.4). Repaired, see "The time test". Finding TWS11-S05a-5.
4. 2,160 s, exit 0, database rebuilt just before (375 MB to 26 MB). `Test Files 1924 passed | 27 skipped (1951)`, `Tests 78670 passed | 50 skipped (78720)`; typecheck, lint and check ok.

Logs: `.tmp/TWS11S05a-verify-1.log` to `-3.log`, and `.tmp/TWS11S05a-verify.log` for the fourth.

## The time test

The clock of `sitemap.test.ts` also ran while the test built its own input. The coordinator measured the reader at 11, 22 and 25 ms for 1, 2 and 4 MiB (it stops at 2 MiB), and the building of the text at 11, 28 and 91 ms. Now each case has a function that builds and one that reads; the inputs are built as one flat string before the clock starts, and only `readSitemap` or `sitemapsToAsk` is timed. The 11 cases, their sizes, best of three, both limits of 500 ms, the 20 ms threshold and the factor 3 are as before.

It still bites. Two temporary quadratic steps in `packages/knowledge/src/profile/sitemap.ts`, one after the other, each removed again:

- a search from every 128th character to the end of the text: "ends in time for lines" red by the factor, `expected 286.307 to be less than 263.976`;
- a search through all names so far at each attribute: "ends in time for attributes" red by the limit, `expected 56792.665 to be less than 500`.

The other cases stayed green in both. Most of them have little or no doubling to compare, since the reader stops at 2 MiB, at 50,000 elements or lines, or at 512 KiB of a robots.txt: for them the 500 ms limit is what bites. That was so before.

`git diff -- packages/knowledge/src` is empty. The file alone: 113 of 113, four times.

## Done when

- **`Verify:` line**: above.
- **`pnpm db:migrate && pnpm db:migrate`**: the first applied 4545 to 4548 to `erp_dev`, the second `ok, 0 file(s) applied`; run again at the end, both `ok, 0 file(s) applied`. They are also applied to the test databases (`erp_test`, `erp_multi_a`, `erp_multi_b`, `erp_moved_tenant`).
- **`pnpm check:migrations`**: `migrations ok: 177 migration files`.
- **K4's rule**: every new column is null without a default. The rows of `tenant-rows.ts` for sources and facts and the inserts of `extract.test.ts` and `extract-gate.test.ts` name no new column and are still taken. This is shown by those inserts, not by running the older app.
- **`pnpm test packages/server/test/knowledge packages/server/test/isolation packages/db/test`**: run by itself after the second full run, and part of the green fourth: `Test Files 218 passed (218)`, `Tests 7031 passed (7031)`, exit 0, 472 s.
  The cases of `extract-origin.test.ts` (51 when last counted alone): an old payload; 18 refused payloads; a public fact (origin, `taken_at`, limit 40); which origin gives way to which, for all three page origins; a file fact with file, page and `internal`; `internal` never sent at `off`, `public` and the default, sent at `all`; an internal fact stays internal after a public page; a public one becomes internal, also word for word; a revived fact, word for word and in other words, within both limits; F-34 with a person's edit and archive on a public page.
  `knowledge-tables.test.ts` covers the new checks, their validation and both indexes.
- **`git diff --numstat`**: `extract.ts` 90 added, 35 removed (the limits are 90 and 35).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, run after the repair of the time test and again inside the fourth full run. Tests are not in the server package's typecheck, so the existing test helpers without the four fields stay as they are.

## For the reviewer

- **An older event** without the four fields is read as `website`, `public`, null, null.
- **Internal to public**: the update keeps `internal` in SQL, on the row's newest version. An edited fact is protected by `edited_by is null` in the same statement.
- **What is not covered**: when a file that was public becomes internal, an older `public` event still queued with the same `content_hash` can add new public facts, and older public facts worded under another title stay public. A tenant restore can also undo the narrowing. No page of this track is internal; written for TWS16 as TWS11-S05a-2.
- An event of origin `file` without an `audience` counts as public, as the brief's rule for missing fields says. TWS16 must always send it.

For the chain session: TWS5 (S12 to S16) please place facts of origin `public` after `website` in `read.ts` and `rank.ts` (`byDisplayOrder`, `rankFacts`); now they stand before what the own website says (TWS11-S05a-1).

Findings: TWS11-S05a-1 to -5 in `autobuild/FINDINGS.md`. Decisions: six lines in `docs/DECISIONS.md`.

Reused: `readAiSends` of `may-leave.ts`, `markPage`, the limits and lock of `items.ts`, the migration patterns 4540, 4543 and 0952. Nothing generic to search for; no new dependency, no copied file.

Deviations:
- `packages/knowledge/test/profile/sitemap.test.ts` is outside this step's "Owns". Its time test was changed on the coordinator's word, because it timed the building of its own input (see "The time test"). Please check that no case, size or limit became looser.
- A fact counts as `unchanged` only when file and page are also the same and its audience need not become stricter. Otherwise a page that is internal now would leave its public fact public when no word changed.
- The internal check stands after the page row is read, not directly after `changedPageOf`: a page that is gone or superseded ends without a mark. It is still before any model call or count.
- `tenant-rows.ts`: only the crawled page's row names new columns; sources and facts stay without them, as rows of the older app.

Skipped: none.

Screens owed: none
