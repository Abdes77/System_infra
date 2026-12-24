# Independent review: chain C's bundle 1 (head 5435fd911, base main 60cd040ec)

## Verdict

**MUST: none. SHOULD: none. Four NOTES.** The three merges lost, doubled and misplaced nothing, and the three changes and pull request 184 work together. The bundle can go to its gate; I did not run that gate (`pnpm verify`, e2e, kpi).

Why the joins are right:
- The bundle changes exactly the 61 files the three pull requests change. Outside the files both sides changed, every file is byte for byte the one of the reviewed head (de673ec30, cc2f8d439, 26a3e26ae). This includes all of packages/tax, stripe-decimals.ts, tax-provider-stripe.ts, tools/checks/json-types.mjs and tools/checks/index.json.
- In all three merges I compared the count of every line with "base + what each side changed". The only difference is the count line of docs/OPEN_QUESTIONS.md, rewritten on purpose.
- Remerging each one (`git show --remerge-diff`) shows that only conflict blocks were edited by hand: FINDINGS, BUILD_REPORT, DECISIONS and OPEN_QUESTIONS. No conflict marker is left, and there is no new doubled long line or doubled heading.

NOTES
1. docs/DECISIONS.md, section "Chain C's bundle 1", first point: "no line of main is gone except the one below" is true for the merging, not for the diff against main. The pull requests' own edits replace 10 lines of main in docs/ARCHITECTURE.md and 4 in packages/db/src/platform-api.ts (`git diff 60cd040ec HEAD -- <file> | grep '^-[^-]'`). All 14 are intended and match the reviewed heads. Better wording: "no line of main is gone that one of the three did not change itself, except the one below".
2. No check I ran notices a lost docs line or a wrong count of open questions. Plants f1 to f3 leave `pnpm check` at exit 0. For these files the line comparison above is the only proof.
3. tools/checks/index.json:35 (weakness of the check runner, not of the bundle): with `"json-types"` taken out of the index, `pnpm check` and all 527 tests of tools/checks/test stay green, so a merge that lost this line would switch the check off without a word. The line is there now. Worth a finding: compare the index with the files.
4. packages/db/test/migrate/online.test.ts:130, "loads the step files of packages/db/online in order", ran over its 5 s limit once (5,525 ms), in my first run, while my own `pnpm check` and another session's database run were loading the machine. It passed in the four later runs (three alone, one in the large group). Neither the test nor the step files are changed by the bundle; I read it as load, not as a fault of the join.

## The claims of the section "Chain C's bundle 1"

| Claim | Result |
|---|---|
| Three merges from main 60cd040ec, every commit kept | true (`git log --first-parent`) |
| Conflicts in four files, both sides kept | true (remerge diff) |
| T15P's four lines stand in the list they were written in | true: DECISIONS.md:9992 to 9995, under "Final build, repairs 6", as in cc2f8d439 |
| No line of main gone except the one below | true for the merging; see note 1 |
| Main's D12 stands | true: OPEN_QUESTIONS.md:22 is the text of 24 December, and it is there once |
| 48 in main, 38 in 200, 39 in 201; now 50 | true: 48 and 50 counted from the entries, 38 and 39 read from their count lines. C10, D10, C14, D12, C15-1 (5) + C44 (6) + C19 to C25 (7) + C45 (8) + C47 (6) + C50 (4) + C58 (1) + C48 (6) + C54 (6) + C15T-1 (1) = 50 |
| `servicePlace` does not reach the driver; nothing in packages/server imports @erp/tax | true by search; `TaxCalcRequest` has no such member |
| 184 brings no `postgres(` call and one JSON parameter, stored the same before and after 211 | true. In plant a1 (platform pool on the driver's old encoding) the advertising manager suites stay green |

## Callers

- **Connections.** Every `postgres(` call outside tests has `JSON_TYPES` or is in a file on the check's list. 184 opens no new kind of connection: its database code uses `platformApi` and `authDb`, both on the platform pool, which json-encoding.test.ts holds for all three roles. Its staff SQL sends texts, ids and dates, no JSON.
- **Tax.** `determineTax` is called only by packages/tax/src/sale.ts and by tests; `determineSaleTax` only by tests. Neither packages/tax nor packages/country-packs changed on main after 201's base.
- **Stripe Tax driver.** Nothing sent to Stripe changes through the join: the driver is the reviewed file. 184's new `maxRequestBytes` is optional and the driver does not set it, so its request limit stays 262,144 bytes.

## Plants (each alone, each put back, `git status` clean after each)

| Plant | What went red | Cases |
|---|---|---|
| a1 platform pool without `types: JSON_TYPES` (platform-api.ts) | check json-types; db json-encoding, server-admin json-encoding | check exit 1; 10 of 162 (json-write-readback and the 184 suites stay green) |
| a2 an untyped connection of its own in 184's advertising/transport/managers.ts | checks json-types and db-access | both exit 1 |
| b1 calculation line amount sent raw | tax-provider-stripe-decimals | 24 of 469 |
| b2 total tax read raw | the same file | 17 of 469 |
| b3 reversal tax sent raw | the same file | 14 of 469 |
| c1 rule 4: every service taxed at the customer (the old behaviour) | packages/tax and country-packs, 5 files | 21 of 9,514 |
| c2 sale.ts does not pass `servicePlace` on | packages/tax, country-packs, 4 files (typecheck stays green) | 31 of 9,514 |
| c3 sale.ts drops the warnings | the same suites, 4 files (typecheck stays green) | 62 of 9,514 |
| d1 main's `'ADS_MANAGER_INPUT'` line dropped (platform-api.ts) | ads-managers.test.ts (typecheck stays green) | 2 of 195 |
| d2 184's box encoded twice | ads-managers and one more advertising file | 45 of 195 |
| d3 184's box sent as an object, not a text | ads-managers.test.ts (typecheck stays green) | 1 of 195 |
| d4 184's `checkRequestedAt` line dropped (platform-api.ts) | typecheck of @erp/db | TS2322 |
| d5 main's finder-canary export dropped (adapters/index.ts) | typecheck of @erp/admin | TS2305 |
| e1 plan description read without tolerance for old rows | self-service.test.ts | 1 of 24 |
| e2 trial limits read without it | server-admin json-encoding | 1 of 47 |
| e3 fast-check out of packages/tax/package.json | `pnpm install --frozen-lockfile` | refused |
| f1 main's line TADH-F8 out of FINDINGS.md | **nothing** (`pnpm check` exit 0) | - |
| f2 "Fifty" back to "Forty-nine" | **nothing** (`pnpm check` exit 0) | - |
| f3 184's line on `connected.ts` out of ARCHITECTURE.md | **nothing** (`pnpm check` exit 0) | - |
| f4 `json-types` out of tools/checks/index.json | **nothing** (`pnpm check` exit 0, tools/checks/test 527 passed) | - |

## Frozen contracts, migrations, limits, gates, tables

`git diff --name-status 60cd040ec...HEAD` gives 61 files: 20 added, 41 changed, none deleted or renamed.
- No file in test/contract, no migration or other .sql file, no schema file, no kpi, limit, verify or e2e file. No table for the product: the only `create table` is in the test helper packages/db/test/json-table.ts, in a scratch database.
- The one gate change is an addition: the check `json-types` (index.json and package.json).
- packages/db/src/migrate.ts changes only the types of the connection.

## Proved by running

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile` | exit 0 |
| `vitest run packages/tax packages/country-packs` | 40 files, 9,514 passed |
| The requested database suites, first run: db json-encoding, online, ads-managers, ads-pace; server json-write-readback, 6 sign-in files, self-service, all adapters, all advertising, ads-connectors; server-admin json-encoding, advertising, ads-rules; tools json-types | 56 files, 2,357 passed, **1 failed** (note 4), exit 1 |
| online.test.ts alone, three times | 10 of 10 each time |
| The same suites again with packages/purchasing and packages/einvoice | 84 files, 3,464 passed, 0 failed, 0 skipped |
| tools/test (vitest-projects, ads-manager-key, ads-manager-sign-in), tools/seed/platform, tools/checks/test, db platform and snapshot suites | 37 files, 963 passed |
| `node tools/checks/json-types.mjs` | ok, 42 files of 2,374 read |
| `node tools/checks/frozen.mjs --reviewed` | ok, 54 frozen files |
| `node tools/checks/e2e-gate.mjs --reviewed` | ok, 0 exceptions |
| `pnpm check` | exit 0, selftest 217 fixtures of 41 checks |
| typecheck of tax, country-packs, db, server, server-admin, einvoice, purchasing | exit 0 |
| `node tools/checks/report.mjs` | fails; same output with main's BUILD_REPORT.md in place, so not from the bundle (known as TADH-F9) |

## Only read

- The three diffs at their seams with main, 184's database code and migration 4101's store function, and 184's change in packages/egress.
- The allow list of json-types.mjs: I did not run the listed tools (backup, standby, kpi).

## Not checked

- `pnpm verify`, `pnpm test:e2e` and the kpi suites (forbidden here), lint, typecheck of every package, and the suites I did not name.
- The real Stripe and the hosted databases.
- Whether the law and the Stripe facts behind 200 and 201 are right: that was the subject of their own reviews.
- That order 440 was recorded in those words.

The worktree /home/user/review-bundle-1 is clean at 5435fd911. Nothing was committed or pushed, no database was dropped by hand, and no process of mine is left running.
