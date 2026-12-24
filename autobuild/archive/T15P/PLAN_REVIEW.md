# Plan review of track T15P (tax-provider adapter, Stripe Tax and a fake)

Plan: `autobuild/plan.json`, eight steps T15PS01 to T15PS08 in the order and with the dependencies
of the spec's outline (`autobuild/SPEC.md`), plus `autobuild/steps/t15p-cases.mjs`, the plan's own
check script (protected in every step). No step is planned on fable and none runs at effort max.

## Standing decisions of the track session (not re-opened)

- `models` lists the four tiers (`autobuild/CHAIN.md` asks for it). The retry ladder's top tier
  (attempt 4) and the third review try would pick fable; the track session swaps any fable action
  to opus at high by hand (`autobuild/CHAIN.md`, "Fable reviews wait for the owner";
  `autobuild/CHAIN_C.md`, difference 4).
- T15PS03 and T15PS04 stay two steps.
- **Verify time (`autobuild/CHAIN_C.md`, difference 5).** On this 4-CPU container `pnpm verify`
  takes about 1,000 to 1,200 s with every test passing, so a gate can fail on time alone. Then the
  track session rebuilds the local test database (drop `erp_test`, `pnpm db:setup`,
  `pnpm db:migrate --target test` and `--target split`, as "T06B second merge of main (verify
  time)" in `docs/DECISIONS.md`) and runs the gate again; if it still fails on time only with
  every test passing, the step is closed with a note in its report and a line in
  `docs/DECISIONS.md`. A step is never blocked for time only, the ladder is never climbed for
  time only, the limit is never raised and no test is removed or loosened.

## Validator warning

- "the last step should be kind accept": the spec puts the documents step (T15PS08) after the
  acceptance run (T15PS07) on purpose, so the build report quotes the run's readings. T15PS08
  changes documents only (all code is protected) and `t15p-cases.mjs doc-lines` proves no line was
  removed, so the readings stay valid.

## Round 1 findings

Cost critic:

| Finding | Result |
| --- | --- |
| C2 narrow commands in "Done when" | Applied. `tools/verify.mjs --only <phase>` exists (`ensure`, `typecheck`, `lint`, `check`, `test`); builders and reviewers run `--only typecheck`, `--only lint`, `--only check` and the step's own tests and scripts (T15PS08: `--only check`); the gate runs the full `pnpm verify`. |
| C3 T15PS07 `skip_verify` | Applied. `ab.mjs` supports it (`verifyRuns`); the separate verify item is gone, the `verify` suite of `pnpm accept:run` is the reading. |
| C4 T15PS01 review opus/high | Applied (see "Reviews in the Fable class"). |
| C5 T15PS04 review opus/high | Applied (same). |
| C6 T15PS06 builder and review opus/high | Applied (same). |
| C8 T15PS08 review opus/medium | Applied. |
| C10 T15PS02 review opus/high | Applied. |

Architecture critic:

| Finding | Result |
| --- | --- |
| A1 fake on files | Applied. `FAKE_TAX_DIR` (default `.tmp/tax-provider`, like `.tmp/inbox`; the critic's `.tmp/tax-<target>` read as one folder per machine, since nothing else names a target), whole-file writes and renames, references claimed with `link`, `switches.json`, random ids, a second-instance test, `mkdtemp` folders in tests, `fake_store_failed` on an unwritable store, `FAKE_TAX_DIR=` in `.env.example` (T15PS02). |
| A2 leak test | Applied. Exact title `leak: the key nowhere, the address only in the request body, the account only in its header`; the key in no fake-egress call file, the address only in `request.body`, the account only in its header. |
| A3 live test uses the real gate | Applied with an always-run grep check in T15PS05 (`.env.test` sets `FAKE_EGRESS_DIR`). |
| A4 checks in both `hosted.ts` and the worker | Applied, after the existing checks, with line-order checks; `apps/worker` is no longer protected in T15PS05 except its `package.json` and `tsconfig.json`. The round-0 reasoning ("the hosted function answers `unavailable` and drafts wait") is withdrawn. Consequence: once this is on `main`, a hosted function fails at load and a server or worker refuses to start outside development and test until `STRIPE_TAX_API_KEY` (or, on the hosted test only, `TAX_PROVIDER=fake`) is set; T15PS08 writes that launch line (A11), and the chain must set the variable before the next release of `main`. |
| A5 nontaxable code | Applied. `txcd_00000000` never leads to `not_registered`; `not_registered` only when a line not coded nontaxable has no entry other than `not_collecting`; the fake's exempt class uses other codes (fixture check); shared case `nontaxable-code`; a point of T15PS06's vendor check and its DECISIONS line (plan check). |
| A6 401 and Stripe Tax inactive, stable details | Applied: 401 → `unavailable`, `stripe_tax_inactive` → `not_registered`, details start with a stable word (`bad_input`, `key_missing`, `http_<status>`, `egress_<code>`, `bad_json`, `unreadable_answer`, `not_collecting`, `address_invalid`, `stripe_tax_inactive`, `too_many_pages`, `reference_reused`, `tax_date_window`, `fake_unavailable`, `fake_store_failed`). |
| A7 unreadable answers | Applied: wrong shape, unknown level and sums that do not agree → `rejected` (`unreadable_answer`); a body that is not JSON stays `unavailable` (`bad_json`, possibly transient). |
| A8 registrations per account and the 31-day window | Applied (fixture `accounts` and `default`, shared cases `account-registrations` and `tax-date-window`); Stripe's 24-hour key window is not modelled, repeat-safety stays as the spec says. |
| A9 `reversedLineTax` | Applied (T15PS01; both drivers use it). |
| A10 fake refused under `APP_ENV` or `VERCEL_ENV` production | Applied; a preview with `TAX_PROVIDER` unset gets Stripe. |
| A11 launch line | Applied: the section-5 sub-line "before the next deployment", value per `docs/ACCOUNTS.md` (plan check). |
| A12 no tenant data in the adapter | Applied: grep check in T15PS01 to T15PS06; the account in no detail or console line (leak test). |
| A13 independent recording | Applied in T15PS06: `stripe/openapi` through `gh api` if reachable (it was not reachable from the planning session), else one answer written field by field from the SDK's type; the route is named in the build report's "Not verified" (plan check for `stripe/openapi`). |
| A14 owner and Claude parts | Applied: `9.T15P-1` owner (Connect platform profile), `9.T15P-2` and `9.T15P-3` Claude (plan check). |

Step critic:

| Finding | Result |
| --- | --- |
| S1 one runner, files kept | Applied: `runSharedCase(harness, case)` in `tax-provider-cases.ts` (T15PS02); `t15p-cases.mjs kept T15PS02 tax-provider.test.ts` in T15PS03 and T15PS04, and `kept T15PS04` for both test files in T15PS05. |
| S2 failures by `ok` and `kind` | Applied; the detail must be non-empty and hold no planted value. |
| S4 own `FAKE_EGRESS_DIR` per file | Applied. |
| S5 typed fixtures | Applied: `.ts` fixtures with `satisfies Stripe.Tax.…` and a type-only import in test code. The package's typecheck covers `src` only, so the fixture folder gets its own `tsconfig.json` and the plan runs `tsc --noEmit -p` on it (T15PS03, T15PS04, T15PS06). |
| S6 exact leak title in KTP1 | Applied (`t15p-cases.mjs` `both` and `ktp1`). |
| S7 cases as data, checked | Applied: `TAX_PROVIDER_CASES` read by node; the `fake` mode checks ids, kinds, levels of the three states, the two lines of `state-ca`, the down-then-ok of `unavailable-recovery` and more. |
| S8 wider protection in T15PS05 | Applied (both test files, the Stripe fixtures, `test/auth`, `test/request-path`); `hosted.ts` and `apps/worker/src/main.ts` are not protected. |
| S9 order checks, portal domain first | Applied (`grep -n` order check for the five places; portal spawn test with an invalid domain expects the domain refusal). |
| S10 | Covered by C3. |
| S11 KPI rows and values | Applied: rows of T15PS07 for KTP1 and K1, KTP1 values (at least 17 cases, equal per driver, 0 failed, leak test passed), and `autobuild/kpi.json` changed in the step. |
| S12 | Covered by C8, plus the section-5 check. |
| S13 page cap | Applied: 10 pages, then `unavailable` (`too_many_pages`), with tests (T15PS03, T15PS04). |
| S14 threat rows inside "Boundaries" | Applied: the check counts table rows with `(track T15P)` in that section; the brief names full test paths. |

Nothing was rejected.

## Defaults settled in round 0 (still standing unless changed above)

- The fake's transactions and reversals are built with the fake in T15PS02 (Q15.121 puts them in
  the fake), so the fake never carries placeholders (builder rule 5); T15PS04 builds the Stripe
  side. T15PS03 exports `stripeTaxCalculator`, T15PS04 adds `stripeTaxProvider`.
- T15PS05 depends on T15PS04 as well as T15PS02: the choice returns the Stripe driver.
- `.env.example` gets `TAX_PROVIDER` and `STRIPE_TAX_API_KEY` in T15PS01 (the `env-example` check
  needs every variable the code reads); T15PS02 adds `FAKE_TAX_DIR`, T15PS05 `STRIPE_TAX_LIVE_ACCOUNT`.
- The choice wiring lives in `tax-provider-choice.ts`, so the contract file imports no driver.
- Calculations carry no `Idempotency-Key` (no reference, nothing recorded); the transaction posts
  use `erp-tax-record-<reference>` and `erp-tax-reverse-<reference>`.
- A partial reversal reads the original transaction's line items (a GET) for Stripe's line ids.
- `code` of a breakdown entry is null on both drivers; `tax_date` is 12:00 UTC of the tax day; a
  fractional quantity is sent as 1; `Stripe-Version` is `2026-11-18.endive` (installed `stripe`
  23.2.0, whose types are the offline reference); no `stripe` import in `src` (design R4).
- The trunk's `docs/BUILD_REPORT.md` already fails `node tools/checks/report.mjs` (the suites table
  lacks three rows and its `verify` cell differs from `docs/acceptance/suites.json`); T15PS08 brings
  that table in line with the file, and `doc-lines` allows exactly those rows (and the generated
  `- Security:` line) to change.

## Reviews in the Fable class (run on opus at high; lines owed)

Under the planning guide these reviews would be on fable at high; they run on opus at high by an
agent that did not see the work, and the track session writes one line each in
`autobuild/FABLE_OWED.md` at closing:

- T15PS01: the fail-safe choice rule (whether production could compute invented tax).
- T15PS03: the driver that carries the platform's secret key.
- T15PS04: the key and the recording of money with the provider (idempotency).
- T15PS05: the start-up refusals and the choice of the key's driver.
- T15PS06: the security pass itself (builder and review both on opus at high).
