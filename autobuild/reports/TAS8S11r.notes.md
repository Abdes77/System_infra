# TAS8S11r: notes for the agent that continues (24 December 2026, 08:23 UTC; not the report)

State: all repairs are in the working tree, uncommitted. No process of mine runs. Missing: a full `pnpm verify` with exit 0, and `TAS8S11r.md`.

## Findings (all closed by TAS8S11r in findings.json and the lock; BUILD_REPORT rewritten)
| Id | Severity | Repair in | Case in |
| --- | --- | --- | --- |
| F-46 mode reads that hang hold the platform pool | medium | `packages/db/src/platform-api.ts` (`readWithin`, cancels after 4 s) | `packages/db/test/ping.test.ts` |
| F-39 an open workflow run was no reaction | medium | `packages/server/src/jobs/workflows-trigger.ts` | `packages/server/test/assistant/reactions.test.ts` |
| F-40 an unasked update could change who may read | medium | `packages/server/src/assistant/access.ts` (new), `reactions.ts` (optional 4th argument `fieldIds`) | the same |
| F-41 "Acme" taken out of "Acme Nordic" | medium | `packages/server/src/assistant/permit.ts` | `packages/server/test/assistant/permit.test.ts` |
| F-42 the open record without a word for "this" | medium | the same | the same |
| F-43 pasted text beside typed text not seen | medium | the same (`typedParts`; TAS1 must build the parts with it) | the same |
| F-44 new record or field on the model's word alone | low | the same | the same |
| F-45 `permit` ran `write` rows without `covers` | low | `packages/server/src/assistant/run.ts` | `packages/server/test/assistant/run.test.ts` |
Each case was seen to fail without its repair (F-41 to F-44 against the old `permit.ts`, the others by undoing the line).
No finding: `forModel` keeps both of two keys that become equal; a card of a read-only field is hidden (the save drops it); the check `assistant-actions` refuses event readers outside the two server packages.

## The eight points
1. Gate against the old `rpcStage`: read line by line, same checks, order and answers. No finding.
2. Rows: I read all rule files. Handlers: many read rows opened, others only grepped for writes, not every one to the end. No class changed. `me.get` records a first-open metric. `inbox.leads.markRead` is for everybody with no way back; kept `write` (design D4), always asked as it has no `covers`.
3. Permit: F-41 to F-44. 4. Reactions: F-39, F-40, the check. 5. `runAction`: F-45, `forModel`.
6. Mode and switch: F-46; only the user's own row, support and preview refused. When reads fail the last mode holds up to 5 minutes, then `off` (design 4.1).
7. Cards: the read-only field. 8. Walls 1, 2, 4: attack cases; wall 8: 5 s cache plus 4 s read, only while reads work.

Attack cases, line whose removal made the case fail (run): 1 the scope test in `offeredAction` (`run.ts`); 2 and 10 `rule.class === 'never'` there (10 also the class line of `decide`); 4 `passesGate` in `find.ts`, also the copy of `found`; 17 the equal-name filter and the "only one" test in `resolve.ts`. KAS1 fails without the refusal in `callAsUser`.

## Open points of the brief
Mode timeout, "Acme Nordic", pasted text, `meansOpen`, `permit` without `covers`, waiting runs, access fields: faults, repaired (above). Linked ids in `grounds`: no fault, whoever reads the record sees the id. Update without a type: safe. Create or update, and which field: narrowed by F-44; the rest is the misreading design 5.3 accepts. `findActions` ranking: not changed, for TAS1 to measure. Reasons are in `docs/DECISIONS.md` (TAS8S11r).

## Commands
- The four test paths of "Done when": 625 passed, exit 0 (before the last small edits to `permit.ts`; runs 4 and 5 below covered them after).
- `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate`: exit 0 after the last source edit. Findings `--closed`, `--schema`, `--report`: exit 0.
- `--only typecheck`, `--only lint`: exit 0 on the final tree. `--only check`: exit 0 earlier; the check phase also passed in runs 4 and 5.

## Full verify: never exit 0 (logs `.tmp/verify-TAS8S11r-run<n>.log`)
| Run | Exit, seconds | Failed |
| --- | --- | --- |
| 1 | 1, 2510 | 5 tests and the kpi hook: sql-isolation, implies, prune-test-tenants, ai-eval/builder (2); 5 s or 120 s limits, one follow-on; a CPU loop was about 12 times slower just after |
| 2 | 1, 1989 | ai-eval/builder: one 5 s limit, two follow-ons |
| 3 | 1, 2159 | ads-wire-tiktok answers (5 s limit) and the kpi hook |
| 4 | 1, 2037 | only the kpi hook; 62,960 tests passed |
| 5 | 1, 2118 | the same, with typecheck cached |
| 6 to 9 | stopped by my script after 28 to 33 s | the kpi hook had failed each time |
The kpi hook is `beforeAll` of `runSuite` in `tools/kpi/test/kpi.test.ts` (10 s limit): it starts a nested Vitest with the whole global setup, about 7.5 s on the idle machine. Alone the file passed (22 of 22). `main` repaired it in `5dd9cbf30`; `tools/kpi/**` is frozen here, so I did not touch it.

## Outside "Owns"
- `request-path.test.ts`, `ai-eval/builder.test.ts` and ads-wire-tiktok `answers.test.ts` hold `main`'s version (`f262ad39f`, `071aee2fb`, `df589ba49`, `e1e2cef7a`): same assertions, one case per slice.
- `packages/db/src`, `docs/HOWTO.md`, `docs/DECISIONS.md`. Test expectations in `permit.test.ts` and `resolve.test.ts` changed to the stricter reading.
- I ran `prune-test-tenants.mjs --all` three times on the local test database (2,506, 27 and 48 closed tenants).

## Still to do
1. Get `5dd9cbf30` onto the branch (a merge of `main` is the orchestrator's) or report BLOCKED naming `tools/kpi/test/kpi.test.ts`.
2. One full verify with exit 0, then `TAS8S11r.md` with its `Verify:` line.

# Current state (newest; it wins over everything above)

Written 25 December 2026, 05:02 UTC. Both hostile readings of the permit are repaired and in place; the tree holds only whole pieces. Open are the last checks on the final source, one full verify and the report.

## Repaired, each with a red-then-green case, recorded in findings.json and the lock
- F-39 to F-46: above. F-47 to F-60: readings permit, rows, merge (entries in findings.json name file and case).
- F-61 permit, every typed word accounted for (en, sv, de, ar): `permit.test.ts` (254 passed; 105 failed against the old reader).
- Reading run: R1 = F-64, R2 = F-63, R3 (the plain row) = F-62, R4 = F-65, R8 marks = F-66 (`card.test.ts`); R5 = F-67 (`grounds.test.ts`); R6 = F-69, R9 limit and query (`find.test.ts`); R7 = F-68 (`for-model.test.ts`).
- Reading switch: S2 = F-70 (`mode.test.ts`); S3 = F-71 (`packages/server-admin/test/assistant-switch.test.ts`); S4 = F-72 (`packages/server/test/procedures/assistant.test.ts`); S5 and S8 are two ordinary cases in `rules.test.ts`; S6 and S7 in `tools/checks/assistant-actions.mjs` (rule 12, `FOLLOWS_SAVE`; fixtures `second.ts`, `formula-recompute.ts`, `record-jobs.ts`, `follows.ts`).
- Every one of F-62 to F-72 was undone in two batches and its case failed (`.tmp/mutate2.py`, git-ignored).
- `docs/DECISIONS.md` and `docs/HOWTO.md` are written.

## Passed before the closed forms (02:28 UTC; to be run again)
- Findings `--closed TAS8S11r`, `--schema`, `--report`: exit 0.
- The four test paths, with procedures/assistant, api-contract-admin, inbox/ai and webhooks: 78 files, 2049 passed, exit 0 (after it only words in comments of `permit.ts` and `card.ts` changed).
- `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate`: exit 0 (p95 1.19 ms; 0 of 12000 differ; 8432 of 8432).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.

## Closed forms (25 December, from 03:05 UTC)
- `permit.ts` is rewritten: only a whole sentence of `assistant/permit-forms.ts` (one table, en, sv, de, ar) gives a permit. P1 to P9 = F-73 to F-81 in `permit.test.ts`, each red with the old reader (82 of 113 cases) and green now; `docs/DECISIONS.md` (3 lines) and the findings are written.
- `permit.test.ts` 416 cases passed; the four test paths 1516 cases, green after a quoted text in `resolve.test.ts`. No attack case and no KAS2 row changed, none asks where it saved.

- Every part of the reader was undone and its case failed (`.tmp/mutate3.py`, log `.tmp/mut.log`), but for four that other rules cover twice: the foreign mark, two typed parts (a case was added), the question mark at the end, `isSame` for options.

## The third hostile reading, H1 to H11 (`TAS8S11r.reading-permit-3.md`)
- Repaired, each case red against the reader before it and green now: H1 = F-82, H5 and H6 = F-83, H2 = F-84, H3 = F-85, H9 and H11 = F-86, H7 = F-87, H4 and H8 = F-88, H10 = F-89 (`permit.test.ts`; H9, H10 also `resolve.test.ts`). Changed: `assistant/{permit,permit-forms,resolve}.ts`, `findPeople` in `notifications/people.ts`; findings and `docs/DECISIONS.md` are written.
- In a working copy: `permit.test.ts` 429 passed, `resolve.test.ts` 17 passed, all of `test/assistant*`, isolation/assistant and notifications 1528 passed and one time limit of 5 s missed beside the running verify (`assistant-files/procedures.test.ts:255`, to be seen green alone).

## The full verify of 03:59 UTC (source before F-82)
Typecheck, lint and check ok; it cannot end with 0: `packages/server/test/adapters/tax-provider-stripe-decimals.test.ts` missed the limit of 5 s ("any amount and tax ...", 5014 ms) and the case behind it failed with it. Outside this track; my own runs ran beside it. To be seen green alone: `pnpm test packages/server/test/adapters/tax-provider-stripe-decimals.test.ts`.

## Open, in this order (exact next command first)
1. Done at 05:01 UTC on the final source: `--only check` exit 0; the four test paths with procedures/assistant and notifications: all passed. The two time limits of 5 s (Stripe decimals, `assistant-files/procedures.test.ts:255`) were missed beside the running verify and are green alone (101 passed).
2. `node tools/verify.mjs --only typecheck`, `--only lint`; `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate`; findings three commands (they passed at 04:50 UTC). Then the four test paths once more with nothing beside them, for the count in the report.
3. One full verify with nothing beside it (33 to 50 minutes): `s=$(date +%s); pnpm verify > .tmp/verify-TAS8S11r.log 2>&1; echo "Verify: exit $? in $(( $(date +%s)-s )) s" >> .tmp/verify-TAS8S11r.log`.
4. `autobuild/reports/TAS8S11r.md` from `.tmp/report.md` (git-ignored; a full draft): the `Verify: ...` line for `@@VERIFY@@`, counts, F-82 to F-89, and the last paragraph of reading 3 under "For TAS1". Writing it is the last action, then the hand-off.

Report only, no code: S1, S9, S10, R3 store part, two records of one name (R8), the caller's notes of `reading-run.md` ("For TAS1"), `billing.plans` and `billing.preview` offered but refused (R9), S4 after the feature is given back.

## Commands that passed
- `pnpm kpi:k1:selftest --whole`: exit 0 in 2001 s (once; not needed again).
- Before the permit word repair: the four test paths (1215 passed), kpi:assistant `--gate`, typecheck, lint, check.
