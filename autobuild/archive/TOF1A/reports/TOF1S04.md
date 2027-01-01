STATUS: DONE
Built ahead of its turn, on TOF1S02 before its review, and put unchanged on the branch after that review. The runs below are from before; the gate repeats the plan's commands on the reviewed page. The first gate stopped before any check, because the track session had committed a repair of two other tests meanwhile; that commit is taken back.

Browser time: 15.3 s
Floor: unchanged, +1 test

The time is Playwright's own time of the test run alone, the slowest of three runs (15.3, 10.4, 13.3 s). The machine was shared: tests of another agent ran during at least part of this work, so the figures are measured beside other load.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| Alone on a fresh database, three times in a row | `pnpm test:e2e e2e/signup-trial.spec.ts` | 1 passed, three times |
| Before and after the two named files, which are unchanged | `pnpm test:e2e e2e/plan-and-settings.spec.ts e2e/signup-trial.spec.ts e2e/signup.spec.ts e2e/zz-trial-order.spec.ts` | 7 passed |
| Red without the terms (by hand) | `TermsView` taken out of `terms-section.tsx` | failed: expected "Total for 2 seats: €20.00 per month", received "What you get and what it costs"; taken back, `cmp` equal |
| Red when the stand-in gets a customer (by hand) | a `POST /v1/customers` added before the last part | failed: `customers` expected 0, received 1; taken back, `cmp` equal |
| e2e gate | `node tools/checks/e2e-gate.mjs` | e2e-gate ok |
| The stand-in's tests | `pnpm test tools/stripe-mock/` | 10 files, 203 tests passed |
| Typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `lint`, `check` | each `verify: ok` |

Playwright runs files in name order (plan-and-settings, signup-trial, signup). To have the walk also after `signup.spec.ts`, a temporary copy of the new file (`e2e/zz-trial-order.spec.ts`) was part of that run and deleted after it.

Not run: the whole `pnpm verify` (not part of this step), the whole browser suite, and `pnpm test packages/server/test/billing/ packages/server/test/signup/` (the long command of the plan, left to the gate; no server code changed, and another agent uses the shared test database). The plan's three-file browser command was run as part of the four-file run above.

## What was built

- `e2e/signup-trial.spec.ts`: one test along the brief's walk. The offer's values are read from `START_OFFERS[0]`; the plan is its own and is retired with its offer in `finally`.
- `tools/stripe-mock/server.mjs`: `GET /mock/counts` with its header line; no existing route changed.
- `tools/stripe-mock/test/counts.test.ts`: its case.
- `docs/DECISIONS.md`: two lines.

## Seen on the way

- The walk found no fault in the page of TOF1S02.
- The server log holds `limit.over` lines with key `db.concurrent`. They appear for the workspaces of `plan-and-settings.spec.ts` and `signup.spec.ts` too, so they do not come from this walk; no test failed on them.

Deviations: none from the brief's walk. The counts are compared after `/billing`, and the terms are read with 2 seats (`docs/DECISIONS.md`).

Existing code: no search was needed; nothing generic was written. The test uses the helpers of `e2e/`.

Skipped: none; only the stand-in was used.

## Closing block

For S05: one browser test more (`e2e/signup-trial.spec.ts`), `minPassed` of `test:e2e` not touched. `GET /mock/counts` of the stand-in answers `{ customers, sessions, subscriptions, invoices }`.
