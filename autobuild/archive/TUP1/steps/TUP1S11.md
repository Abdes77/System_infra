# TUP1S11 · Who comes back counts anew (the rest of TUP5-F6)

## Outcome

Who leaves the company, comes back and leaves again has 30 days from the second leaving, also when they arranged nothing in between and no run of the sweep met them. Today their personal things can go 30 days after the FIRST leaving (the open half of TUP5-F6). The chain session asked for this repair.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything on the merged head after TUP1S12, whose last gate asks for it. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- No test is skipped, loosened, retried or run less often, and no limit is raised.
- Labels of the report stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S11: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

- packages/server/src/personal/sweep.ts; `markPersonal` in packages/db/src/personal.ts; packages/server/test/personal/sweep.test.ts (`back 1`) and packages/db/test/personal-users-table.test.ts
- the hooks `afterAddMember`, `afterAcceptInvitation`, `afterRemoveMember` and `recordChange` in packages/server/src/auth/instance.ts; packages/server/src/sso/membership.ts; packages/server/src/scim/provision.ts; the members that packages/server-admin/src/auth/tenant-restore.ts puts back
- autobuild/FINDINGS.md: the two lines of TUP5-F6; docs/REQUIREMENTS.md section 12

## Owns

- packages/server/src/auth/instance.ts and packages/server/src/personal/ (what the repair needs); packages/server-admin/src/auth/tenant-restore.ts only if a restore needs it; packages/server/test/personal/return.test.ts (new)
- autobuild/FINDINGS.md (a line added), docs/THREAT_MODEL.md, docs/ARCHITECTURE.md (the sentences that call the rest open)

## Do not change

The `protect` list. No assertion is weakened.

## What to do

1. **Red first.** Write the case before the repair and see it fail: noted as gone, made a member again, arranged nothing, removed again before any run of the sweep, then a run 31 days after the FIRST leaving: their layout is still there; 30 days after the run that noted the second leaving it is gone.
2. **The repair.** The likely place: the change that records `member.add` takes `gone_since` off in the same transaction, on every way to become a member (invitation accepted, single sign-on, directory feed, a new workspace, a restore that puts members back). Look first whether each way really passes there, and list them on the line `Ways in:`, each with what covers it. A better place is yours to choose; say why.
3. It goes by `ownRows` (tenant and user), writes no row for somebody who has none, changes no mark and not `swept_at`, and must not fail or slow a joining that succeeds today. Mind the lock order of a forgetting (`forgetPersonal`). No new table, column or migration.
4. The line `- TUP5-F6, <date> (TUP1S11; REPAIRED): ..` in autobuild/FINDINGS.md, new; the old ones stay. The sentences in docs/THREAT_MODEL.md and docs/ARCHITECTURE.md that call the rest open.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/return.test.ts 'return=3'` passes: `return 1: ..` the case above, `return 2: ..` every way in that a test can go, `return 3: ..` somebody without a row gets none, and another tenant's and another user's row stay as they are
- `pnpm test packages/server/test/personal packages/db/test/personal-users-table.test.ts` and the test files of joining you find with `grep -rln "member.add\|acceptInvitation\|ensureMembership" packages/server/test` pass
- typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other); `node tools/checks/frozen.mjs --reviewed` passes; `surface TUP1S11`, `surface track` and `owed` of tup1-checks.mjs pass
- The report has `Red first:` (what each new case said before the repair), `Ways in:` and `Callers:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers. (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:`, `Planted:`, `Callers:`, `Read:`. You start no whole run. This step touches how somebody becomes a member: judge it as a change of permissions (docs/REQUIREMENTS.md section 12): can it be used to keep things of somebody who left for longer than 30 days, to touch another tenant's or user's row, or to stop a joining? Is a way in missing on the line `Ways in:`?

Faults: the repair taken back; the repair without the tenant in its condition, then without the user; the repair in one way in only; the repair as an insert that makes a row.
