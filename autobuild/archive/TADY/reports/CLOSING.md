# Closing of track TADY: readings and two repairs (30 December 2026)

- Full `pnpm verify` on 5eb2ef88f8 (main 287ac68c80 in it): exit 1 in 5,939 s; 151,963 passed, 92 skipped, 1 failed:
  `packages/ads-wire-google/test/media.test.ts` (stack overflow in main's `test/fields.ts:50`, orders 1040 to 1053).
  Alone it passed, 24 of 24. The run counts as red.
- `pnpm test:e2e` on the same head: 251 passed.
- KAD15 broke off twice. First: the sign-in rate limit answered the webhook 429, because the tool's events named no
  address (TADY-F8). The tool now gives each event an address of its own. Then: `readInvoiceFacts` threw when a draft
  was deleted between reading it and listing its payments. No money was touched; the job failed for that invoice and
  read it again later. Repaired in `sync.ts`, with a test that failed on the old code.
- Independent review of both (by an agent that did not do the work): sound; three small remarks, all taken: only a
  draft counts as gone, a test for the opposite case, and the 150 days in TADY-F8.
- After the repair: tests of `packages/server/test/advertising/funds` 1,616 passed; typecheck, lint, check exit 0.

| Reading | Value | Target | Code measured |
| --- | --- | --- | --- |
| K1 | 0 leaks in 4,690 cases | 0 | 5eb2ef88f8, before the repair |
| K2 | 24,545 of 24,545 | 100% | the same |
| K4 | 0 failed of 5,109; 0 jobs lost or run twice | 0 | the same |
| K6 | p95 81.9 ms; first load 348.3 kB | 150 ms; 350 kB | the same |
| KAD16 | 0 minor units, 1,000 tenants | 0 | with the tool's addresses, before the repair of `sync.ts` |
| KAD15 | 0 of 10,000 tenant months | 0 | 8d21270143, after the repair |
| K1 on the joined tree | 0 leaks in 4,896 cases | 0 | c17328eaf4 (main 5656e4d24a joined) |
| KAD15 on the joined tree | 0 of 10,000 tenant months | 0 | the same |
| KAD16 on the joined tree | 0 minor units, 1,000 tenants | 0 | the same |
| First load on the joined tree | 340.61 kB | 350 kB | the same |

`tools/test/count.mjs --compare` on 5eb2ef88f8 exited 1: ten titles of the baseline were not found. Each was looked
into on 30 December, on the tree joined with main 5656e4d24a; no test is gone.

| File | Old title | What became of it |
| --- | --- | --- |
| api-contract-admin/test/contract.test.ts | has the groups staff, ... | ours: the list names `advertisingFunds` too (main added `automations`) |
| db/test/tenant-tables.test.ts | ... 74 keep in all ... | ours and main's: 80 keep in all |
| db/test/tenant-tables.test.ts | has 65 restore, 69 keep, ... | ours and main's: 65 restore, 75 keep |
| server/test/connectors/ads-connectors.test.ts | has the eight feature keys ... | ours: has the nine feature keys ... |
| blocks/test/board/definition.test.ts | migrates a stored version 1 node by validating it | main dbf4d40982 (TUI05S12b): QU05.40: is version 2 and opens what version 1 stored, unchanged |
| blocks/test/fields/org-unit.test.tsx | FieldValue shows the id, left to right, ... | main bb608ad6e3 (TUI02S04b): FieldValue says that units are switched off, never the id, ... |
| blocks/test/fields/org-unit.test.tsx | FieldInput is a plain text input ... | main bb608ad6e3: FieldInput is read-only with the same words and reports no change |
| runtime/test/views.test.ts | ... records.totals query, without thenBy | main 1cf1e21e14 (TUI05S16): ... with both groupings; and: sends thenBy only beside groupBy, and never in a list |
| server/test/assistant/screens.test.ts | refuses a page variable and leaves the ids of tabs to the server | main f9a35d8009 (TUI09S06a): two cases, "refuses a page variable, a delete button and the feature of a tab, and nothing else" and "leaves the ids of tabs to the server" |
| server/test/assistant/screens.test.ts | ... every case but the five cross-checks | main 5b1382a361 (TUI05S12): ... but the six cross-checks |

Compared once more with the baseline main holds now (taken at 4117a99956, older than main itself), for the 1,959 files
of the packages this track changed. The titles that differ besides those above, all of them main's own changes:

- `server/test/isolation/procedures*.test.ts`: the same cases, now in another of the numbered files.
- `server/test/isolation/cross-cutting.test.ts`: signin 11 and 12 name the first and last procedure of each part; new procedures move the bounds.
- `admin/test/page-data.test.tsx` (d833ff7c86): each case is one test per page now; `admin/test/overview-refusals.test.tsx` (93286a7dd0): one test per reason.
- `admin/src/views/shell.test.tsx` (2b4931b4fb): "Plans, Billing policies and Design".
- `api-contract/test/contract.test.ts` (35cf2c83a5): the list goes on with the automation keys.
- `config/test/fair-use.test.ts` (549c63100b): twenty-two keys instead of nineteen.
- `server-admin/test/coverage.test.ts` (2f232be8ad): "the write side and the automations"; `fleet/permissions.test.ts` (83d2dccbe7): three writes instead of two.
- `server/test/billing/webhooks.test.ts` (2ee65a0e62, 93286a7dd0): "an invoice that is owed holds the clock from whichever page of the list it is on"; "changes no clock, owed or paid".
- `server/test/isolation/portal.test.ts` (4adce118de): with `portalLinks`; `server/test/portal/quota.test.ts` (2d1c7d6128): links are counted; `server/test/signup/signup-code.test.ts` (7069b52a8b): "the address the nearest proxy wrote".

No new baseline was written (order 1097).

## Hand-over, 30 December 2026, 09:05 UTC

Joined with main 5656e4d24a and checked as above; pushed only to save it, without a run. Next: bundle 14 lands in main,
merge that main (webhook limit, billing sweep), repeat the webhook and funds tests, K1 `--gate`, KAD15 and KAD16
(never the last two at once), then one push whose last commit does not carry the skip mark.

## Joined with main c504fa1d67 (bundle 14), 30 December 2026

Measured on c418000f04, the same content as the merge 2b1e5958f0: K1 0 leaks in 4,896 cases; KAD15 0 of 10,000 tenant
months; KAD16 0 minor units, 1,000 tenants. Typecheck, lint, check and both `--reviewed` checks exit 0. Tests of the
webhook, the money, restore, lifecycle and the fleet: 7,290 passed, 1 failed (`fleet/alert-rules.test.ts`: rows left by
earlier runs, finding TADY-F10; green after they were removed).
