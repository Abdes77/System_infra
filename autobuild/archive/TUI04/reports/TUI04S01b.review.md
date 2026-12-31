# Review of TUI04S01b: A template upgrade gives a workflow no more than its publisher may do

Verdict: **S01b may close.** The rule the brief asks for is built, is right, and every fault I planted in it turns a test red. No product code was wrong. Three tests were missing and are added (two for `upgrades.rollback`, one for a template of another tenant), and one for a joint of the merge. The two points the builder left open are real, but nothing reaches them until a template holds a workflow; see part C for the condition.

Verify: exit 0

(`node autobuild/steps/tui04-checks.mjs run TUI04S01b verify`, alone: 2,245 test files and 90,594 tests passed, 34 files and 63 tests skipped, `exit 0 in 3210 s`; `checks verified TUI04S01b` afterwards: `exit 0 in 3210 s, of the code as it is now`.)

## What I changed

| File | Change |
|---|---|
| `packages/server-admin/test/upgrades/upgrades.test.ts` | three tests through the staff API, named "(review)"; three small helpers beside them |
| `packages/server/test/workflows/trigger-reads.test.ts` | one test, "review of the merge: a workflow on a portal role ..." |
| `docs/DECISIONS.md` | one line at the end, "TUI04S01b review" |

No file under `packages/*/src` is changed, and no path of this step's `protect` list. Faults were planted in `packages/server-admin/src/config/upgrade-check.ts`, `.../upgrade.ts`, `packages/server/src/workflows/publish-check.ts`, `.../caller-holder.ts` and `packages/server/src/procedures/workflows.ts` (the last three are protected), each from a copy, one at a time, and put back; after each one `git diff --stat` showed only my test files, and at the end `git status --short` shows the three files of the table and nothing else. No assertion of an existing test was changed.

Frozen contract file changed by the step: `/home/user/System_infra/docs/contracts/configuration.md` (clauses 7.14 and 10.7; record line in `docs/DECISIONS.md`; `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`). The review did not change it. Both new sentences say what the code does.

Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Problems found

1. **Medium, test missing: no test of the rule on the way back.** With the old rule put back, five tests were red and none of them was a rollback. `upgrades.rollback` goes through the same function, so the code was right, but nothing would have shown a rollback path that stopped calling it for this rule. Added: "TUI04S01b rollback (review): the way back to a version in which the workflow ran as the triggering user is refused for the step the tenant holds ..." and "... after an upgrade that moved a tenant-held workflow from a role to the triggering user, upgrades.rollback is judged against nobody ...". Both check that nothing is written.
2. **Medium, test missing: nothing showed that each tenant is judged on its own template only.** Added: "TUI04S01b apply (review): a step that a template only another tenant is on gives the same workflow is no cover ...". Two templates hold the workflow under one id; the other tenant's template has the step as staff's work and is upgraded first; this tenant's step is refused, and the tenant cannot be upgraded to the other template (`CONFIG_FORMAT`, `not_pinned`).
3. **Low, test missing at the joint of the merge.** In `workflowPublishIssues` a portal role is now judged as a role that does not exist by both joined rules (`def` is undefined for it). Taking that out turned nothing red. It changes no right, because the publish is refused with `missing_ref` at `runAs.roleId` either way; it changes which problems the refusal lists. Added the test in `trigger-reads.test.ts`.

Nothing else. The builder's report is accurate; its two "left open" points I ran again (part C).

## A. Faults planted in the step's rule

Tests run: `pnpm vitest run packages/server-admin/test/upgrades` (2 files, 42 tests with mine).

| Fault | Where | Red |
|---|---|---|
| more rights through an upgrade: the old rule, `const wasBody = was?.body;` | upgrade-check.ts | 7: the four "what the tenant added while it ran as a role is refused: ...", "TUI04S01b apply: ...", and two of mine (first rollback test, other tenant's template) |
| the same for writes only | upgrade-check.ts | 4 |
| the same for trigger names only | upgrade-check.ts | 1 |
| the same for reads only | upgrade-check.ts | 2 |
| through a rollback: `rollbackUpgrade` calls `rollback` without its check | upgrade.ts | 3: "T08ES18b rollback: ..." and both of mine |
| through a rollback: a run as a role that was a run as the triggering user is covered by the role as it was, not by nobody | upgrade-check.ts | 3: one T08ES18b review case, "the way back, from the triggering user to the role, is judged against nobody", and my second rollback test |
| through a template of another tenant: the template layers of the first call answer as "the template's own version" for every later call | upgrade-check.ts | 16, among them my test |
| through a template of another tenant: the layer cache keyed by version without the template id | upgrade.ts | 7, among them my test |

Before my tests the first fault was red in five tests, none of a rollback, and no test was about another tenant's template.

Also planted in `triggerWriteIssues` (publish-check.ts), for the builder's two cases in `trigger-reads.test.ts`: an update that needs no read, and an update that is content with a read under a condition. Each: 3 red, the two "TUI04S01b: ..." cases and the review case before them. So those two cases do test the rule, although they pass on the code before this step, as the builder says.

## B. The merge 9d07091e0, the two files joined by hand

**Was a rule lost.** No. For `publish-check.ts`, `procedures/workflows.ts` and `packages/config/src/workflow-check.ts` I took every line each parent added since the merge base (84d043c3e) and looked for it in the merge result. Not found: in `publish-check.ts` four lines of this track and two of main, which are exactly the joined statement; in the other two files only import lines. Everything else of both sides is there word for word.

**publish-check.ts.** Main had `if (role !== undefined && !roleUnusable) serviceRoleIssues(...)`; this track had `coverIssues` plus `conditionIssues(seenIn(schema))` followed by `rolePersonIssues`. Joined: `def` is undefined for no role or a portal role; `serviceRoleIssues(holder, schema, def)` when there is a `def`; then `rolePersonIssues(seenIn(schema), schema, w.body, def)`; `missing_ref` at `runAs.roleId` for a portal role. `serviceRoleIssues` builds the same policy as `seenIn(schema)`, so it is the track's two calls under main's name. Right.

| Fault | Red |
|---|---|
| main's rule out: a portal role counts as usable | 2 (`portal-roles.test.ts`) |
| main's rule out: no `serviceRoleIssues` | 26 in 6 files |
| main's rule halved: `coverIssues` only, the conditions not judged | 5 in 4 files |
| this track's rule out: no `rolePersonIssues` | 12 in 2 files |
| both orders: `rolePersonIssues` before `serviceRoleIssues` | 1 (`publish-refusal-reader.test.ts`) |
| the joint: a portal role keeps its `def` | 0 before, 1 with the new test |

What the order changes: only the order of the entries inside the one `run_as_exceeds` message, which the builder shows as a list. The codes, the paths and whether the publish is refused are the same. The order as merged (the role first) is the one the function's comment and the upgrade check have.

**procedures/workflows.ts.** Main moved the caller's rights into `workflows/caller-holder.ts` (`callerHolder`); this track's rule is `starterOf` in `runItems`. They stand in different procedures and share no statement, so there is no order between them to try.

| Fault | Red |
|---|---|
| main's rule out: `workflows.check` judges nobody | 5 (`check-procedure.test.ts`) |
| this track's rule out: `starterOf` always names the person | 1 (`procedures/workflows.test.ts`) |
| this track's rule weakened: a read under a condition is enough | 1 (the same test) |
| `callerHolder` takes the request's policy instead of the published one | 0 |
| `callerHolder` answers "not checked" for a request without a user | 0 |

The last two were run on five files (check-procedure, procedures/workflows, webhooks, formulas, builder-formulas), not on the whole set. The fourth is no fault in rights: a preview reads records with the published roles (`context.ts`, configuration.md 8.3; a preview as roles only narrows), so both policies decide the same; for the same reason `runItems` may use `t.policy`. The fifth is out of reach today: the only request with neither a user nor staff is an API key's, which has no grant and reaches none of the three procedures. I wrote no test for either; both are main's own file, which the merge took unchanged. Named here for main's owners.

**Callers.**
- `callerHolder`: `workflows.check` (workflows.ts:789), `formulas.check` (formulas.ts:350), `roleIssues` of `webhooks.create/update/resume` (webhooks.ts:163, `?? NOBODY`). No other.
- `startedBy` of a run is given out only by `runItems`, to `workflows.runs` and `workflows.runGet`. It is written by `startButton` (the clicker), `jobs/workflows-trigger.ts` (who saved the record), `schedules.ts` and `hooks.ts` (null). `ai/proposals.ts` compares it with the proposal's own person and gives out a run id only. `plans.ts:377` makes it the variable `trigger_user`, which the publish check judges.
- The step's one changed function, `workflowUpgradeIssues`: `planTenantUpgrade` (upgrade.ts:179) and `upgradeRollbackCheck` (upgrade.ts:284). `planTenantUpgrade`: `upgradeOne` of `applyUpgrade` (`upgrades.apply`, rollout waves, `tools/seed`, `tools/perf/rollout-run.ts`), `planOne` of `upgrades.plan`, `planCandidate` of rollout planning. `upgradeRollbackCheck`: `rollbackUpgrade` (`upgrades.rollback`, `rollbackRollout`). `commitVersion` with source `upgrade` is called in one place only, after the check.

**Does anything new on main hand on who saved a record to somebody who may not read it.** I found nothing.
- The assistant's starts call `startButton` with the caller's own context: a button start, whose person is the one who clicked and who must read the record. Its record writes go through the caller's own store.
- API keys: the key's context has no user and no grant (`api-keys/access.ts`). It cannot call `workflows.runs`, `runGet` or `check`. A record it writes has no person, so `trigger_user` is empty and no workflow that runs as the triggering user starts (`triggers.ts:275`).
- Webhooks out: the payload is the record as the endpoint's role reads it now; a record the role cannot read is not sent, a deleted one only to a role that reads every record of the type or to an address that already had it (`webhooks/events.ts`). Who may set a role on an endpoint is judged by main's `serviceRoleIssues`. Webhooks in start runs with no person (`hooks.ts:450`).
- The portal: a portal user who saves a record starts no workflow that runs as them (`triggers.ts:287`); in a run as a role they are `trigger_user`, which the publish check judges as before. A portal role has no grant, so no portal user reads runs; `workflows.check` refuses a portal role as recipient or approver.

Read, not run: the outgoing webhook and API key paths (no fault planted there; they are not part of the joined files).

## C. The two points left open in docs/DECISIONS.md

Each run again on `workflowUpgradeIssues` in a scratch test (deleted): all answered no issue.

**1. The template's own version covers by record type and field.** A real way to more than the publisher's rights, in three shapes:
- (a) The template's step mails `{{ subject }}` as a role. The tenant's patch sends that mail to another address. The next template version runs the workflow as the triggering user: the subject of every ticket a wider user saves goes to the publisher's address.
- (b) The template's step writes a field as a role; the tenant's patch writes another value (empties the priority). After the same move every saved ticket comes into the view of a publisher who reads only tickets without a priority.
- (c) The tenant's patch set the run to the triggering user; a later template version adds work meant for the role's reach. Weaker: what leaves goes where staff sent it.

Severity: medium, as finding 1 of the rights review, and for the same reason: only a template release of that shape opens it, and the publisher cannot bring one about. Shapes (a) and (b) are the very move this step is about, so the step's title is true only for what the tenant added, not for what the tenant changed in a step of staff's. The brief told the builder to keep this as configuration.md 10.7 has it, and text and code agree, so leaving it was right for this step. A check I made on the side: a patch replaces a whole step, so a template version that adds a placeholder to a step the tenant redirected does not reach the tenant's step; without a change of what it runs as, nothing leaks this way.

Smallest closure: in the branch for a run as the triggering user, the template's own version covers only when it runs as the triggering user itself, and only at a step the tenant left as the template has it. One sentence in 10.7.

**2. A body that was disabled before still covers.** A real way, and wider than the first in what it gives. Publishing never judges a disabled workflow. A member who may edit workflows patches a template workflow that ships switched off (a mail of any field to an own address). When a later template version switches it on, the upgrade finds the tenant's steps in the body before and counts them as covered: run as a role, with everything that role reads, though nobody was ever asked whether the publisher holds that role; run as the triggering user, with everything a wider user reads. Scratch run for both: no issue. If the tenant switches it on, publish judges it in full; only staff's switch-on skips the judgment.

Severity: medium. It needs a template that ships a workflow switched off and a later version that switches it on.

Smallest closure: a body that was not enabled before covers nothing (run as a role: judged against nobody). It also refuses an `upgrades.rollback` to a version in which such a workflow was on, which is the conservative side the other rollback rules already take.

**Must they be closed before a `workflows.*` key goes on.** Not for the key itself. Both need a workflow in a template layer, and no shipped template holds one (`templates/crm`: none; no seed adds one). They must be closed, or accepted by the owner in writing, **before the first template version that holds a workflow is published while a tenant has a `workflows.*` key**. That condition lies in the future and is easy to forget, so I recommend closing both in a small follow-up step of this track before it is merged (about twenty lines in `upgrade-check.ts`, tests, one sentence in 10.7, its own independent review). Until then the finding of SPEC section 3 should not be written down as closed "at a template upgrade" without this reservation. The line is in `docs/DECISIONS.md`.

## Seen and not followed (older than this step)

- `upgrades.plan` does not return the workflow issues of a plan; staff see this refusal at `upgrades.apply` and in rollout planning.
- At an upgrade an unchanged workflow is not judged when only the template's schema changes (`if (!changed) continue`, and the test "a disabled workflow, and an unchanged one while the template changes the schema, are not judged"). A template version that drops a field with the key `trigger_user` would so give an unchanged tenant workflow the person. Read, not run. SPEC section 3 names this case for publish; at an upgrade it is staff's change.
- The upgrade check has no rule for a portal role. No right follows from it: a run as a portal role ends `role_gone`.

## D. What I ran and what I read

**Ran** (PostgreSQL started first; one at a time; no server started):

| Command | Result |
|---|---|
| `pnpm test packages/server-admin/test/upgrades packages/server/test/workflows/trigger-reads.test.ts` (as the builder left it) | 3 files, 94 passed |
| scratch test of the open points (a copy of the helpers plus six cases; deleted) | six cases ran; results in part C |
| `pnpm vitest run packages/server-admin/test/upgrades` with my tests | 2 files, 42 passed |
| the same, once per fault of part A (eight faults) | red as in the table of part A |
| `pnpm vitest run` on 42 files (`packages/server/test/workflows`, procedures `workflows`, `webhooks`, `builder`, `builder-portal-roles`, `formulas`, `api-keys`, `packages/config/test/workflow-check.test.ts`), no fault | 540 passed, 2 skipped |
| the same 42 files, once per fault: portal role out, service role out, conditions out, person out, order swapped, portal role keeps its `def`, `workflows.check` judges nobody, `starterOf` out | red as in part B |
| `pnpm vitest run packages/server/test/workflows/trigger-reads.test.ts` with my test, then with three faults | 56 passed; 1, 3 and 3 red |
| five files, three faults in `starterOf` and `callerHolder` | 1 red, 0, 0 (part B) |
| `node tools/checks/frozen.mjs` (twice) | `frozen ok: 53 frozen files match the manifest` |
| `pnpm exec biome format --write` and `biome lint` on the two test files | no fixes needed after formatting |
| `node tools/verify.mjs --only typecheck` | ok in 38.7 s |
| `node tools/verify.mjs --only lint` | ok in 13.8 s |
| `node tools/verify.mjs --only check` | ok in 95.3 s |
| `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades` (the step's check, twice) | 37 files, 444 passed, 2 skipped |
| `pnpm kpi:k2 --gate` | `K2: 100% (22533 of 22533 matrix cases pass, 0 fail` |
| `node autobuild/steps/tui04-checks.mjs run TUI04S01b verify`, then `wait` | `exit 0 in 3210 s` |
| `node autobuild/steps/tui04-checks.mjs verified TUI04S01b` | `exit 0 in 3210 s, of the code as it is now` |
| `git show`, `git diff`, `git status`, `git log`, `git merge-base`, `grep`, `sed` to read | as quoted above |

The two skipped tests of the step's check were skipped before this step as well. The session was paused once by the account's limit after the full verify had ended; PostgreSQL was down afterwards and was started again, the tree was unchanged, and `verified` confirmed the run.

**Read:**
- `autobuild/steps/TUI04S01b.md`, `autobuild/SPEC.md` sections 3, 6 and 7, `autobuild/reports/TUI04S01b.md`, `autobuild/reports/TUI04S01.rights-review.md`, this step's entry in `autobuild/plan.json`, the head of `autobuild/steps/tui04-checks.mjs`
- `git show 08c69182c`, `git diff 9d07091e0 86745cdd0`, `git show 9d07091e0` for the three files, each against both parents and against the merge base
- `packages/server-admin/src/config/upgrade-check.ts` and `upgrade.ts` (whole), `packages/server-admin/src/procedures/upgrades.ts` (105 to 200), `fleet/rollouts/plan.ts` (420 to 465), `fleet/rollouts/control.ts` (300 to 335), the head of `config/template-store.ts`
- `packages/server-admin/test/upgrades/upgrade-check.test.ts` and `upgrades.test.ts`
- `packages/server/src/workflows/publish-check.ts` (the head, 60 to 130, 196 to 300, 486 to 525, 772 to 918), `caller-holder.ts`, `role-access.ts`, the merge's changes of `principal.ts`, `triggers.ts` and `render.ts`
- `packages/server/src/procedures/workflows.ts` (175 to 195, 284 to 372, 770 to 975), `webhooks.ts` (1 to 215), `formulas.ts` (192 to 196, 335 to 356)
- `packages/server/src/webhooks/payload.ts` and `events.ts`, `api-keys/access.ts`, `ai/proposals.ts` (255 to 290), `context.ts` (the preview rules), `packages/config/src/format/stack.ts` (205 to 235)
- `packages/server/test/workflows/trigger-reads.test.ts` (1 to 147, 383 to 512, 560 to 700), `portal-roles.test.ts` (1 to 140), `check-procedure.test.ts` (the preview case)
- `docs/contracts/configuration.md` 7.14 and 10.7 as the step changed them, the row of `docs/THREAT_MODEL.md`, the end of `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` line 4455, the file list of `templates/`
