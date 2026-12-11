# T08E plan review, round 1: findings to apply

Three read-only critics (all on opus high; the completeness critic would have been Fable, which waits for the owner). Apply every item below unless it is impossible; for any you do not apply, say why in your reply. Section A = completeness/architecture, B = step design, C = model/effort/cost.

## Decisions by the orchestrator (where critics overlap or offer options)

1. **Fable in plan.json:** write `{ "model": "opus", "effort": "high" }` for every review that names Fable; keep "Fable second look owed" in each `why` (these become FABLE_OWED lines at closing). Do the same for retries: never Fable.
2. **Heavy tests out of verify:** KW3 (200 runs) and KW4 (p95 latency) full bodies run only under an env flag (e.g. `describe.runIf(process.env.ERP_KW === '1')`); a small smoke version without timing asserts stays in verify. The step checks of S04, S14, S15 and the `workflow-engine` suite command set the flag. Give every other heavy new test (retention 2,500 rows, 121 hook calls, schedules, flow.test.ts) a seconds budget in its brief. S15 measures `pnpm verify` and reports it; fail above 850 s.
3. **Suite timeouts:** S14 and S15 record the measured seconds of the exact `workflow-engine` and `workflow-permissions` commands. S16 sets each timeout to about 2x the reading and checks `timeout >= 1.5 x reading`, not equality. Add `packages/server/test/workflows/flow.test.ts` to the `workflow-engine` command.
4. **Budget donor:** leave `test:pwa` at 340 s. Take the seconds from `kpi:k1` (600 s cap, 65.5 s reading; lower to no less than 420 s). Record the reallocation with readings as a line in `docs/DECISIONS.md`, checked by grep.
5. **`inCommit`:** designed in T08ES03 (outcome type and the call in `workflows-step.ts`, its DECISIONS line there), not S06. S03 also exports one `advanceRun(tx, run, stepRun, outcome)` used by the step job, the wait wake-up, `decideApproval` and `retryRun`.
6. **Integrate step:** add an opus/high `integrate` step after T08ES11 (runs everything together, reviews combined diff, fixes seams, lists brief corrections for S12 onward).
7. **Split** S07 into engine (runner, decideApproval, escalate job, approvals.test.ts) and API (`approvals.*`, `me.get`, isolation inputs, K1 case 6); split S10 into port + route, and `workflowHooks.*` procedures. Use new ids continuing after T08ES18 (or renumber consistently); update SPEC.md accordingly.
8. **Acceptance (S16):** builder edits `suites.json`, runs `--check --extras`, and stops; the gate runs the long checks. A following sonnet-low (or haiku) step writes the readings table from `docs/acceptance/suites.json` and `kpi.json`.

## A. Completeness and architecture

- A1 MUST: register the engine jobs (`workflows.step`, `trigger`, `escalate`, `arm`, `fire`, `cleanup`) with an always-on feature (`core`); check `workflows.*` keys inside handlers (trigger returns at once, step fails `feature_off`, cleanup always runs). `packages/jobs/src/run.ts` 286-289 skips jobs whose feature is off. Tests in `steps.test.ts` and procedure case 10 that switch off `workflows.core` itself.
- A2 MUST: `LIMIT_KEY` in `packages/server-admin/src/procedures/overrides.ts` refuses camelCase keys (`workflows.runsPerMonth` etc.). Give a step (T08ES02 or T08ES18) the fix to accept camelCase segments, with a `- T08ESxx:` line; test in `packages/server-admin/test/overrides` that sets each of the four keys and sees `workflowLimitsOf` return it. (The orchestrator reports the same bug for `config.rolesPerItem` / `config.pageNodes` to the chain session; T08E may fix the regex generally.)
- A3 MUST: verify budget — see decision 2.
- A4 MUST: dependencies — see decision 5; plus T08ES11 depends on T08ES10.
- A5 SHOULD: update `autobuild/SPEC.md`: Q8.70, the T08ES18 row (and new split/integrate steps), step count, the `configuration.md` §7.14 change with its record line and review; remove the contradictions ("no frozen clause changed", "stops if a frozen test fails").
- A6 SHOULD: fix K1 count bounds per step (as of plan order): S07 jobs 18; S09 jobs 20; S10 procedures 95, jobs 20; S11 procedures 101, jobs 20; S13 jobs 21 — recompute after splits/A1. Make `names=` cover procedures too.
- A7 SHOULD: one `advanceRun` — decision 5.
- A8 SHOULD (same as B8): arm every enabled schedule workflow regardless of keys; `startRun` refuses `feature_off` at fire time. Test: key toggled around a publish / switched on after publishing, then schedule fires.
- A9 SHOULD: `runGet` returns only identifiers, branch, status and codes for step output (or declared outputs only when the caller is the run's principal); write the choice as a decision line; test with a hidden field.
- A10 SHOULD: T08ES18 open point 1: apply `coverIssues`' conservative rule (a condition-limited right does not cover an unconditional one) or file as accepted finding with reason. Test that `builder.rollback` / `tenantConfig.rollback` apply the new codes (same as B14).
- A11 SHOULD: integrate step — decision 6.
- A12 SHOULD: suite timeout and flow.test.ts — decision 3.
- A13 SHOULD: S17 review opus/medium; S16's change to another suite's limit gets a DECISIONS line (decision 4).
- A14 SHOULD: T08ES10 builds the hook URL with `tenantDomain()` (docs/HOWTO.md "Build a workspace host"); test that the URL host matches the host the route resolves the tenant from.
- A15 SHOULD: T08ES15 records every accepted or unrepaired item in `docs/security/findings.json` with severity and reason; T08ES17 runs `node tools/checks/findings.mjs --report --write`, then `--report`.

## B. Step design

- B1 MUST: design line ranges in S02-S07, S09-S14 are wrong. Actual: 2.33 at 350, 2.34 at 359, 2.35 at 364, 2.36 at 370, 2.37 at 376, 2.38 at 386, 2.39 at 394, 2.40 at 408, 2.41 at 418, 2.42 at 423, 2.43 at 430; jobs table 993-1000, step runners 1002, route 1020, procedures table from 1023, `commandIdOf` 1051, Client 1054; K1 cases 4-9 about 1100-1111; procedure cases 1-10 at 1132-1153. Correct every range or cite section numbers. Also fix `src/meta.ts` -> `packages/api-contract/src/meta.ts`, `src/config/upgrade.ts` -> `packages/server-admin/src/config/upgrade.ts`.
- B2 MUST: K1 world has no workflow rows. S03 owns `packages/server/test/isolation-inputs/types.ts` (`TenantIds` fields) and `packages/server/test/isolation/world.ts`, seeding for A and B a published workflow, a run and step run, an approval with assignee, a hook, a schedule row (using S01's factories). Later steps list these files under Read and add only fields.
- B3 MUST: `inCommit` — decision 5.
- B4 MUST: add `'workflows'` to `NAMESPACES` in `packages/i18n/src/init.ts` (line 5) — once, in S03 (B15) — and a test in S12 that renders the real catalog and asserts "Workflow started".
- B5 MUST: S10 replay receipt keyed on the matched v1 digest returned by `verifyWebhookSignature`, not the sha256 of the header; `- T08ES10:` line noting the difference from 3.2's column note; test in `hooks.test.ts` and K1 case 8 where a replay with a re-formatted header is refused.
- B6 SHOULD: S04 KW3 crash points: after the store write returns and before `ctx.commit`; `ctx.commit` failing after the effect; same job delivered again after done. Inject with `vi.mock`/`vi.spyOn` like `test/isolation/faults.ts`, no production switch. 200 runs for both a trigger principal and a role principal.
- B7 SHOULD: S02 also exports `principalOf(db, { kind, userId, roleId }, requestId)` (no run needed), used by `principalFor` and by S05. S05's KW5 statement count uses the socket-counting approach of `packages/jobs/test/fixtures/tenant-drain.ts` (pg_stat_statements is not loaded).
- B8 SHOULD: = A8.
- B9 SHOULD: S11 depends on S10; S07 depends on S05 (or creates `packages/server/test/isolation/workflows.test.ts` if missing); S07 Owns `src/workflows/index.ts` for `workflows.escalate` registration.
- B10 SHOULD: = decisions 2, 3.
- B11 SHOULD: checks that cannot fail: mawk lacks `{2,3}` — use `/^###? /`; the HOWTO grep for 'track T08E, not built yet' must join lines first (`tr '\n' ' '`); S08's 'decoded' grep and S18's 'open point N' grep check each file separately (point 3 only in `upgrades.test.ts`).
- B12 SHOULD: split S07 and S10 — decision 7.
- B13 SHOULD: integrate — decision 6.
- B14 SHOULD: = A10 rollback case.
- B15 SHOULD: S03 brief says the namespace is registered in `NAMESPACES` there, once.

## C. Model, effort and cost

- C1 MUST: decision 2.
- C2 MUST: decision 3.
- C3 MUST: decision 4.
- C4 MUST: T08ES13 (retention) builder opus high; review opus high marked as section-12 independent review with Fable second look owed. Add the race (rule 7 deleting a definition a concurrent `startRun` relies on after `on conflict do nothing`) and an "open run of any age is never touched" case to the brief.
- C5 MUST: T08ES06 review opus high as section-12 independent review (Fable owed): email renders as the principal, notify maps userFields to members only.
- C6 MUST: T08ES14 builder opus high; review opus high section-12 (Fable owed) when the diff touches `src/`.
- C7 SHOULD: decision 1.
- C8 SHOULD: T08ES15 builder opus xhigh; keep opus-high review.
- C9 SHOULD: decision 8.
- C10 SHOULD: drop directory-wide `pnpm test packages/server/test/workflows …` re-runs from gates; keep only each step's named test files.
- C11 SHOULD: T08ES17 review opus medium.
- C12 SHOULD: T08ES09 review is a section-12 independent review (opus high, Fable owed).
- C13 SHOULD: every brief: "run `pnpm verify` in the background; it takes about 12 minutes".
- C14 SHOULD: T08ES12 builder sonnet medium.
