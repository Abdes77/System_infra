# Review of TUI04S01c: What a template's own version, or a workflow that was off, no longer covers at an upgrade

Verdict: **S01c may close, with the change of this review.** As the builder left it, it could not: the way the builder reported as "left open" is real in all three shapes, and in a fourth. It is closed here by the strict rule the chain session set. With it I find no way left for a workflow whose body or role an upgrade or a rollback changes to get more rights than its publisher. **One older way is left, outside this step by its brief:** a workflow whose body and role do not change is not judged when the template only changes the schema under it (part D).

Verify: exit 0

(`node autobuild/steps/tui04-checks.mjs run TUI04S01c verify`, alone and detached: 2,245 test files and 90,637 tests passed, 34 files and 63 tests skipped, `exit 0 in 2896 s`. Afterwards `checks verified TUI04S01c`: `exit 0 in 2896 s, of the code as it is now`. No product file changed after the run.)

## Problems found

1. **Medium (real, same severity as the two points this step closes): what one step hands to another was not followed.** The builder's rule let the template's own version answer for each step the tenant left alone. Run on the builder's code, each of these gave no issue at all, on `workflowUpgradeIssues` and through the staff API (`upgrades.apply` wrote the upgrade, `upgrades.rollback` answered 200):
   - (a) the tenant's changed mail sends out the saved answer of staff's untouched `ai` step, which read a field;
   - (b) staff's untouched mail takes its address from the tenant's changed step. I ran it with the answer of a `callConnector` step, the shape the builder had read but not run;
   - (c) the tenant opens staff's condition, so staff's untouched update runs for every record;
   - (d) not in the builder's list: the tenant changes only `start`, so the run begins behind staff's condition. The rule per step never looked at `start`.
   - The same in a run as a role: the person who saved the record, named in staff's untouched `ai` step, and a record type the role cannot read that the next version makes staff's trigger (a role's run without trigger fields and condition starts for records the role cannot read).

   **Closed.** The template's own version now covers only when the tenant left the workflow's `trigger`, `start` and `steps` exactly as the template has them. A changed `name`, `description` or `enabled` is no such change. A workflow the tenant changed in any of it is judged whole as his, exactly as a workflow of his own is. The rule is applied to everything the template's version answers for, in both kinds of run. I did not find the rule wrong. Its cost: a tenant who changed one step is refused for what staff's other steps newly do, and a changed order of the steps counts as a change.
2. **Low, test missing: rollout planning.** With `workflowIssues` left out of `planCandidate` (`fleet/rollouts/plan.ts`) no test turned red. A wave would still have refused the tenant, so no right followed, but the plan would have shown it as ready. Test added.
3. Nothing else. The builder's two closures (the template's version only when it runs as the triggering user itself; a body that was off covers nothing) are right and every fault in them turns tests red. The builder's report is accurate about what it built; its "Left open" section and its per-step wording are replaced by this review.

## What I changed

| File | Change |
|---|---|
| `packages/server-admin/src/config/upgrade-check.ts` | `sameWork` decides once per workflow whether the template's version speaks; the code of the rule per step is taken out (`partsLeftAlone`, `partOf`, `inPart`, `partReadKey`, `TRIGGER_PART`); comments |
| `packages/server-admin/test/upgrades/upgrade-check.test.ts` | 15 new tests in "review: a workflow the tenant changed anywhere is judged whole as the tenant's"; 12 assertions and 3 titles changed (below) |
| `packages/server-admin/test/upgrades/upgrades.test.ts` | 3 new tests "TUI04S01c review, apply / rollback / rollout"; 9 assertions changed (below) |
| `docs/contracts/configuration.md` | clause 10.7: the two sentences that stated the rule per step |
| `tools/contract-frozen.json` | by `pnpm contract:record` |
| `docs/THREAT_MODEL.md` | the one clause of the row "A workflow as a way to act beyond one's rights" |
| `docs/DECISIONS.md` | five lines at the end: the record line and four "TUI04S01c review" lines |

Frozen contract file changed (by the step and by this review): `/home/user/System_infra/docs/contracts/configuration.md`, clause 10.7 only. `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`.

No path of this step's `protect` list is changed. `upgrade.ts` and `fleet/rollouts/plan.ts` are unchanged (faults were planted there from a copy and put back). Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row. `autobuild/state.json` was modified before I started and is not mine.

**One thing done differently from the task's words.** "Correct its record line": I left the builder's record line (sha256 `0c0cea27…`) as it is and appended a new one, because `docs/DECISIONS.md` only gets new lines at its end. The check reads the last record line of a file, which is the new one; it names the builder's line as replaced.

### Existing assertions changed (21), each because it stated the rule per step

In every one the same tenant was refused before and is refused now; the list of issues grew and nothing was taken out. Each expected that staff's trigger (or, against nobody, staff's names) still answered in a workflow whose step the tenant had changed.

`upgrade-check.test.ts`, each gains `missing_ref ["trigger.typeId"]`:
- "what the tenant added while it ran as a role is refused": "a step that empties a field of the trigger's record", "a mailed {{ subject }}", "a mail that names who saved the record" (3)
- "a mail sent to another address" and "another value written", each: "is refused when the template moves the workflow from a role to the triggering user" and "is refused when the workflow was off and runs as the triggering user when switched on" (4)
- the same two, "is judged against nobody when the workflow was off and runs as a role when switched on" (2): the mail also gains `invalid_formula` (`unknown_name` at its body), the written value also `missing_ref` for its `values` key. These two state the older cover by name in a role's run, which the strict rule replaces as well (DECISIONS, third review line).
- "staff's version covers a step only at that step: ...", now titled "staff's version covers nothing of a workflow the tenant changed: the same read in another step of staff's is no cover" (1)
- "a step left alone is covered for what it does in staff's version, ...", now titled "a step left alone behind one the tenant changed is judged as the tenant's, by what the changed step makes of it" (1)
- "a body that was off names nobody: ..." (1)
- Title only, assertion unchanged: "run as a role, staff's version names who saved the record only in a workflow the tenant left alone" (was "only at a step the tenant left alone").

`upgrades.test.ts`, each gains `missing_ref ["trigger.typeId"]`:
- "TUI04S01b apply: ...", "TUI04S01b rollback (review): the way back to a version in which the workflow ran as the triggering user ...", "TUI04S01b apply (review): a step that a template only another tenant is on ..." (3)
- "TUI04S01c apply: an upgrade that moves a workflow from a role to the triggering user ...", both cases (2)
- "TUI04S01c apply: a workflow patched while it was off ...", both cases, and "TUI04S01c rollback: ...", both cases (4); the two "run as a role" cases also gain `invalid_formula` (`unknown_name` at the mail's body).

No test that expected no issue changed.

## A. The step's tests and the faults

`pnpm vitest run packages/server-admin/test/upgrades` as committed: 2 files, 67 passed. With this review: 85 passed.

**On the builder's code, the three faults the brief names:**

| Fault | Red |
|---|---|
| the template's version covers a changed step (`partsLeftAlone` takes any step with a known id) | 12 of 67 |
| it covers although it runs as a role (`staffBody = staffs?.body`) | 1 |
| a body that was off covers (`judged = was?.body`): upgrade and rollback | 12, among them both "TUI04S01c apply: a workflow patched while it was off" and both "TUI04S01c rollback" |

**The builder's rule itself, against this review's tests:** 23 unit tests red (all 15 new ones answered `[]`) and the three new API tests red (`ok: true` at apply, 200 at rollback, `planned` in the rollout).

**On the code as it is now:**

| Fault | Red of 85 |
|---|---|
| the template's version covers a workflow whose step the tenant changed (`sameWork` ignores `steps`) | 34 |
| ... whose first step he changed (ignores `start`) | 2 |
| ... whose trigger he changed (ignores `trigger`) | 2 |
| the same steps in another order count as the same | 1 |
| it covers although it runs as a role | 1 |
| a body that was off covers (upgrade and rollback) | 17, apply and rollback through the API among them |
| run as a role: the person is covered by the template's version of a changed workflow | 2 |
| run as a role: the names of the template's version cover in a changed workflow | 6 |
| too strict: a changed name, description or `enabled` counts as a change | 22 |
| `upgradeOne` writes although the workflow check has issues (`upgrade.ts`) | 9 |
| `rollbackUpgrade` goes back without its check (`upgrade.ts`) | 6 |
| rollout planning ignores the workflow issues (`plan.ts`) | 0 before, 1 with the new rollout test |

Each fault was planted alone from a saved copy and the copy put back; after each `cmp` said identical, and `git status --short` at the end lists only the seven files of the table above and `autobuild/state.json`. `git diff --stat` for `upgrade.ts` and `fleet/`: empty.

**Callers of `workflowUpgradeIssues`**, followed in the code:
- `planTenantUpgrade` (`upgrade.ts:179`): `upgradeOne` of `applyUpgrade` (`upgrades.apply`; a rollout's wave, `fleet/rollouts/waves.ts:275`; `tools/seed/index.mjs:319`), `planOne` of `upgrades.plan` (drops the workflow issues: older, part D), `planCandidate` of rollout planning (`plan.ts:430`, blocks the tenant with the issues).
- `upgradeRollbackCheck` (`upgrade.ts:284`): `rollbackUpgrade` (`upgrades.rollback`; `rollbackRollout`, `fleet/rollouts/control.ts:317`, which lists `workflow_issues`).
- No other. Every path that writes an upgrade or its rollback goes through one of the two.

## B. The way the builder left open

Judged real (problem 1) and closed. Proof, each failing on the code before my change:
- on the function, for a move from a role to the triggering user and for a switch-on: "(a) his changed mail sends out the saved answer of staff's untouched ai step", "(b) staff's untouched mail takes its address from his changed step", "(c) he opens staff's condition, so staff's untouched update runs for every record", "he makes staff's second step the first, past staff's condition"; "the steps in another order are a change"; the two "run as a role: ..." cases;
- through the staff API: "TUI04S01c review, apply", "TUI04S01c review, rollback", "TUI04S01c review, rollout" (case (c)); each also checks that nothing of the refused tenant is written and that a tenant who never patched the workflow is upgraded, rolled back or planned.
- nothing refused too much: per way, "upgrades when the tenant changed only its name, its description or whether it is on, or nothing" (moved to the triggering user, switched on, and staff's workflow shipped off that the tenant switched on).

What staff's `runAs` covers is unchanged: a run as the triggering user only by a version that runs as that user, a role never by the template.

## C. After the change

| Command | Result |
|---|---|
| `node tools/verify.mjs --only typecheck` | ok in 15.7 s |
| `node tools/verify.mjs --only lint` | ok in 11.5 s |
| `node tools/verify.mjs --only check` | ok in 74.3 s (`frozen` and `contract` among the checks) |
| `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades` | 37 files, 487 passed, 2 skipped |
| `pnpm kpi:k2 --gate` | `K2: 100% (22533 of 22533 matrix cases pass, 0 fail` |
| `node autobuild/steps/tui04-checks.mjs run TUI04S01c verify`, then `wait` twelve times | `exit 0 in 2896 s` |
| `node autobuild/steps/tui04-checks.mjs verified TUI04S01c` | `exit 0 in 2896 s, of the code as it is now` |

## D. Verdict, what is left, what I ran and read

**May S01c close:** yes, with this review's change. Every "Done when" item of the brief holds; where the brief speaks of the single step, the strict rule stands in its place.

**Is any way left for a workflow to have more rights after an upgrade or a rollback than its publisher:**
- For a workflow the write makes new or changes (its body, or its role): none that I found. A tenant's part of a workflow only ever changes by a publish, which judges the whole workflow against the publisher; an upgrade or rollback then lets it do only what it did before while it was on and ran the same way, or what the template's version does when the tenant left all of the work alone.
- **Yes, one, older and outside this step** (brief, "Out of scope"; the review of S01b, "Seen and not followed"): a tenant-held workflow whose body and role do not change is not judged at all when the template only changes the schema under it. Run in a scratch test (deleted): a tenant's own workflow, run as the triggering user, that mails `{{ trigger_user }} {{ note }}`; the new template version drops the field `trigger_user` and replaces the field `note` by another under the same key. Answer: no issue. The same workflow with only its name changed is refused for both reads. Publishing judges this case; the upgrade does not. It needs a template version of that shape and no shipped template has one. It should be closed, or accepted by the owner in writing, before such a version is published while a tenant has a `workflows.*` key. Written in `docs/DECISIONS.md`.
- Not a right: `upgrades.plan` does not return the workflow issues (staff see them at apply and in rollout planning), and the upgrade check has no rule for a portal role (such a run ends `role_gone`).

**Ran** (PostgreSQL was already running; one at a time; no server started; nothing I started is left running):

| Command | Result |
|---|---|
| `pnpm vitest run packages/server-admin/test/upgrades` as committed | 67 passed |
| the same, once per fault on the builder's code (3) | 12, 1, 12 red |
| the same with the new rule and the old expectations | 21 red, each a refusal with a longer list |
| `pnpm vitest run .../upgrade-check.test.ts` with the builder's `upgrade-check.ts` put back | 23 red, 41 passed |
| `pnpm vitest run .../upgrades.test.ts -t "TUI04S01c review"` with the builder's file put back | 2 red (apply `ok: true`, rollback 200); later the rollout test red the same way |
| `pnpm vitest run packages/server-admin/test/rollouts packages/server-admin/test/upgrades` with the planning fault, before my rollout test | 12 files, 142 passed: nothing red |
| `pnpm vitest run packages/server-admin/test/upgrades`, once per fault on the code as it is now (12) | as in part A |
| `ERP_SLOW_TESTS=1 pnpm vitest run packages/server-admin/test/rollouts/rollback.slow.test.ts` | 4 passed |
| `pnpm vitest run packages/server-admin/test/rollouts packages/server-admin/test/contract packages/server-admin/test/tenant-access` | 13 files, 158 passed |
| two scratch tests of the older open point (deleted) | result above |
| `pnpm exec biome format --write` and `biome check` on the three code files | one test file formatted, no finding |
| `pnpm contract:record`, `node tools/checks/frozen.mjs` (three times) | one line printed and recorded; `frozen ok` |
| the commands of part C | as there |
| `git diff`, `git show`, `git status`, `git log`, `grep`, `sed`, `cmp`, `pgrep` to read | as quoted |

**Read:**
- `autobuild/steps/TUI04S01c.md`, `autobuild/SPEC.md` sections 2.5 (end), 3, 6 and 7, `autobuild/reports/TUI04S01c.md`, `autobuild/reports/TUI04S01b.review.md`, this step's entry in `autobuild/plan.json`, the head of `autobuild/steps/tui04-checks.mjs`
- the step's diff `654d20340..9912d60c7` whole
- `packages/server-admin/src/config/upgrade-check.ts` and `upgrade.ts` (whole), `procedures/upgrades.ts` (100 to 200), `fleet/rollouts/plan.ts` (1 to 150, 173 to 189, 343 to 470, 540 to 576), `fleet/rollouts/control.ts` (255 to 345), `fleet/rollouts/waves.ts` (260 to 300)
- `packages/server-admin/test/upgrades/upgrade-check.test.ts` (whole), `upgrades.test.ts` (400 to 916), `packages/server-admin/test/rollouts/plan.test.ts` (1 to 262, 300 to 430), the head of `rollback.slow.test.ts`
- `packages/server/src/workflows/publish-check.ts` (120 to 150, 276 to 918), the head of `triggers.ts` and its lines 186 to 285
- `packages/workflow/src/schema.ts` (whole), `steps/ai.ts`, `steps/email.ts`, the shapes of `steps/condition.ts` and `steps/callConnector.ts`, `shapes.ts` (the template, formula and step base shapes)
- `docs/contracts/configuration.md` 7.15 and 10.7, the row of `docs/THREAT_MODEL.md`, the end of `docs/DECISIONS.md`, `docs/HOWTO.md` "How to change a frozen contract", `tools/checks/frozen.mjs` (1 to 300), `docs/ARCHITECTURE.md` lines 4407 and 4455, `vitest.config.ts` (the slow tests)
