# Second look at TUI04S01c: the review's rule in `workflowUpgradeIssues`

Verdict: **S01c may close.** I found no way for a workflow whose body or role an upgrade or an `upgrades.rollback` changes to get more rights than its publisher, and no way for a tenant's change of a workflow body to count as untouched. I changed no product file and no test, so I ran no verify; the tree is as I found it, plus this report.

Not holes, but to be known before closing (details in part 3):
- **New with the review, safe side:** an upgrade can pass and its own rollback be refused, for a tenant who changed one step (run, part 3.1).
- **The older way the review left is wider than it says:** it has a second half, in which the tenant's own schema entry decides what staff's new step reads (run, part 2).

## 1. The rule, as I read the code before the reports

`packages/server-admin/src/config/upgrade-check.ts`, whole, with `publish-check.ts`, the workflow body schema, the patch units of `merge.ts`, `rewritePatch` and `planUpgrade` of `diff.ts`, and the store's rollback.

- A workflow body has seven members: `name`, `description`, `enabled`, `trigger`, `runAs`, `start`, `steps` (strict schema). `sameWork` compares `trigger`, `start` and `steps`; `runAs` and `enabled` are each judged on their own. Nothing of the body is left out.
- The template's version compared with is the template layers of `after` with an empty tenant document: the new version at an upgrade, the target version's own pins at a rollback (`runPublishCheck` builds each side from its own pins).
- A tenant's part of a workflow changes only by a publish, which judges the whole workflow. An upgrade only rebases it (`rebasePatch` keeps the tenant's units). So at an upgrade everything new is staff's, and the rule only has to decide whether staff's new work may be combined with the tenant's standing patch. It allows that only when the patch touches no trigger, first step or step.
- `upgrades.rollback` only goes to the version right before the newest upgrade (`rollbackUpgrade`: `not_upgraded` otherwise), so a rollback after a rollback, or over two upgrades, does not exist on this path.
- Compared by deep equality: another key order in a step is the same work; another order of the steps, another spelling of a formula (`{{subject}}`), or `start` taken out are a change and the workflow is judged whole (all four run).

## 2. Tried to break it (scratch tests on the function, deleted afterwards)

| Tried | Answer | Judgement |
|---|---|---|
| Tenant renamed the workflow and retargeted a template reference field; staff's new step reads through it; moved to the triggering user | refused, `run_as_exceeds` for the field of the tenant's target type | right: reads are resolved in the tenant's schema |
| The same, the tenant holds **no entry of the workflow**, only the retargeted field | **no issue** | the older way, second half (below) |
| Tenant's own unchanged workflow (role run and triggering-user run) names `trigger_user`; the template drops the field with that key | no issue | the older way, as the review describes it |
| Tenant's own unchanged workflow reads `box.code`; the template retargets `box` to a type with a `code` | no issue; refused as soon as the body also changes | the older way |
| Tenant changed only `runAs`, to a role of his own; staff's next version names the person and a hidden field | no issue | as clause 10.7 has it: "runs the same way" is asked only of a run as the triggering user. The role stays bounded by what the workflow ran as before, and the steps are staff's. I found no gain in it |
| Tenant switched on a workflow staff ship off; staff's next version adds a read of a hidden field (triggering user), or of the person (role) | no issue | as the review's own test states; the same before this step. The tenant chooses only that it runs, never what it does |
| A raw patch that sets a step to the template's own step in another key order, or `start` to the same value | no issue | right: the same work |
| Tenant holds only the service role: switched on, moved from a role to the triggering user, a new step on the same role | no issue | right |
| Several upgrades in a row | read, not run | what an upgrade lets through as staff's stays staff's; any later change by the tenant goes through publish, which judges the whole body |

**The older way (task point 5).** Severity: **low.** It needs all of: a publisher with the right to publish configuration but narrower data rights; a template version of one particular shape; and the workflow already enabled. The tenant cannot bring the template version about.
- First half, the review's: the tenant's own workflow does not change; the template version changes what a name in it means (a field dropped and another under its key, `trigger_user`, a reference retargeted, a label or computed field changed).
- Second half, not in the review or in `docs/DECISIONS.md`: a template workflow the tenant has no entry of is skipped before anything is judged ("staff's work alone"). The tenant's entry on a template field (target), record type (label field) or computed field then decides what staff's new step reads. Publishing judges the mirror case (schema changed under an unchanged template workflow); the upgrade does not judge this order. It is less severe than the first half: the tenant controls no step, so where the value goes is staff's choice.
- **Nothing shipped reaches either half.** The only shipped template, `templates/crm`, has no workflow object and no field with the key `trigger_user`; feature keys start off. The condition the review wrote in `docs/DECISIONS.md` (close or accept before the first template version that changes the schema under an enabled workflow) should name both halves.

## 3. The opposite: what is refused although nothing new is given

All on the safe side; none is a right.

1. **New with the review: an upgrade that passes and cannot be rolled back.** A tenant changed step A of a template workflow; the new version takes a read out of staff's step B. The upgrade passes; `upgrades.rollback` is refused `run_as_exceeds` for step B's read, though the target is the very stack that was live before the upgrade. Run for a triggering-user run (a field) and a role run (the person). The builder's code and the code before this step both let that rollback through. The brief accepts a refused rollback only for a body that was off. Cost: a bad template version cannot be taken back for such a tenant (`rollbackRollout` lists it as `workflow_issues`). Worth a decision line by the chain session; not a reason to hold the step.
2. **New with the review:** a role-run template workflow the tenant changed in a step is refused `missing_ref ["trigger.typeId"]` at any upgrade that touches it (staff add a description) when its trigger's type was hidden from the role before too. The builder's code did not refuse it. A tenant's own workflow of that shape is refused the same way since T08ES18b (run), so "judged as a workflow of his own" holds.
3. Recorded by the builder in `docs/DECISIONS.md`: renamed (or given a description) only, off, run as a role, switched on by the next version: refused against nobody. The same workflow run as the triggering user passes.
4. Older (T08ES18b, unchanged): an untouched template workflow that staff move from the triggering user to a role is refused when the tenant has any entry of that role, even a rename (judged against nobody). Without an entry of the role it passes.

## 4. Planted faults, each alone from a saved copy

`pnpm vitest run packages/server-admin/test/upgrades` (85 tests) per fault; after each the copy was put back and `sha256sum -c` said OK.

| Fault | Red |
|---|---|
| only the steps and the first step compared, not the trigger | 2 |
| the first step not compared | 2 |
| not what it runs as (`staffBody = staffs?.body`) | 1 |
| the comparison always true | 38 |
| extra: the steps not compared | 34 |
| extra: a body that was off covers (`judged = was?.body`) | 17, apply and rollback through the staff API among them |

## 5. Callers of `workflowUpgradeIssues`

Two, both in `upgrade.ts`; no other in `packages`, `apps`, `tools`, `templates`.
- `planTenantUpgrade`: `upgradeOne` of `applyUpgrade` throws on any issue before `commitVersion` (`upgrades.apply`, a rollout's wave in `fleet/rollouts/waves.ts`, `tools/seed/index.mjs`); `planCandidate` of rollout planning blocks the tenant with the issues; `planOne` of `upgrades.plan` drops them (a preview only; older, known).
- `upgradeRollbackCheck`: `rollbackUpgrade`, under the store's lock (`upgrades.rollback`, `rollbackRollout` in `fleet/rollouts/control.ts`).
- `commitVersion` with `source: 'upgrade'` is called only by `upgradeOne`.

## 6. What I ran

| Command | Result |
|---|---|
| `pg_ctlcluster 16 main start` | already running |
| `pnpm vitest run packages/server-admin/test/upgrades packages/server/test/workflows/trigger-reads.test.ts` (first, and again at the end) | 3 files, 141 passed, both times |
| the upgrades suite once per planted fault (6) | as in part 4 |
| scratch test `packages/server-admin/test/upgrades/zz-second-look.test.ts`, 9 cases of probes (deleted) | as in parts 2 and 3 |
| the rollback probe with `upgrade-check.ts` of `HEAD` and of `HEAD~1` put in, then the saved copy put back | both: no issue at the rollback |
| `node tools/checks/frozen.mjs` | `frozen ok: 53 frozen files match the manifest` |
| `git status --short`, `git diff HEAD --stat` at the end | the same eight changed files and `TUI04S01c.review.md` as at the start, 410 insertions and 106 deletions |

No typecheck, lint, check or verify: nothing changed. No server started; no process of mine is left.

## 7. What I read

- `autobuild/steps/TUI04S01c.md`; clause 10.7 of `docs/contracts/configuration.md` as changed, 7.15; the diff of `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`, `tools/contract-frozen.json`. The clause, the threat-model row and the decision lines say what the code does.
- `packages/server-admin/src/config/upgrade-check.ts` (whole, and its versions at `HEAD` and `HEAD~1`), `upgrade.ts` (1 to 340), `procedures/upgrades.ts` (105 to 135), `fleet/rollouts/plan.ts` (415 to 460)
- `packages/server/src/workflows/publish-check.ts` (whole); `packages/workflow/src/schema.ts`, `refs.ts`; `packages/config/src/format/stack.ts` (1 to 330), `merge.ts` (units, `applyPatch`, `rebasePatch`), `diff.ts` (95 to 270), `workflow-check.ts` (150 to 330); the store's `runPublishCheck` and rollback
- the diff of both test files; the helpers and the TUI04S01b and TUI04S01c cases of `upgrade-check.test.ts`
- after forming my view: `autobuild/reports/TUI04S01c.review.md` (whole), the head of `TUI04S01c.md`, "Seen and not followed" of `TUI04S01b.review.md`. The review's account matches what I found; its fault counts for the four faults I repeated are the same.

## 8. What is left

- For the chain session: a decision line on the rollback of part 3.1; the second half of the older way added to the open point in `docs/DECISIONS.md`. I wrote neither: I was to touch only this report.
- Older, not this step's, not rights: `upgrades.plan` drops the workflow issues. Read, not run: `rollbackUpgrade` reads the newest version outside the store's lock, so a publish that lands between that read and the rollback would be rolled back with the upgrade; the workflow check itself still runs under the lock on the stack that is really published.
- Not done: no test through the staff API of my own (the probes were on the function); no full verify.
