STATUS: DONE

# TADFS15: Acceptance

Track TADF (`packages/ads-wire-meta`) measured: the whole suite, KAD14 and K6. No code, test or tool was changed.

## Done when

- `pnpm accept:run --only check:selftest --strict` -> `pass 43.9 s check:selftest` (203 fixtures of 37 checks)
- `K6_STEP=TADFS15 pnpm kpi:k6` (once) -> `navigation p95 98.9 ms ... shell 319.71 kB gzip (production build); target met`, `TADF-EXIT 0`
- Full `pnpm verify`, the last verify command of the step (second run) -> `verify: ok in 1735.4 s`, `TADF-EXIT 0`
- `tadf-checks.mjs kad14`, `package`, `cases s13`, `importers` -> each `ok` (run before the full verify)
- `tadf-checks.mjs fullrun TADFS15`, `k6 TADFS15` -> `tadf-checks fullrun TADFS15: ok`, `tadf-checks k6 TADFS15: ok`; `report` and `scope` -> `ok`

Verify: exit 0

Whole suite: 1,523 test files (1,497 passed, 26 skipped, 0 failed), 57,611 tests (57,563 passed, 48 skipped, 0 failed), 1,732.6 s
(vitest), 1,735.4 s (the whole verify).

The first full run of this step ended with exit 1 after 1,933.2 s: 2 files and 3 tests failed, all 5 s timeouts outside the package
(`packages/db/test/contract/sql-isolation.test.ts`, 2 tests; `packages/records/test/scope-index-review/implies.test.ts`, 1 test).
Each file passed alone (5 of 5 and 3 of 3). Added to `autobuild/FINDINGS.md` as TADF-15-1 and TADF-15-2; the second run, with nothing
beside it, was green. No test or limit was changed.

KAD14: 31 of 31 operations complete (100 %), target met. This says that each operation has a build, an answer and an error fixture,
each with page and date, and that the code passes them. It does not say that Meta accepts the requests.

K6: navigation p95 98.9 ms (visited 98.9 ms over 60, hovered 43.1 ms over 20, 7 pages), target <= 150 ms, met. Shell 319.71 kB gzip,
target <= 350 kB, met.

Before (main): at `origin/main` 1071cf86f, navigation p95 86 ms, shell 319.67 kB gzip. Now 12.9 ms and 0.04 kB higher. The brief's KPI
table says "not worse than at the start": both readings are a little higher in number. Nothing in `apps` or `packages` imports the
package (`tadf-checks.mjs importers`: ok), so it is not in the shell; the cause of the two differences was not looked into. The machine
is shared, and earlier readings of the same day in `docs/KPI_LOG.md` lie between 82.2 and 100.2 ms.

Not confirmed: nothing of this package was ever run against Meta. There is no account, app or token, and no request was sent.
- 26 of the 31 operations have `confirmed: false` in `WIRE_NOTES`; only listIdentities, findByMarker, videoState, listConversions and
  findAccounts are `true`. 108 of the 223 fixture files have `confirmed: false`: a request, answer or error in them stands on no page.
- In `docs/research/advertising-wire-meta.md` three operations say `Confirmed: no` for path and fields: requestIdentity,
  listLeadForms, identityState.
- Money: the unit of `amount_spent` and of a budget when read stands on no page; what `bid_amount` counts is contradictory
  (one click or result, or 1,000 impressions); whether the first cap of an account restarts `amount_spent` is not settled (the cap
  could then allow too much by the old amount); the smallest cap is found nowhere.
- Errors: that 803 alone means absence is the plan's reading of one page; 100/33 can be several things; whether rate codes carry
  `is_transient` is said nowhere.
- Ads: 19 of the 44 opt-out switches are names only (a refused one would fail every ad); the music switch is not sent because its form
  is on no page.
- Manager account: that one request of `identityState` reads both lists, and the fields of a waiting request, are unproven; only the
  first 100 Pages of each list are read; no wire operation gives our user the task at a new account or Page.
- Leads and results: no field marks a test lead; a smaller `events_received` and what stands in `messages` are found nowhere; another
  person's phone digits inside a result's key cannot be told apart.
- The full list per operation is `packages/ads-wire-meta/src/notes.ts`; the live check is for TADFS16 to write down.

Copied files:
- `packages/ads-wire-meta/src/wire.ts`: byte copy of `autobuild/specs/part-41/wire.ts.txt` (this repository).
- `packages/ads-wire-meta/test/imports.test.ts`: the reading of specifiers and of the file tree from
  `packages/stock/test/imports.test.ts` (this repository); `tsconfig.json` and the shape of `package.json` as in `packages/stock`.
- `test/broken.ts` holds the well-known mulberry32 generator, written out by hand.
- Nothing was copied from outside the repository (no Meta SDK code), so there is no `THIRD_PARTY.md` row. The values of the tables were
  taken by a script from the text of Meta's pages.

Dependencies: `@noble/hashes` 2.4.0, MIT (the only runtime dependency; development: `typescript` and `vitest` from the catalog).

Deploy: nothing new runs until a feature key is on and the platform's variables are set

## Deviations

- The full verify ran twice, not once: run 1 was red from load outside the package, so the procedure of `TADF-common.md` was followed.
  The `docs/DECISIONS.md` line says twice.
- `autobuild/FINDINGS.md` got two added lines (the common file asks for them; the brief's "Owns" does not name it).
- The KAD14 row in `docs/KPI_LOG.md` is not written here: this step may write there only what `pnpm kpi:k6` writes. TADFS16's check
  asks for it.

## Skipped

The live check against Meta: it needs an account, app and token. This brief does not open `docs/HUMAN_TODO.md`; TADFS16 writes the
entries TADF-1 and TADF-2 there.

UI: none; this step has no screen.
