# Notes on the corrected briefs of TINB4S08g to S11 and TINB4-common.md

Checked against origin/main 44bf6a0d12 (`main:`) and this branch at 308991f96 (`ours:`). Nothing was run: no test, build or database command. Read from code, not proven by a run.
Every path the briefs and the plan's checks name exists on both sides, except the files the steps create. No check names a moved file or command.

## Decided by the coordinator and applied (it was: to decide)

1. **S10, full verify: likely to be stopped.** The plan's check has a limit of 2,400 s. Main's own green runs of 25 December took 2,959.9 s, 2,943.3 s and 3,435 s (main:docs/DECISIONS.md, TUI06S16, TUI06S16a, TIMPVNS09); ours took 2,239 s before this merge (ours:autobuild/FINDINGS.md:345). Limit not changed, as told.
   Applied: that check is out, the check of the report's line `Verify: exit 0 in <n> s` stays, as in TEVL2S08 (commit 3d7e8d6b5). One difference: TEVL2S08 has a reviewer who runs it a second time, S10 has none. So the brief makes the builder's run mandatory, to its end, on a new database and the final tree, with exit code and counts quoted from its log.
2. **S10, K1 and K2 in `pnpm accept:run … --strict`: likely to fail on time only.** Suite limits 240 s and 100 s (main:tools/accept/suites.json:109, 116). Main read 251 to 283 s and 101 to 108 s with 0 leaks and 100 % (main:docs/KPI_LOG.md:3019, 3020, 3028, 3029).
   Main's answer (docs/DECISIONS.md, "TWS9S18, gates of TWS9S18 and TWS9S10 corrected"): `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` as checks of their own, run to the end, the time reported as missed. Applied in the plan and in item 1 of S10; the gate's times for the two are those S09 already has (900 s and 1,500 s).
3. **Fable for S08j and S09.** Set as you said. ours:autobuild/handoff/TINB4/HANDOVER.md:29 forbids a Fable agent while the account is over 70 percent; then Opus at high with a row in FABLE_OWED.TINB4.md. The `why` of both steps and the S09 brief say so.

4. **S08j, Outcome 3 contradicts itself.** It wants no read "on a lead without a marked fact" and also the answer "worked out all the same". `hidesText` finds out by asking the store (main:packages/server/src/inbox/leads.ts:267-283), so for an ordinary member an unmarked lead costs that read too, or null would tell that there is a mark.
   Replaced by: "It costs a member at most one more read, on a lead without a marked fact too: null must not tell that there is a mark."

## Steps that could fail

- S09: "at most 20 s more than 30.3 s and 4.2 s" now also counts the cases main added to `isolation/inbox.test.ts` (`TUI17 attack 1` and `2`). Kept; if it is missed, take their time off or set a new base from the merge's own verify.
- S08j: without the change of `BLIND_ROLE` its own requirement 1 turns `unconfirmed-facts.test.ts` red (below). The plan update frees the file for this step; run it before the step starts.
- S08g: the storage limit is not a reservation. `storageLeft` does not count a visitor's started uploads (main:packages/server/src/kept-files/storage.ts, `storedBytes`). Bound per session: 3 pending files (widget/service.ts:94) of 25 MiB. The brief already asks the report for the bound.
- The first load: the repository says 339.76 kB of 350 kB at the end of TUI01 part A (main:docs/HOWTO.md:3387). "2 kB left" is your figure; I found no reading for it.
- `TINB4mergemain2.md` and `TINB4mergeMain.md` differ only in one letter's case: a checkout on macOS or Windows keeps one of the two. Another name (for example `TINB4mergemain2.md`, as TEVL2 has it) would avoid it; S09, S10, S11 and TINB4-common.md would follow.
- Section 6 of TINB4-common.md (KINB1 in a copy with 1,000 passes) is unchanged: `DEFAULT_MAX_PASSES` is still 200 (main:packages/jobs/src/testing.ts:52). Main changed the features of that test; whether it still ends there was not run.
- The checkout holds unfinished work on TINB4S08i, and that step is not done in `state.json`. S08g depends on it.

## Applying it

1. After the merge and TINB4S08i, between two steps: copy the five briefs and TINB4-common.md to `autobuild/steps/`, append the two lines of DECISIONS-lines.md to `docs/DECISIONS.md`, run `node <path>/update-plan.mjs`, then `node autobuild/ab.mjs replan`.
2. The script stops without writing when main's test files are not in the tree. Tested on a copy: the first run writes, the second says "nothing to change", same checksum; main's `ab.mjs validate` answers "valid" for the copy.

## S08g

- Order 590 is **not** repaired in main: `storageLeft` (main:packages/server/src/kept-files/storage.ts:46) has callers only in its test. The step stays whole.
- Attachments of a mail are stored in `email/normalize.ts`:66 and 74, called by `email/poll.ts`:1303; `email/adapter.ts` stores no file.
- The widget reads the runtime row (`widget/service.ts`:223), but the channel it passes on carries no limits; a job's context has none either, hence `tenantFeatures` (`inbox/send/job.ts`:370) as the pattern.
- A limit of 0 allows none, no limit is a missing key: main:packages/config/src/limits.ts:4-11.
- `account` of jobs: main:packages/jobs/src/registry.ts:61-64; the inbox's in main:packages/server/src/jobs/accounts.ts:20-24 and 87-93. It replaces "is being put there (order 652)".
- Notice (F-TINB4-S08f-6): `INBOX_HANDOFF` in ours:packages/server/src/notifications/kinds.ts, text in `notifications/locales/en.json`:31; the subject already has `cause` (`ai/reply/handoff.ts`, `notifyHandoff`). Outcome 6 is new.
- The pin: ours:packages/server/test/schedule/calendars-flow.test.ts:942. Lines 851 and 874 are `marked`, 709, 1089, 1091, 1128 and 1157 name a meeting: they stay.
- Plan: `packages/server/test/schedule` in `protect` becomes its files without calendars-flow.test.ts (main adds calendly-race.test.ts); `jobs/accounts.test.ts` joins the checks.

## S08j

- `hidesText` and `messageItems` are in the tree after the merge (main:packages/server/src/inbox/leads.ts:267), so the step changes `hidesText` itself.
- `BLIND_ROLE` has a rule on the lead type only (ours:packages/server/test/inbox/leads/unconfirmed-facts.test.ts:108-125), and the case "does not name a field that is hidden from the caller" expects a list. One change of setup, no expectation changed.
- Contract: `unconfirmed: z.array(z.string())` (ours:packages/api-contract/src/contract/inbox.ts:642). No generated file names the procedure.
- Main's `procedures/inbox-sender.test.ts` pins `senderProven` for the same roles: now in the checks and in `protect`; `inbox-reply-options.test.ts` too.

## S09

- Reviewed range: `git diff d156b873f` would show main's own commits after the merge, so it is the merge base now.
- Free migration: 3639 (3630 to 3638 and 3734 are in ours:packages/db/migrations/tenant).
- A new table or column: main:packages/server-admin/src/lifecycle/export-columns.ts and its test; restore kind in main:packages/db/src/tenant-tables.ts.
- `ownDatabase()`: main:packages/db/test/migrate/support.ts:25. `url-can-parse` and `job-account`: main:tools/checks/index.json:11, 13 (`URL.canParse` is refused everywhere, not only in the browser).
- Month's AI quota: `refuseAiCall`, main:packages/server/src/ai/allowance.ts:51.
- Stricter `findings.mjs`: main:tools/checks/findings.mjs.
- F-TINB4-S08i-2 to -5 join the step: HANDOVER.md:18 and 23, FINDINGS.md:361-362. S08i-5 is my addition by the same rule.
- Reviews: S08j added; the plan's `why` said "opus at high instead of Fable" while its review was already Fable.
- Plan checks gain main's inbox, export and account tests and the two new test files.

## S10

- Full verify, K1 and K2: see the top.
- The plan's loop over review reports ended at S08d and S09; now all of the brief's list, with S08j.
- Migrations 3630 to 3638 and 3734 instead of 3630 to 3635.

## S11

- Migrations as in S10; S08h and S08j in the list of `UI_DEFERRED:` sources; what S08g and S08j built joins the architecture section.
- TUI17 and part A of TUI01 are in main, and builder rule 17 "Blocks first" applies to the second run (main:autobuild/RULES.md).
- The line "the plan's models are haiku, sonnet and opus only" is no longer true: `models` of plan.json holds fable, and S08e and S08f were reviewed on Fable (HANDOVER.md:29).
