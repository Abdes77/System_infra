# TIP8S09c: Installing among roles that are held, and the repair

## Outcome

An install by a person passes when it gives nobody more than that person may give, and is refused only when it does: TIP8S09 refuses every case where a changed role is in somebody's hands. Assignments that a rollback left behind are taken off before their role comes back. The system can repair: put layers back and raise lowered ones in one version.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## What is there already

The first builder of this step built all of it and stopped, rightly: this brief replaces two rules of TIP8S09 and forbade in the same breath to change the cases that hold those two rules. That is corrected here. The whole work, the corrected cases included, stands in `autobuild/failed/TIP8S09c.patch`; the former report is `autobuild/reports/TIP8S09c.md`, and the lines `TIP8S09c` in `docs/DECISIONS.md` are in place. **Begin with `git apply autobuild/failed/TIP8S09c.patch`, read every hunk against this brief as your own work, and correct what is wrong.** What is missing is the three cases under `held:` below, `pnpm kpi:k1 --gate`, the whole verify and a new report in place of the former one.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.807
- the report of TIP8S09; `packages/server/src/industry/{install,roles,holders,changes}.ts`
- `docs/design/part-48.md` lines 41 to 54 (D2), 67 to 78 (D5, D6)
- `packages/config/src/delegation-check.ts` whole; `packages/server/src/delegation.ts` whole
- `packages/permissions/src/server/index.ts` 60 to 215 (`setUserRoles`); `packages/server/src/auth/left-roles.ts` (the rules of a role write)
- `packages/server/src/workflows/publish-check.ts` 1 to 25 and the moved `workflowUpgradeIssues` (what a workflow of a template is judged against)

## Owns

`installRoleIssues` in `packages/config/src/delegation-check.ts`; `packages/server/src/industry/{install,roles,holders,changes}.ts` and lines in `industry/index.ts`; tests `packages/config/test/layers/install-roles.test.ts`, `packages/server/test/industry/{widened,revived,repair-call}.test.ts`; `delegationIn` exported from `packages/server/src/delegation.ts`. **And these cases of TIP8S09, which hold the two rules that this brief replaces**: in `packages/server/test/industry/held.test.ts` the six cases with a role people, an API key or a webhook hold, a role given between plan and version, a role that comes back while a key names it, and the assignments after a rollback; in `packages/server/test/isolation/industry-changes.test.ts` case 4. In them the acting person becomes somebody who does not cover the change, so that each refusal is still demanded; staff get the places in the answer; the rollback case demands `revoked`. No case goes, no refusal is dropped, no title loses its count.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks, those of TIP8S09 included, but for the cases named under "Owns"; nothing in `templates/crm`.

## Interfaces and rules

- **A new version that widens a role somebody holds** (in place of rule (a) of TIP8S09). `installRoleIssues(before, after, { heldRoleIds, assignedRoleIds })` beside `roleDelegationIssues` calls that function and judges nothing itself; it only makes its input. Of `after`: a role that was not live before is taken out (giving it is judged when it is given); a role that is not in `assignedRoleIds` stands as it was in `before`; the rules of the remaining roles for a type the stack before did not have are taken out, **typed tables too** (`newTypeIds` knows only types stored as `json`). `assignedRoleIds` are all of `assignedRolesOf`, every place: members, API keys, webhooks, portal users, the directory's map, default roles of a connection, workflows and waiting runs. Issues refuse an acting user's install before anything is written, with `exceeds_own_rights`; for staff and signup they are in the answer (`widened`). It is asked again in the transaction of the version.
- A workflow the change itself brings is our own work and is judged as at an upgrade, by `workflowUpgradeIssues`; say in the report what a module's workflow that runs as a role may do, for the reviewer of TIP8S17.
- **Old assignments never come back to life** (in place of rule (b)). A rollback leaves the rows of `tenant.user_roles`; a role that is not live gives nothing. After the plan is judged and before the version is written, rows of members with roles that this change brings and that are not live now are taken off, the acting person's own too, for a user, staff and signup: through `setUserRoles` with its audit row (taking away a role that is not live needs no rights). They stand in the answer as `revoked`; giving one again means naming it in `roles`, where it is judged.
- The taking off stands in `retireDeadAssignments(db, actor, roleIds)`, and its `exists` under the lock of the write in `noDeadAssignments(tx, roleIds)`: a row found there starts this part anew. **Both are exported by `industry/index.ts`**: upgrades and rollouts use the same two (TIP8S12, S13).
- A role of that kind in **any other place** of `assignedRolesOf` (an API key, a webhook, a portal user, the directory's map, a connection, a run) refuses a user's install when the person does not cover it (`uncovered`, for a portal role with the audience `portal`), with `role_still_assigned` and the places; for staff it stands in the answer. Nothing is taken off there: a key or an address is somebody's to end.
- `uncovered` counts for an acting person the roles they hold and the admins' roles given just now, never one that was only revived.
- **TIP8-F09-2** is settled for this step: for an API key two `window:` cases show that the version is compared. The other writers are not code of this track and are not touched. **The repository is public: no pushed file, this step's report, decisions, comments and tests included, describes how that point could be used, nor names their files and lines.** The chain session has it.
- **The repair**: `by: { system: 'repair', restored?: true }`, and `upgrade?: Pin[]` for it only (any other caller: `invalid_shape`, since people upgrade through `upgrades.*`). It adds, raises and activates in one version, and always names in `activate` the pack that is active now.
- **A repair can always be tried again.** For it nothing of the call is compared: not `expectedVersion`, `add`, `upgrade` nor `activate`. A row that is not `written` or `done` is planned anew with the content given now, an `undone` one too; it never answers `CONFLICT` or an old refusal. A `written` or `done` row goes on or answers as for everybody, so twice is once. For everybody else only `expectedVersion` is left out (TIP8S09).
- For a repair old assignments are kept: they were right when the layer left. **But after a tenant restore (`restored: true`) they are taken off as for staff**: `user_roles` is itself restored, and may bring back a row that was dead at that moment and was taken off since.
- **Hard rule (design D5): the roles of a module never give anybody more than the acting person may give.** Only `covers` with `withDelegation` (`packages/server/src/delegation.ts`) and `roleDelegationIssues` (`packages/config/src/delegation-check.ts`) decide it; no second judgment is written, and a doubt is a refusal. The one exception is the system giving `for: "admins"` roles to holders of `manageMembers`, and only through `systemAdminRoles`.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `widened:` 12 (a base role people hold gets a rule on a customer type: refused; the same for staff: listed; a base rule under `when` on a new type: passes; on a new type on a typed table: passes; an unheld `choose` role the person does not cover: the install passes and giving it is refused; a role nobody holds; and refused for a role that stands only in the directory's map, only with an API key, only with a webhook, only with a portal user, only in a workflow's `runAs`, only in a waiting run)
- `revived:` 9 (rollback, then added again: the old `choose` role is off and named; named again and covered: given; named and not covered: refused; a repair keeps it; a repair after a restore takes it off; a row written between the look and the lock: taken off too; and refused when the person does not cover it and it stands in the directory's map, with an API key, with a portal user)
- `upgrade:` 3 (a repair adds two layers and raises a third in one version; the active pack stays active; a user or staff with `upgrade` is refused)
- `try again:` 5 (a repair stopped after `planned`, then with another `add`, `activate` and `expectedVersion`: done with the new content; an `undone` one: planned anew; a `done` one: the stored answer and no second version; a `written` one: only its roles; a user's command with other content: `CONFLICT` as before)

- `held:` three more, in both storages: somebody who covers the change installs it although people hold the role, and it is in `widened`; the same person is refused as soon as one held role gets something they do not cover; after a rollback and a new install a person who is no admin does not have their old module role again, and `rolesOf` shows it

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S09c').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s09c-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S09c verify exit $?"' > .tmp/tip8s09c-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s09c-verify.log | grep -q "^TIP8S09c verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s09c-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S09c.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F09c-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S09c:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- all named tests pass in both storages where a version is written, and those of TIP8S09 with no line changed but in the cases named under "Owns" (the gate counts them again)
- `pnpm kpi:k1 --gate` exits 0 with 0 leaks
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The job and the staff door (TIP8S09b); the later look that calls the repair (TIP8S11); upgrades (TIP8S12).
