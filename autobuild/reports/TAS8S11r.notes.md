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
