# Second look at TUI04S01d: what a changed workflow's fields show, in `workflowUpgradeIssues`

Verdict: **S01d may close, on two conditions**: the full verify runs again (I changed product code after the reviewer's run), and somebody other than me looks at my one-line repair of permission code (part 2; `CLAUDE.md` asks for a review by one who did not write it).
Reason: the reviewer's change does what it says in both directions; I could not break it. Its claim that nothing need be added for a run as a role was true for what such a run reads, but not for which records it picks. That hole is older than this step; I closed it.

## 1. What I found

| # | Finding | How serious | Done |
|---|---|---|---|
| 1 | **Conditions of a service role.** The store evaluates a role's condition over all fields, hidden ones included (`packages/records/src/store/get.ts`, `readAccessOrNull`). The upgrade check judged conditions with the role before "as built", so without the computed fields that are hidden because of what they read. A version that gave the role the condition `total = "x"`, `total` being computed from a field hidden from the role, passed; a tenant-held workflow then runs on exactly the records whose hidden value is "x". The same condition on the hidden field itself was refused, and publishing refuses both (since T07DS03). | Low to medium: a yes or no per record, not the value; needs a template version of that shape. Older than S01d. | Repaired, with a test that was red before |
| 2 | Four faults planted in the reviewer's lines turned no test red (part 3: 9 to 12). The code was right, unproven. | Low | Two tests added |
| 3 | **Left open.** The role keeps its own condition, and the version makes the computed field in it read what is hidden from the role. Run: no issue, for a changed and for an unchanged workflow. The delegation rule refuses this at a tenant's publish, and `configuration.md` 7.14 leaves staff out of that rule, so closing it at an upgrade is a new rule. | Low | Line in `docs/DECISIONS.md` for the chain session |

## 2. What I changed

- `packages/server-admin/src/config/upgrade-check.ts`: `conditionIssues(holder, def)` is now `conditionIssues(seenIn(holder, schema), def)`, plus comments. `coverIssues` is untouched. A condition the role already had still passes, and so does one over fields the role saw.
- `packages/server-admin/test/upgrades/upgrade-check.test.ts`: 3 tests ("second look"). No existing test changed.
- Frozen contract file: `/home/user/System_infra/docs/contracts/configuration.md`, clause 10.7, one sentence at the end of (c); manifest rebuilt. Its record line names `TUI04S01d.review.md`, because the check accepts only names ending in `.review.md`; that report was written before my sentence and does not cover it.
- `docs/THREAT_MODEL.md` (half a sentence in the row) and three lines at the end of `docs/DECISIONS.md`.

## 3. Faults planted, one at a time (92 tests of `upgrade-check.test.ts`)

First run on the reviewer's tests (89), second with mine. After each run the file was put back; the sha256 was compared at the end of each series.

| Fault | Red before | Red now |
|---|---|---|
| 1 the reads that stay are not collected | 2 | 4 |
| 2 a new trigger field is followed too | 1 | 1 |
| 3 the body before is no known side | 2 | 3 |
| 4 staff's version is no known side | 1 | 1 |
| 5 staff's version judged in the whole schema, not the template's | 1 | 2 |
| 6 the body before judged in the new schema | 2 | 4 |
| 7 what is shown taken from the old schema | 3 | 5 |
| 8 trigger fields left out | 1 | 1 |
| 9 a field shown by two fields reported twice | **0** | 1 |
| 10 a field newly read and also shown reported twice | **0** | 1 |
| 11 a body that was off, or ran as a role, counts as known | **0** | 1 |
| 12 staff's version that runs as a role counts as known | **0** | 1 |
| 13 only direct reads count as known | 2 | 3 |
| 14 staff's version counts for a workflow the tenant changed | 2 | 4 |
| 15 my repair taken out / 16 judged on the old schema | - | 1 / 1 |

## 4. Both directions, by throwaway stacks (25 cases, script outside the repository)

- **Too little.** Refused, each field once: a rollup that gains a condition; a computed field on a referenced type; a reference retargeted inside a formula or read directly; a label field that is computed; `trigger.when`; `old.total`; a number counted per a hidden field; a changed trigger type; a workflow that was off, or ran as a role, with a step of the tenant's; a move from the triggering user to a role.
- **Too much.** No issue: unchanged schema; another field added; a field read directly before and now shown, also when the direct read is dropped; a field shown by another path before; a renamed workflow whose staff version shows it in the template's own schema.
- **S01c's answers.** Moving the push down only adds shown fields at the end of the same `run_as_exceeds`; its place before `missing_ref` is the same. None is lost or altered.
- **Run as a role, in the code that runs it** (`workflows/plans.ts`, `render.ts`, `triggers.ts`, `role-access.ts`, `formula/load.ts`, `store/labels.ts`): record, references, history and labels all come from the role's store, which hides such a field, so the run gets a blank and a watched field never matches. The exception is finding 1.
- **Limit of the method, as for an unchanged workflow:** fields are compared, not formulas. A field that showed a yes or no about a hidden value and now shows the value itself reads the same field, so it passes.

## 5. Callers, and the documents

- `workflowUpgradeIssues` is called in `upgrade.ts` only: `planTenantUpgrade` (apply, plan, rollouts, seed) and `upgradeRollbackCheck` (`upgrades.rollback`, rollout rollback). Both refuse on any issue before writing; `upgrades.plan` drops the workflow issues (older, out of scope).
- Contract (c), the threat model row and the reviewer's lines in `docs/DECISIONS.md` say what the code does, except that "run as a role" left out conditions; my lines add that.

## 6. What I ran

- `pnpm vitest run packages/server-admin/test/upgrades`: 112 passed at the start, 115 at the end. With the two publish-check files: 168 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each on the final code (lint failed once on the formatting of my line; `check` ran again after the last document edit). `node tools/checks/frozen.mjs`: ok, 53 files.

## 7. Files read, and what I did not check

- Read whole: `upgrade-check.ts`, `publish-check.ts`, the step's brief, `role-access.ts`, `principal.ts`, `render.ts`, `formula/src/check/plan.ts`, `store/labels.ts`. In part: `upgrade.ts`, `triggers.ts`, `plans.ts`, `classify.ts`, `load.ts`, `computed.ts`, `get.ts`, `workflow-check.ts`, `coverIssues`, the two upgrade test files, `configuration.md` 7.14 and 10.7. `TUI04S01d.review.md` only after my own view; its lines in `docs/DECISIONS.md` I had seen earlier, with the diff.
- Not checked: the full verify, browser suites, the console screen and runbook, `TUI04S01c.md`, `TUI04S01d.md`. Finding 1 was run on the check itself and read in the store's code, not run through a real workflow run.
