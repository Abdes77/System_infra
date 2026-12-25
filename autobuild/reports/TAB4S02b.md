STATUS: DONE

Verify: exit 0 in 3466 s

It was the second full run on this code. The first ended with exit 1 after 2,999 s, with one red test that this step does not reach; see "Findings". Both runs saw the same code (tree `933a76fb846e6b7d836d354dc193c9d1f85c71cc`), and no code changed between or after them.

## Done when

`T` is `packages/server-admin/test/experiments/propose`.

- **store.test.ts, on the real database: holds.** 42 cases, all green in the gate's command and in the full verify:
  - `finish` with a `content` and without `inUse` is refused (`invalid`, path `inUse`); version `a` is what was handed in, although the kind's `current` answers another.
  - Two `begin` at once: one wins, the other is `taken`, one dollar is reserved. `dropDue` beside `begin`: one of them, ten rounds in both orders.
  - A `finish` after the lease ended, by another holder, or a second time changes neither the row nor the month.
  - A real process (`store-child.ts`) is killed with SIGKILL while its transaction waits between its two writes, once in `begin` and once in `finish`: row and month are as before. Killed after the commit, both are there.
  - All 64 pairs of states: `move` goes along the 11 arrows of the common page that belong to it and refuses the other 53.
  - A tenant kind and an unknown kind are refused by `addDue`, `begin` and `finish`, and leave no row.
  - The source test finds one clock in `propose/`: `clock_timestamp` in `proposalClock`.
  - A `waits` row that came from `too_few` on day 31 is not `expired`; 30 days later it is.
  - `move` without `state` leaves state and `waits_since`; `move` in a `tx` that is rolled back changes nothing.
  - A repeat that reaches the unique index is `tried_before`, with `sha256` null, and is counted once.
  - Seven calls that break a check with a planted mark: every error is `invalid`, and the mark is in none of them.
- **`TAB4 attack 12: …`: holds.** 20 at once with room for 3: exactly 3, for `reserve` in the month, `reserve` in the tenants' half, and `begin` on 20 subjects. With the lock on the settings row taken out for a moment, all three cases were red.
- **money.test.ts: holds.** 28 cases: known price, unknown model, no usage, zeros with an unknown model and with none, `monthIsUsed` at 49 and 49.000001 of 50 dollars, the month at 00:00 UTC, an answer after midnight, `on` false, amount 0, and `roomFor` against `reserve` in ten situations for both scopes.
- **docs/DECISIONS.md: holds.** Five lines: reserve and settle, the tenants' half in the gate's words, the one clock, the order inside `finish`, and the end of a lease.
- **The gate's commands:**
  - `node autobuild/steps/tab4-checks.mjs tests --attacks '12' T/store.test.ts T/money.test.ts`: `70 tests passed, with every story, attack and count asked for`.
  - `… names docs/DECISIONS.md 'tenant kinds together use at most half of the month'`: `docs/DECISIONS.md has 1 texts`.
  - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- **One full `pnpm verify`: holds.** `VERIFY-END exit 0 in 3466 s`: 97,024 tests passed, 63 skipped, 0 failed, in 2,405 test files (`autobuild/reports/TAB4S02b.verify.json`).

Rule 14: no search on the npm registry, because claims, leases and reservations on our own tables are platform-specific. Reused from the repository: the claim and compare-and-set of `playbooks/store.ts` as the pattern, `costOf`, `canonicalJson`, `isTestId`, `ExperimentError`, `newId`, and the stand-in kinds and helpers of the TAB1 tests. `definitionHash` in `packages/server/src/workflows/runs.ts` computes the same one line as `proposalHash`; it was not imported, because it would load the workflow runs into `@erp/server/experiments`.

Settled details:
- A lease is lost at its end (`lease_until <= now`), whether `closeLost` came by or not.
- `finish` writes the row first and settles second; `begin` reserves first. Settling first made a repeated `finish` fail with an error instead of answering null, when the month held no other money.
- `move` with a `state` refuses every row in `due` or `asking` (`wrong_state`): only `begin`, `finish` and `closeLost` keep the money in step.
- To `waits` and `started`, `testId` and `testRev` may come with the change or be on the row already.
- `begin` refuses an unknown or a tenant kind too (`wrong_home`), because its answer could not be saved.
- A usage whose figures are no counts, or that gives a negative cost, is a cost nobody knows: the dollar stays.
- While a question is asked, and for good when it is lost, the row's `cost_micro_usd` is the reserved dollar.
- `closeLost` answers how many questions it closed; deleted `due` rows are not counted.
- `saveAiSettings` has no `now` in the brief; it asks `proposalClock` on the caller's own connection.
- Times of a `Proposal` are `Date`.

For later steps:
- `home.ts`, for both homes: the types, `proposalClock(conn?)`, `PROPOSAL_LEASE_MS`, `PROPOSAL_KEPT_MS`, `PROPOSAL_COLUMNS`, `proposalSets(values, used)` (adds 1 to `rev` itself), `changed(row, change, now)`, `answered(saved)`, `requireKindOf(scope, kind)`, `ownErrors(work)`.
- `money.ts`: `reserve`, `settle` (answers nothing), `costInBooks(spent)`, `countedUsage(spent)`, `roomFor`, `monthIsUsed`, `monthUse` (`{ month, costMicroUsd, tenantsMicroUsd, kinds }`), `monthOf`, `RESERVED_MICRO_USD`, and `Spent { model: string | null; requests: number; usage: ModelUsage | null }`.
- TAB4S05b: `settle` changes the month every time it is called. Make sure first that the holder still has its question.
- `addDue(subjects: { kind, subject }[], now)` answers how many rows it wrote; `begin` takes the same `{ kind, subject }`.
- `begin` answering `amount_used` or `off` leaves the row `due`; the caller drops it or leaves it.
- The runner has to `dropDue` a row whose kind is not registered any more: `begin` throws `wrong_home` for it.
- Codes of refusals: `wrong_home`, `wrong_state`, `invalid`, `subject_busy`, `test_taken`, `not_reserved`, `changed_since`, `not_found`, `database_failed` (`detail` holds the SQLSTATE and the name of the rule only).
- After a refusal of `move(…, tx)` that came from the database, end the transaction with that error. If you catch it and go on, the driver rejects the whole transaction with the database's own error, which holds the row.
- Tests: `holdAiSettings()` of `ai-settings-lock.ts`; `store-kinds.ts` holds two kinds for store tests.

Findings:
- `packages/server/test/scim/harden.test.ts:409`, "T12E harden 10", was red in the first full run (expected 429, got 401), and green in three runs alone and in the second full run. This step does not reach it: nothing in the scim code or its tests imports what changed here. Very likely cause: the memory limiter (`packages/server/src/middleware/route-limiter.ts`) counts in fixed minutes of the clock, and the test expects its 150 bad calls and the next one to fall into one minute. By the durations in the run's record it ran from about 06:03:59.5 to 06:04:00.0 UTC, across a full minute, where the count starts anew. Not changed; giving that test a clock of its own would cure it.

Deviations:
- Two helper files in `T` that "Owns" does not name: `store-child.ts`, the process that is killed, and `store-kinds.ts`, the kinds it shares with the test.
- The proposal's row is not the last lock inside `finish`, although rule 8 of the common page puts it last. `begin` waits for `due` rows only and `finish` for its own `asking` row, so no circle of waits can form.
- The exact list in `packages/server/test/experiments/kinds.test.ts` grew by `costOf` and `proposalHash`, as the brief says.
- The gate's last command, `report`, reads this file, so it was not run; `verified` was run once before this file existed and asked only for the `Verify:` line above.

Skipped: none.
