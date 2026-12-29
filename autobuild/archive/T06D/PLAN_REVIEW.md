# Plan review, track T06D

Three critics (architecture A, step design S, cost C) read the plan on 22 December 2026. One round. Each finding was
checked against the code; "contract" is `autobuild/steps/T06D-contract.md`.

Standing answers:

- `models` ends at opus, so "the strongest model" of the orchestrator is opus. No step was planned for Fable: the track
  changes no isolation rule, sign-in or permission. `autobuild/FABLE_OWED.md` gets no line.
- Warnings of `validate`: (1) T06DS01a has 15 "Done when" items: nested test cases are counted; the table and its
  functions are one state machine and are not split. (2) No `harden` step: every step that moves money has an opus review
  at high with its own task (T06DS03, the measurement, at medium). (3) The last step is `docs`, not `accept`: the spec's order, because the documents report the readings.

## Architecture

- A1 applied: `plan_key` noted on the row; past months keep the item they find; contract 3, 5; T06DS02a case 5.
- A2 applied: lifted only with a current subscription (`subscriptionSeats`); contract 6, decision 10; T06DS02b. `quota.ts`
  gets the check handed in, because it may load nothing of `billing/`.
- A3 applied: five constants, no retry, a slice of 5 s once per cron call, `after` written after each tenant; contract 5; T06DS02a cases 11, 12.
- A4 applied: memory holds only the last look (50 s), never "the hour is not over"; T06DS02a case 12.
- A5 applied: `meter_due` lists every pending total; contract 2.5, 3.
- A6 applied, the preferred way: a stopped row is settled up to `owed`, noted at the last pass that saw it open. The up to one hour
  after that pass is decision 6 and point (h).
- A7 applied, the preferred way: the item is added at the first pass that sees the tenant; `item_for` remembers it, so no Stripe call
  after that. What stays is point (e).
- A8 applied: RUNBOOK procedure with `meter_open` and `meter_reported`, no new tool; point (i); T06DS05.
- A9 applied, more simply than proposed: only `meter_open` creates rows and `meter_due` reads only rows, so a claim always finds
  one to lock; without a row it answers nothing. No insert, so no race. A tenant given overage in mid-pass waits for the next pass.
- A10 applied: `stable`, one statement, 0645 in the reading list, a test; contract 3; T06DS01a.
- A11 applied: `meteredPrice` takes the meter; `meter.wrong_meter`; contract 4, 5.
- A12 applied: confirmed on Stripe's page `customer-management` ("can cancel it in the portal, but can't update it"); point (j).
- A13 applied with S1.
- A14 applied in part. Applied: `kpi:meter` once in T06DS03's gate (C9); reviewers repeat the full verify only after a change (C5, C7).
  Not applied: fewer full runs by builders. The track session keeps one per step that changes code (`autobuild/CHAIN_E.md` difference 12).

## Step design

- S1 applied: every place of the stand-in is named and has cases; the gate's grep covers `server.mjs`; contract 4; T06DS01b.
- S2, S3 applied: `pageSize`; a pass ends on an empty page only; contract 5; T06DS02a case 10; T06DS03.
- S4 applied with A3.
- S5 applied: `kpi:billing` with KB1 to KB3 in T06DS04.
- S6 applied with C1.
- S7 applied: two greps and two "Done when" items in T06DS01a.
- S8 applied: the greps read only the new sections, one word per point (a) to (j), and an opus review at medium.
- S9 applied: contract 1; "Claude, at go-live" in T06DS05. No step makes a live call.
- S10 applied: all twelve existing billing tests, the tenant delete's and the stand-in's are protected in T06DS01b and T06DS01c.
- S11 applied: T06DS01b (two items) and T06DS01c (the meter).
- S12 applied: `test -z "$(git diff ...)"` in T06DS04's gate.
- S13 applied: `git diff HEAD` in T06DS05.
- S14 applied: `KM1-T06D` in the tool, the suite, the plan's checks and the log; the command stays `pnpm kpi:meter`; `autobuild/SPEC.md` is not
  edited, decision 11 says it.

## Cost

- C1 applied: `pnpm kpi:k1 --gate` in T06DS04.
- C2 applied: T06DS05 needs T06DS03 only; K3's absolute target gates, the comparison is repeated once and reported; the rule is in T06DS04's brief.
- C3 applied: review at high.
- C4 applied: sonnet at medium, opus review at medium.
- C5, C6 applied: contract 8; each code step's gate reads the review report's line.
- C7 applied: the reviewer of T06DS03 writes "not needed" when only `tools/` changed.
- C8 applied: K1 and K2 run in T06DS04 only.
- C9 applied.
- C10 applied: `plan-follows.slow.test.ts` in T06DS01b, `kpi:billing` in T06DS04.
- C11 applied: short checks first, K3 last; `--floor` follows `test:e2e`, whose recorded count it reads.
- C12 applied: only `--only check` is left.
- C13 applied as the track session decided: after the third red run in a row, not the second; contract 8.
- C14 applied: a task for the reviewer in every reviewed step.
- C15 applied: shorter lists in T06DS01c and T06DS05.
