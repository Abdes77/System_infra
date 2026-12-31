SOUND WITH REPAIRS: no MUST, five SHOULD. By reading and static checks only; no test ran.

# TS6B: independent review of the merge of main 5067f0a71

Reviewed: merge d165b5a3c (parents ad0ac9937 and 5067f0a71) and the repairs up to 622b481fe. My findings were formed before I read `TS6BmergeMain5067f.md`. North America is closed, and the opening of a hosted region is refused by name (`OPENING_WAITS_FOR`); that is why N1 is no MUST.

Changed frozen contract file: `docs/contracts/tenancy.md` (merge line 1e698245..., `docs/DECISIONS.md:16025`).

## Findings

**N1, SHOULD (a MUST before North America opens). Events of tenant payments are lost for another region, not only late.**
`autobuild/FINDINGS.md:784` (TS6B-F15), `docs/RUNBOOK.md:4251`; cause in `packages/server/src/tenant-payments/events.ts:211` and `look.ts:518-531`.
- Both texts say that the looks settle these payments, late. The daily run compares only payments of the last 3 days, those with a refund pending or changed in the last 3 days, and those refunded in the last 30 days. Open payments have their own looks.
- Scenario: a customer of a tenant in `na` pays; on day 20 their bank opens a dispute, or the tenant gives the money back in Stripe's own dashboard. The event reaches the EU and gets `404` until Stripe gives up. No look asks for this payment again. The workspace shows it as paid, and no administrator is told of the dispute or its last day to answer.
- Loudness: one line `region.misrouted` a minute with the database id. It has no event type, no tenant and no alarm. Before the repair it was a 500 with an alarm. This is enough only while the region is closed.
- `404` itself is right by `docs/HOWTO.md` ("Add an open webhook route"); a 200 would lose the event at once.
- Smallest repair: correct the two texts, so that whoever closes F15 does not take the daily look for a net; add the route to the RG-1 lines of `docs/THREAT_MODEL.md` (805 to 809), beside Meta's.
- Test case, for the repair of F15: a `charge.dispute.created` for a payment 20 days old of a tenant of `na`, delivered to the EU, ends as `dispute = open` in `na`.

**N2, SHOULD. The new exception of the region rule in `ci-workflow` lets a step through that pulls and builds.**
`tools/checks/ci-workflow.mjs:92-101` (`putsUp`).
- `putsUp` asks that each line with `vercel` contains `deploy --prebuilt`. It does not ask that the line does nothing else.
- Scenario, run here on a copy outside the repository: the run of "Deploy the client app" becomes one line, `vercel pull ... && vercel build ... && vercel deploy --prebuilt ...`. The step now builds with variables nobody compared. The check says only that the file differs from its copy; no region rule speaks. Changed in the file and its copy together, the rule is silent, which its head comment says must not happen. The literal in `ci-workflow.test.ts` would still be red. Before the merge the rule refused this step.
- Otherwise the exception is right: it is needed by main's split into build and deploy, and the last build before it must be the EU client's, whose step compares.
- Smallest repair: `if (putsUp(s) && !builds(s) && built && ...)`.
- Test case: in "the North American step of job deploy", that one line in place of the deploy step expects `must run "node tools/deploy/region-env.mjs --region eu"`.

**N3, SHOULD. Three repairs have no test that would turn red without them.**
- `packages/jobs/src/schedules.ts:200`, the case "the list of the regions cannot be read". `region-loops.test.ts` covers only a database known to be served elsewhere; `schedules-outage.test.ts` fails the read of the tenants, not of the list. Test case: a queue of `na1`, region `na`, a process that never read the list, and `databases_list` failing: `runSchedules` answers `claimed: 0` and `next_run_at` is unchanged; when the list answers, the same schedule is claimed once.
- `packages/server-admin/src/fleet/signin-rules.ts:74` and `tools/signin/rules.ts:108-124`, "a database without a usable credential is not left out". No case of `signin-rules.test.ts` has such a registry row. Test case: an active registry database without an `admin` credential and with one tenant: the rule throws ("not every workspace"), the command counts it under `not read` and exits 1.
- `packages/server/src/routes/payments-pay.ts:139`. The host stage normally answers first, so this is a second line of defence. Test case: a tenant whose host is served here and whose database is of another region: `GET /api/pay/<token>` answers `404`, no 500 and no report.

**N4, SHOULD, low. The version of a database is recorded without a look at the lock.**
`packages/db/src/migrate.ts:695-698`.
- Main asks `requireLock` before the work after the files. This track's `finish` (`recordVersion`) comes later, after `maintainParts`, and is not guarded.
- Scenario: the connection is cut between two statements of the parts' upkeep, and the driver reconnects without an error. A newer run takes the lock, applies its files and records them; then the older run writes the count and hash it had read before. `platform.database_versions` shows the older state until the next release. The release gate is not deceived, because it reads each database itself.
- Smallest repair: `await requireLock(sql, holder);` before `planned.finish`.
- Test case, in the manner of `lock-lost.test.ts`: cut after the last statement of the parts in a run with `--all`; expect one "was lost" line and one record, written after the lock was taken again.

**N5, SHOULD, low. The time limit of job `migrate` does not cover the repeated wait for the lock.**
`packages/db/src/migrate.ts:703-716`, `.github/workflows/ci.yml:336-337`.
- Each new try after a lost lock may wait the full 20 minutes again, up to 5 times. That is 120 minutes for one database; the job is ended after 90.
- Scenario: a connection that is cut again and again while another run holds the lock. GitHub ends the job in the middle and the sentence that names the database is never printed. Nothing is damaged, since each file is safe to repeat, and `deploy` does not start.
- Smallest repair: measure the wait from the first try (`ms` less the time already waited), or say in the comment that the 20 minutes count for each try.
- Test case: a lock held by another session and a run cut twice with `lockWaitMs: 300`: it ends within about 300 ms of waiting in all.

## The questions of the brief

- **The two changed expectations in `packages/server/test/regions/handoff.test.ts`: neither is weakened.**
  - Without a key: the early refusal and the method list on the platform address are gone, but the test now follows both hand-offs to their redeem. The other member is refused there with no cookie and a spent token, and the founder gets in. It still proves that no tenant database is read.
  - A stored policy without its key: from "gets in" to "refused", in both regions. This is stricter and follows clause 6.5.
- **A saved sign-in policy without its key.** `handoffPolicyFor` answers null for every workspace served elsewhere. The redeem reads the row in its own region, and `founderAtRedeem` helps only with policy version 0. No other caller of `policyOf`, `savedPolicyRow` or `networkRefuses` runs on the platform address for a named workspace. The join as git made it would have opened the other region's database; the repair was needed.
- **SSO.** `routes/sso.ts` has main's `reliesOnSso` way in and the track's `WrongRegionError`. Main's `busySeconds` covers the dropped `TenantBusyError`.
- **`archive-drop.ts`.** The lease (main) and the database's own id (track) both hold. The id is asked on the connection that drops, and its refusal is no `DatedPartsError`, so it cannot be taken for "dropped before".
- **`ci.yml`.** Equal to its copy byte for byte; `generated-migrations.yml` and `finder-catalogue.yml` too, by the check. Every step that migrates, gates or deploys waits for `steps.release.outputs.go`. `DATABASE_SECRET_KEYS` is in the two steps that read it, not in the installation. A rollback stays possible: a database ahead of the build is only a warning of the gate.

## Checked and found right

- Lines lost: for every file both sides changed (95), I compared by script the lines each parent added with the head. What is missing is reworded, joined with the other side's text or named in the report. No test case, permission, grant, clause, alert code or check entry is gone. No acceptance time limit is longer than main's among the changed ones.
- Conflicted files read against both parents: roles, `client-role.extras.json`, `client-functions.test.ts`, `platform-api.ts` inputs, both catalogs, `tools/checks/index.json`, `egress-allow.json` (the Neon file moved, and its entry with it), `lifecycle/{auto,delete,export,alert-rules}.ts`, `procedures/delete.ts`, `restore/engine.ts`.
- Deletion: `other_region` is asked in the procedure before the posted documents, in `mayDelete` at both looks, and in `dueSql`, so `deletion_stuck` does not name such a tenant.
- Main's new code: every added `getTenantDb`, `openTenantPool`, `authDb`, `commandEnv`, `sweep_tenants` and list of databases. Tenant databases are opened through the guarded ways only. The staff walks go by the platform's index and `getTenantDb(..., 'admin')`. `billing-meter` and `door-clean` touch the platform database only; a deployment without a Stripe key leaves the pass open for the other.
- Migrations: no number twice; no function is redefined by both sides, so `provision_tenant` stays that of 3111 with the region of the signup. Main's files change nothing the regions or the registry rest on.
- Contract: 54 frozen hashes match; both parents' frozen files are all there. `tenancy.md` 6.2 is main's, 6.3 the track's, and the clauses on regions stand. The rewritten record of 06820b61 names its parents and an existing review.
- `servesTenantsOf` before the claim: the staff role passes always, and the control plane serves `main` without the list, so today's only database never waits for it.
- Run here, all green: `frozen` (also `--reviewed`), `region-sweeps`, `ci-workflow`, `migrations`, `url-can-parse`, `assistant-actions`, `pnpm typecheck` (from its cache). No conflict marker is left.

## Needs a test run to know

- Everything with a database. First: `packages/jobs/test/{region-loops,schedules-outage,sleep}.test.ts`, `packages/server/test/regions`, `packages/server/test/isolation`, `packages/db/test/migrate` (with the slow files: main's lost lock together with `--all`), `packages/db/test/lifecycle/archive-finish.test.ts`, `packages/server-admin/test/{fleet,lifecycle,restore,export-delete}`, `packages/server/test/{auth,sso,tenant-payments}`.
- The migrations of both sides applied in order on an empty database, and main's on one that already has 3010 to 3115.
- `pnpm check` as a whole with `deploy-build`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm verify`.

# Second round

SOUND WITH REPAIRS: no MUST, two SHOULD (one medium, one low). Read: `git diff 877f09afa4 bd0dce4598`, that is f26d5e96e3 (N1 to N5), 75f1635f4f (briefs and plan) and bd0dce4598 (C17 (c)). By reading and static checks; no test ran.

No frozen contract file changed in this round.

## Findings

**M1, SHOULD, medium. The migrator's secrets now reach a machine on which code outside the lockfile has just run.**
`.github/workflows/ci.yml:487-507` (the look stands after "Build the client app"), `docs/DECISIONS.md:16033`.
- Until now job `deploy` had no secret of a database. The new step gets the migrator's address and `DATABASE_SECRET_KEYS`, which opens the stored credential of every database. Job `migrate` gives them to a machine that has only run the locked installation. Here `pnpm dlx vercel` has run twice before (pull and build of the client): the version of the tool is fixed, what it depends on is not in our lockfile.
- Scenario: a dependency of that tool is taken over. During the build it changes a file under `node_modules` or `packages/db/src` in the same checkout. The next step runs that file with the secrets in its environment.
- The env of one step is the right place, but it is no wall. Main's own line says so for the release token (`docs/DECISIONS.md:14378`: "it is no wall, because they work in the same machine and folder"). The comment in `ci.yml` and the new line in DECISIONS read as if it were one.
- Main asked for this place ("right before Note the release", 14380), so the builder did what the finding says. The gain over a place before the build is small: the admin and the North American app are built after the look in any case.
- Smallest repair: put the look between "Ask whether a newer commit is live" and "Build the client app", in the workflow, its copy and the `deploy-*` fixtures, with a line in DECISIONS that the window grows by one build. `checkLastLook` and `ts6b-checks.mjs ci` accept that place already; the rule "right before it notes the release" and the literal in `ci-workflow.test.ts` change with it. If the place stays, say the remaining risk in DECISIONS and in `docs/THREAT_MODEL.md`.
- Test case: a rule beside "deploy gives the migrator's secrets to that look and to nothing else": no step before the look runs `pnpm dlx`.

**M2, SHOULD, low. Two of the deleted files are proof that is still pointed to.**
- `suites-cases.mjs.txt`: the 31 planted cases of the check `suites` are now nowhere in the tree, and the check runs only at TS6BS15. I ran them on bd0dce4598 in a scratch clone: 31 of 31 as expected, so nothing is broken today. Smallest repair: one sentence in ORCHESTRATOR_NOTES, "TS6BS15": the cases are in 877f09afa4, `autobuild/wip/suites-cases.mjs.txt`, and run again when that check changes.
- `two-users-*`: they are the keeper's and still stand in `main`, so the landing of this track deletes them there. Their cases are covered: K4R2 wrote both anew in `e2e/two-users.spec.ts`, and the finding is closed. But `autobuild/reports/keeper-repairs-2.two-users.md:65-70` still sends the reader to them. Say it in the pull request's text, or leave the files to their owner.
- `restore-chosen-id.*` stays, rightly: its finding is open.

## The repairs of N1 to N5: all five hold

- **N1**: FINDINGS, RUNBOOK, THREAT_MODEL, DECISIONS and `set.mjs` now say "lost" and name the windows of the daily look correctly. The repair and test of F15 are named.
- **N2**: `!builds(s)` is in; the one-line step has its case.
- **N3**: each new case would be red without its repair. The list that cannot be read: `claimed: 0` and `next_run_at` unchanged, then exactly one run. The database without a credential, for the alert and for the command. The pay address.
- **N4**: `requireLock` stands before `finish`; the case cuts the connection during the parts.
- **N5**: the wait is added up over all tries. A try that ended with "held too long" leaves the loop, so its time need not be counted. With nothing left the lock is still tried once.

## The briefs and the plan

Compared: the briefs, `plan.json`, the notes and `ts6b-checks.mjs` of 877f09afa4 **with `briefs-6.patch` applied**, word by word against bd0dce4598. The patch applies whole, and nothing of it is missing.

- **Nothing lost or loosened.** TS6BS14c and TS6BS14d change line numbers, the comparison's date and added sentences only. Every line number I looked up is right in this tree, and every path they name exists but the two files TS6BS14c makes.
- **Stricter**: `plan.json` and TS6BS15 ask "not worse" against two baselines, and K1 not below main's cases. TS6BS14d forbids the new ring in every step of `ci.yml`. TS6BS15 names main's red `test:e2e`, does not raise its limit, and a second stop is `BLOCKED`. `ts6b-checks.mjs ci` asks for the look in `deploy` and for two fixtures more.
- **TS6BS16**: the one line on TS6BS14b became a list that holds all of the old one, with the three other headings. `BLOCKED` without a heading is no trap: TS6BS14b's own brief asks for all four. C17 and F16 are to be reported as closed with the rule's title, and with what remains.
- The gates' test files, the time limits and the caps are unchanged. The numbers hold here: 12,596 and 15,851 s for 112 suites; `report.mjs` and `--floor` complain of `test:e2e` alone.

## C17 (c)

- **What it had to do** (security review, C17, C3 and F16, sequence B): look at the databases again between the gate and the deploy commands. It does, and it stands before the note, so a red look leaves no release noted.
- **Fails closed**: `behind`, `changed`, `unreachable`, a credential that does not open and an unreadable platform database exit 1, and no later step but "Note how the release ended" runs without success; that one asks for the id of the note, which does not exist then. `ahead` stays a warning, so a rollback goes on. 10 s to connect and 10 s a statement, four at a time, well within the 60 minutes.
- **Secrets**: in the env of that step alone (but see M1); the rule in the test refuses them elsewhere in the job.
- **The check**: `checkLastLook` compares condition, command and env whole and refuses any further key of the step. I planted five changes on copies: a `shell:` that ignores errors and a bare `vercel --prod` before the look are refused. It does not see a deploy by a third-party action (`uses:`); the literal in the test would.
- **Fixtures**: `deploy-without-gate` and `deploy-gate-after-deploy` differ from the live file by that step alone and give exactly their one rule. The seven older ones hold the step and still differ by their own fault only. File and copy are equal byte for byte.
- What remains (an opening in the minutes after the look) is said in DECISIONS.

## Needs a test run to know

- The new cases: `packages/db/test/migrate/lock-lost.test.ts`, `packages/jobs/test/region-loops.test.ts`, `packages/server-admin/test/fleet/signin-rules.test.ts` (it puts an active database into the shared test database for a moment: watch files that walk every database beside it), `packages/server/test/regions/pool-guard.test.ts`, `tools/signin/test/rules.test.ts`, `tools/checks/test/ci-workflow`.
- The new step on GitHub.

# Third round

SOUND: no MUST, two SHOULD (both low). Read: a97b327036, `git diff 3f7cd69b68 c6c77e3361`, and the join 3f7cd69b68 with `--remerge-diff`. By reading, comparing files and trying the one pattern of T1 by itself; no test, check or database command ran, because a long run was using this tree.

## Findings

**T1, SHOULD, low. The check's list of foreign commands misses forms with an option in between.**
`tools/checks/ci-workflow.mjs:73-74` (`FOREIGN`).
- The pattern wants the second word right after the first. Tried by itself, it does not match `pnpm --silent dlx x`, `pnpm --package=a dlx x`, `npm --yes exec x`, `yarn create x`, `pnpm install --no-frozen-lockfile`, `pnpm install x`, `pnpm update x` or `curl ... | sh`. One of these in a step before the look passes `checkLastLook`. It reads no `uses:` either (said in the second round).
- Nothing gets through today. The live file must equal its copy, and the copy must equal the literal in `ci-workflow.test.ts` ("say what was reviewed, key by key"). Somebody would have to change all three. The rule in the test also finds every `dlx`, wherever its options stand.
- Repair: allow options between the two words, add `yarn create`, and count an installation that is not exactly `pnpm install --frozen-lockfile`. Test cases: `pnpm --silent dlx some-tool` and `pnpm install some-tool` beside the three of `refuses %s before the last look`. Or say in the comment that the list names the usual forms and that the literal is the wall.

**T2, SHOULD, low. Three notes still call a repaired test red.**
`autobuild/HANDOVER.md:11`, `autobuild/PAUSED.md:27`, `autobuild/steps/ORCHESTRATOR_NOTES.md:108`.
- FINDINGS now says TS6B-F9 is repaired by main in ebd081779a. That is right: the commit is in this history and gives the owner run the time of the ticks. The notes still speak of `stack.slow.test.ts` as red in the last week of a month, so a true failure there would be waved through.
- Repair: take F9 out of the three notes.

## M1 and M2: both hold

- **M1, the place**: in job `deploy` the look stands after "Ask whether a newer commit is live" and before "Build the client app". Before it run only the gate, the three pinned actions, `pnpm install --frozen-lockfile` and `release.mjs ask`; the first `pnpm dlx` comes after it.
- **M1, the check**: `checkLastLook` takes the first step that is foreign or deploys, and wants the whole look before it. A job that deploys and has no look is still refused; a job that only builds is left alone, as before. The new fixture `deploy-gate-after-build` is the old place, and it is refused.
- **M1, the documents**: ARCHITECTURE, RUNBOOK, DECISIONS, the briefs of TS6BS15 and TS6BS16 and the notes tell the new place. DECISIONS names the price (the window is longer by one build) and says that a step's `env` is no wall.
- **M2**: the cases of `suites` are back as `autobuild/steps/ts6b-suites-cases.mjs`. Against the old file only the frame changed: a scratch clone that is removed, a count, and exit 1 when a case ends otherwise. The cases themselves are the same. I did not run it. The four `two-users-*` files are byte for byte those of main 5067f0a71.

## Secrets

The migrator's two addresses and `DATABASE_SECRET_KEYS` stand in the `env` of that one step of job `deploy`, not in the job's. The rule "deploy gives the migrator's secrets to that look and to nothing else" is unchanged.

## Is a test loosened? No

- The rule of the look dropped "the next step notes the release", which the move makes impossible. It now asks for the look before the first `dlx`, `vercel` or note, which is stricter. Four cases are new: three commands before the look, and a `pnpm dlx` before the question. The literal moved with the file.
- `ts6b-checks.mjs ci` asks for more: before the first `dlx`, and a sixth fixture.
- `registry-rows.slow.test.ts`: no expectation changed; `summary.errors` and the failed rules must still be empty. The client's real app answers `/api/signin/options`, as in `signin-rules.test.ts`, and every other call goes out. A question to a wrong host would still fail, because `askClientMethods` compares the host in the answer. The spy is taken back also when the tick fails.
- `kpi.json`: K1 has 4569 cases (main 4280, the track 4035) and K2 24383 (23904 and 23864), 0 failed. More tables, procedures and jobs are covered than on either side.

## Copies and fixtures

`.github/workflows/ci.yml` and `tools/checks/ci-workflow/ci.yml` are equal byte for byte. The 10 `deploy-*` fixtures differ from the live file by their own fault only.

## The join 3f7cd69b68

- `docs/DECISIONS.md` was the only conflict. Counted line by line against both parents and their base: every line of both sides is there, as often as it should be, and no conflict mark is left. Lines of one parent that are missing were removed or reworded by the other one.
- The join also adds `autobuild/HANDOVER.md`, which is in neither parent. It is a note only.
- No frozen contract file differs between the main side and the join, or between the join and c6c77e3361. The record of `docs/contracts/tenancy.md` names the sum the file has.

## Needs a test run to know

`tools/checks/test/ci-workflow`, `registry-rows.slow.test.ts` (ERP_SLOW_TESTS=1), `node autobuild/steps/ts6b-suites-cases.mjs`, and the step on GitHub.
