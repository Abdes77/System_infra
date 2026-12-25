# Plan review of track TEVL2 (22 December 2026)

Round 1, critics on opus at high, findings sent by the coordinator. Each was checked against the
code before it was applied; none was found wrong. `node autobuild/ab.mjs validate`: 11 steps, 0
errors, 1 warning (below).

## Applied

- **Port source.** Read access is confirmed (`/home/user/abdes77/customer-support`, HEAD `5e75fe36b576617e6b0c1c77781239d5c18196c1`), so this is a port: businesses, profiles, twelve customers, checks, model scripts and their tests, each named in its brief. Every "not reachable" text and its grep is gone; `THIRD_PARTY.md` rows are required and checked (at least six files). Not ported, with a DECISIONS line: `fixtures/playbooks.ts` (main has the starter documents) and the script runner (`runSuite` exists).
- **Size.** S03 became S03a (world) and S03b (checks), S04 became S04a (customers, matrix) and S04b (scripts, run): `businesses.ts` alone has 1,054 lines, `checks.ts` 732, `personas.ts` 543.
- **1 Crashed turns.** Right: `runConversation` ends such a conversation as `error` in a normal row and `bot_completed` counts live only. `runInboxEval` returns `fatal`, the command exits 3 and saves no baseline; tests with a throwing bot in S04b and S05.
- **2 `firstReply`, authors, lead.** Right (`readContext`). Catalog texts are `system`; `lead` is `lead.unknown` and the one channel. Taken further: `leadKeys` is empty too, since the address came from the hidden truth.
- **3 Ceiling.** 900,000 ms live, asserted (S04b).
- **4 Model budget.** `REPLY_MODEL_BUDGET_MS` combined with the signal (S02).
- **5 Triggered rules.** S04b's table of misbehaving models; the unguarded proof covers seven checks and the opt-out one; what `opt_out_respected` proves is said in `bot.ts`, `checks.ts` and the HOWTO.
- **6 `after_hours`.** Now `auto_reply`, at a fixed place in the order; met by `off_topic` at 20:30, asserted. Not by `emergency`: see "Finding".
- **7 One expected outcome** per qualification scenario but `tire_kicker` (the ported `just_looking`); both `low_budget` scenarios meet a floor; asserted (S07).
- **8 Pause before S05's review gate.** Confirmed in `ab.mjs`: `cmdGate` never reads the paused status, `finalize` closes the step, and `emit` calls `nextAction`, which answers `paused` and issues nothing; `pause` refreshes the guard's copy of the state, so the gate sees no tampering. No step is left half closed. In S06: pause, never `block`; after a BLOCKED report `replan` with the plan unchanged, not `retry`, because `retry` keeps the base commit from before the merge.
- **9 Frozen check** after `git fetch --unshallow`, 600 s (this clone is shallow).
- **10, 11 Diff checks** against a merge base that must not be empty; untracked files and every package, app, template and tool included, but for the paths the track owns; removed lines include `THIRD_PARTY.md`.
- **12 Skip check** without a pipe, so the exit code counts. **13 `CI`** set by each baseline case. **14** One case or `beforeAll` may carry at most 60 s (common file).
- **15 S05** on sonnet, medium: one written spec with T13C's command as pattern; no ground for more. Its reviewer reads the live branch line by line.
- **16 DECISIONS list** of S09, with the count corrected to eleven steps; builders run on sonnet and opus, no step uses haiku.
- **Common file, section 4.** Reviewer rule 4 of `RULES.md` holds: the reviewer runs the "Done when" commands, the full verify included.

## Rejected (coordinator)

- Dropping the reviewers' own runs of the "Done when" commands and of the gate's checks: tests and checks run as often as the rules say.
- `review: null` on S08; removing the full verify from S09; merging the repeated folder runs: the same reason.

## Warning of `validate`

- "no step of kind harden": the track changes no product code, no table, no procedure and nothing of tenant isolation, sign-in or permissions (a check of S02 to S08); the one risky part, the live branch, is read line by line in S05's review.

## Finding (not of this track)

- Main's reply turn with `hours.afterHoursMode` `auto_reply` (or `silent`) answers without the model after hours (`decideTurn`, `inbox/ai/reply/generate.ts`), so a customer who reports an emergency then gets only the after-hours message, or nothing. The prompt says emergencies are handled at any hour. The default mode is not affected. For `autobuild/FINDINGS.md`.

## For the orchestrator

- **Retries, by the model table:** a sonnet step that really failed once (its code or tests were wrong) is retried on opus, high. `ab.mjs` would keep sonnet, at high, for the second attempt: start the agent with `opus` at `high` instead of the model it prints. A gate that ran out of time, a usage limit or a flaky test outside the track is no such failure.
- **Before S05's review gate:** pause (S05's brief, "For the orchestrator").
- No fable review is owed: none was planned, and no change to isolation, sign-in or permissions.
