# Notes for the orchestrator of track TS6B

Rewritten on 24 December 2026 with the plan of the join (autobuild/PLAN_REVIEW.md, "Replan for the join with TS7B"). TS6BS01 to TS6BS13 are done. T11F is in main. Track TS7B (regions, b0c04a8bf) and main b069e2035 are merged into this branch by hand before the next step starts; TS7B is **not in main yet** and lands before this track.

TS6BS13 · **TS6BS13a** (J1, the join) · **TS6BS13b** (J2, known regions) · **stop B** (the security review) · TS6BS14 · **main with pull request 220 joined** (prepared) · **TS6BS14a** · **TS6BS14b** (the repairs, in three parts) · **TS6BS14c** · **TS6BS14d** (who may be `erp_dispatch`) · TS6BS15 · TS6BS16 · closing

The stop is not known to `ab.mjs`. When a step passes its last gate, `gate` issues the next step in the same command, so it is made with `ab.mjs pause` **before** that gate: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; `current` is then null, the tree is clean, and after `resume` the next step gets
`current.base` = the HEAD of that moment, so commits made in between (a merge, the review report) are not in the next step's diff. A pause for another reason (the owner, a usage limit) that falls into a stop does not replace its steps.

`plan.models` was haiku, sonnet, opus on purpose: the ladder raises a failed step to the strongest listed model. `fable` is out of it again (orders 871, 874, 877): one Fable reading of the whole track before it lands, started by hand, covers TS6BS14c and TS6BS14d too.

## Before TS6BS13a: the merged tree

1. The merge of TS7B and of main is reviewed: `autobuild/reports/TS6Bmerge<name>.review.md`, committed. The check `findings` asks the security review to have read every file of that name. Commits that repair a merge start with `TS6B: `, never `TS6BS<n>: `: the check `docs` of TS6BS16 lets a merge and its repair correct lines of other tracks, a step not.
2. The merge keeps: the region guard on client reads, the one on a reporting copy too (tracks TS9A and TS7B, packages/db/src/tenant-db.ts); T11F's `deletion_running` in `staffTenantDb`; one line per hash of docs/contracts/tenancy.md in docs/DECISIONS.md (`node autobuild/steps/ts6b-checks.mjs frozen` prints ok). The workflows and their copies are equal byte for byte.
   autobuild/FINDINGS.md has the line on `oauthForward` (finding F2 of the merges' review) with its `TS6B-F<n>`: TS6BS13b reads the id there by that word and its check `regions` fails without it.
3. Look whether the briefs still fit the merged tree; PLAN_REVIEW.md ("Compared with the merge of main") says what was compared and what was not run.
4. `node autobuild/ab.mjs validate`, then `replan` while the run is paused: it commits the plan and issues nothing. Then `resume` and `next`: TS6BS13a.

## The time limits of K1 and K2

They pass every case on these containers and can miss the limit of their suite. The owner's rule (orders 327 and 402): nobody raises a limit; the command is run once more to its end with nothing beside it; both readings are recorded; it is reported as "missed on time, complete run passed" and as not met on time. The gates of TS6BS13a, TS6BS13b, TS6BS14 and TS6BS15 run the command itself (`pnpm kpi:k1 --gate`, up to 900 s), not the suite, so the suite's limit does not decide there; run nothing beside a gate. In TS6BS15 the check `suites` accepts a `fail` by time for these two only, with a complete passing reading and the line in the report. An order of the coordinator about new limits that comes with a later main wins.

## Stop B: TS6BS13b done, before TS6BS14 (the independent security review)

When the reviewer of **TS6BS13b** has written `autobuild/reports/TS6BS13b.review.md`:

1. `node autobuild/ab.mjs pause "waiting for the security review"`
2. `node autobuild/ab.mjs gate --wait 540`, repeated until it no longer answers `running`.
   - `result: pass`, `done: true`, `next.action: paused`: go on with 3.
   - `result: fail`: nothing is issued because of the pause. `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start the agent it names, and begin again at 1 when that agent has reported.
   If a step was blocked or skipped, decide first whether the track can be finished at all.
3. Start **one** agent, model `fable`, effort `high`, `subagent_type` general-purpose, whose whole prompt is the text of `autobuild/steps/TS6B-security-review.prompt.md`. Tell it nothing more: it writes its own findings first and opens the two lists of open points (`autobuild/reports/TS6B-hardening-list.md`, `TS6B-isolation-candidates.md`), the briefs of the repairs, PLAN_REVIEW.md, FINDINGS.md and the step reports only then. It only reads and writes `autobuild/reports/TS6B-security-review.md`. While the account's Fable usage of the week is at 70 % or more, run it on `opus` at `high` instead and add the line to `autobuild/FABLE_OWED.md` (track, commit, the prompt file, "to be done again on Fable after the reset").
4. The report exists and `git status --short` names that file only (and `FABLE_OWED.md`). Look that "Open points:" has one line for each of A1 to A9 and C1 to C23 in the form the prompt gives: `node autobuild/steps/ts6b-checks.mjs findings review` reads the form and must print ok, because no builder may change that report; when it does not, the same agent repairs the form. Commit and push: `git add autobuild/reports/TS6B-security-review.md autobuild/FABLE_OWED.md && git commit -m "TS6B: security review" && git push` with the session's attribution lines.
5. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs next`: it issues TS6BS14.

The repairs are three steps, split by file (the table in autobuild/steps/TS6BS14.md): TS6BS14 how a database comes into service and stays there, with the staff side and the regions; TS6BS14a migrations, the gate, archive runs and the workflows; TS6BS14b making and removing. Each hands a finding on to a later one only (`F<n>: TS6BS14b | <file>`). Beside the findings, every accepted point (A…, C…) has a line of its own in the report of its step, with a case of its own; C23 has one in any case. Points whose cause is not this track's code have prepared lines for autobuild/FINDINGS.md (P1 to P9 in TS6B-isolation-candidates.md); the review decides whether they stay that. A step with nothing to repair changes no code and says so; it is not skipped, because TS6BS14a also runs slow lifecycle tests no step ran since the last merge of T11F, and `findings` of the last one says whether every finding has its answer.

## After TS6BS14: main with track TS6C (pull request 220), then TS6BS14a

220 is in main since 25691b4a5 (25 December 2026). It is merged into this branch **after TS6BS14 and before TS6BS14a**, so that the repairs, the queue's figures and the key ring are built on 220's code.

1. **The pause.** `node autobuild/ab.mjs pause "main with TS6C is merged"` **before** TS6BS14's last `gate` (as at stop B), then `gate` until it answers `done: true` and `next.action: paused`. Without the pause `gate` issues TS6BS14a in the same command, with a base from before the merge.
2. **The merge is prepared**: local branch `ts6b-merge-main-prep`, 759e126ee (merge commit d23073fd1 of a9fb2fa15 and 25691b4a5), with its report autobuild/reports/TS6BmergeMain25691.md: what was kept, the tests that had to follow, what to run. **No test ran there.** Join it with `git merge ts6b-merge-main-prep` after TS6BS14 is committed, never by squash, rebase or cherry-pick: the merge line of tenancy.md in docs/DECISIONS.md is valid only while that commit is in the history. Main newer than 25691b4a5 is not taken with it. Then, from that report:
   - **Text conflicts** are expected in docs/DECISIONS.md (keep both ends) and fleet/alert-rules.ts. There main's form stays for `worker_down` and `jobs_failing`, `askEach` for lifecycle/alert-rules.ts, and two things of TS6BS14's F8 are carried over: `jobs_failing` ends no alert below the threshold while a database could not be asked, and `worker_down` calls `ctx.notReached?.(id)` for the kind `staff` of a database that does not answer.
   - **Joined by text, not by meaning:** registry-rows.slow.test.ts (the builder's cases expect `<rule>.database_not_reached`, main logs `alerts.database_unavailable`, and `worker_down` opens for `nourl`); tools/db/databases.mjs (`replaceCredential`, `credentialUrlProblem` and main's `sleep` are all there).
   - **Migrations 3012 and 3013 of TS6BS14 break tests of TS6C, not its code:** in packages/server-admin/test/databases/capacity.test.ts the helper `database()` writes as the migrator, and its `beforeEach` first removes the tenants of earlier cases; look at `forget` in packages/jobs/test/fixtures/registry-databases.ts for a database that still has tenants. Setup only: no assertion and no migration is loosened for it.
   - **Frozen contracts again:** `pnpm contract:record`, `node tools/checks/frozen.mjs --reviewed`, `node autobuild/steps/ts6b-checks.mjs frozen`.
   - **Tests** in the order of the report's last part, after `pnpm db:migrate` on the test databases.
   - **`TS6C` goes out of `OPENING_WAITS_FOR`** once packages/jobs/test/region-databases.test.ts and tools/backup/test/registry.test.ts have passed there: tools/regions/set.mjs:38 with its comment, the sentence in tools/regions/test/set.test.ts, and the texts at docs/RUNBOOK.md 3431 and 3433, docs/ARCHITECTURE.md 51 and docs/THREAT_MODEL.md 790. The other four names stay. The opening steps of the runbook get two lines: the copy job runs with `BACKUP_DATABASES=registry`, and a hosted database of `na` has background work only with its variable or, after TS6BS14d, its credential.
   - **F29 (C23) stays open in the merge**, by that report: every place lies in a file TS6BS14 changed. TS6BS14b closes it, both ways a `dispatch` credential is stored: `pnpm db:create` and `pnpm db:databases set-credential --role dispatch` refuse a server that is not a loopback one (decided on 25 December 2026); TS6BS14d takes both refusals out when the ring exists. Until TS6BS14b is done nobody runs either for a hosted database, and nothing of this branch is deployed.
   - Finding TS6C-L2-4 (one note of the workers for all regions) is settled by the merge (`servesCursor` through `regionCursor`): autobuild/FINDINGS.md gets that sentence at the closing.
3. **The independent review** of the merge, by an agent that did not make it: `autobuild/reports/TS6Bmerge<name>.review.md`, committed; its repairs start with `TS6B: `. It names where F29 stands. `findings` asks the security review only for the merge reviews that were there when it was last written; when it is written again on Fable (FABLE_OWED.md), it reads this one too.
4. A full `pnpm verify` on the merged tree, then `node autobuild/ab.mjs validate`, `resume`, `next`: TS6BS14a.

## Chain F's own repair on main

Chain F builds C12, C17, C19 and C21 in a repair of its own, branch `claude/chain-f-repairs-18`. TS6BS14a builds none of them; its four lines under `For FINDINGS:` name that repair (`findings` asks for it), and C18 (TS7C) and C22 stay plain lines. It touches archive-drop.ts, ci.yml, migrate.ts and online.ts, as TS6BS14a does (F13; F11 and F28; F15 and F28). Whichever comes second joins the two: the job groups and the look before the deploy of C17 **with** the secrets of F11 in the steps and the time limits of F28; the lock of C19 **with** the 20 minutes of F28; the workflow, its reviewed copy and the fixtures equal again. When it is in main at the closing, the lines of C12, C17, C19 and C21, and the open half of F16 (C3, sequence B), go into autobuild/FINDINGS.md as closed by it, or not at all; when it is not, as open with its name.

## TS6BS14c and TS6BS14d: who may be `erp_dispatch`

Order 748: on a host only the workers can become `erp_dispatch`. Two steps of the plan, both with an independent review that is not left out:

| Step | What |
| --- | --- |
| TS6BS14c | the queue's figures through functions, so the client and staff processes need the login for the stand-in drain only; readiness names that state |
| TS6BS14d | the key ring of its own (orders 606, 615, 625; finding TS6C-L2-1; row CF-TS6C-3); takes TS6BS14b's exception for F29 out again |

**Why this order:** without the ring the staff process can open no sealed credential any more; with the figures first it needs none, so no page or alert has to be patched for the time between. Both must be in main **before the variable `DISPATCH_TENANT_DATABASE_URL` is taken out of the projects at go-live**: without the first, a client project without it answers 503 as `configuration-missing` and Operations answers `dispatch_not_configured`. TS6BS14d never goes without TS6BS14c.

- **The review** of both is on `opus` at `high` (orders 871, 874, 877: one Fable reading per change). The one reading of the track before it lands reads both; `autobuild/FABLE_OWED.md` names them.
- TS6BS14c changes three clauses of docs/contracts/tenancy.md; its review is the review the record names.
- The gates name packages/db/test/queue-figures.test.ts, TS6BS14c's own new file; the others were looked up in main 25691b4a5 and in this branch. When the merge moved or renamed one, correct the plan (`replan`) before the step starts.
- TS6BS16 writes into the runbook that nobody stores a `dispatch` credential for a hosted database before both workers hold the ring.

## TS6BS15 (acceptance)

Its builder makes every long run once and the gate reads the records; only K1, K2 and the split runs are made again by the gate. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the end of the gate, because that empties `.tmp/verify`. The gate's own checks do not.

After the merge of main the core suites stand at 12,596 of 12,600 s, all at 15,851 of 16,200 s, before this track adds its two; the caps are never raised, and TS6BS15 can end `BLOCKED` for lack of room.

The text of the pull request repeats the sentence of its report: "packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)", and, when it is so, "kpi:k1: missed on time, complete run passed" with both readings.

## Closing: after TS7B, at the head of the lane

This track's pull request lands after TS7B's: do not land while `git ls-tree origin/main autobuild/archive/TS7B` prints nothing. `main` is merged into this branch once more, and only when this pull request is at the head of the lane (autobuild/COORDINATION.md, section 3). After `git merge origin/main`:

1. **docs/DECISIONS.md can conflict again** at the record lines of docs/contracts/tenancy.md and the other frozen files. Keep one line per hash; take main's lines for the hashes main has, keep of this branch's only what main lacks, then `pnpm contract:record` (docs/HOWTO.md, "How to change a frozen contract", item 3) and `pnpm check`. `node tools/checks/frozen.mjs --reviewed` exits 0.
2. Main can bring other lists of databases: `git diff b069e2035 origin/main -- packages tools | grep -nE "^\+.*(tenantUrls|loadDbEnv\(|platform\.databases)"`, tests aside. Each hit gets an owner as in TS6BS09b's brief ("What stays with the environment"): a list that can skip a registry database without a word is repaired before the merge. The same for a new connection of a deployed process to a tenant database outside `getTenantDb` and `openTenantPool`.
3. Which of the other tracks have landed? **TS6C** has, and its name went out of `OPENING_WAITS_FOR` at the merge after TS6BS14; look that it did not come back. **TS7C**: then `pnpm db:create` no longer refuses with a standby (TS6BS10).
4. autobuild/FINDINGS.md gets the lines of `For FINDINGS:` in autobuild/reports/TS6BS16.md: the new ones (among them the one on `purgeTenantBatch`, for TS6D), the closed ones (TS7B-F5 and F6, TS7B-F3 only with the test's name from TS6BS13b's report). Old text stays; a closed finding gets an added sentence. Look for free ids again after the merge.
5. The closing commit deletes autobuild/specs/TS7B-JOIN.md, whose two steps are done, and autobuild/PAUSED.md.
6. Tell the chain session: which names left `OPENING_WAITS_FOR`, which remain, and that the finding on `oauthForward` came in and needs an owner before North America opens; that TS7C waited for this archive and can start; and for **TS6D**, whose spec this track did not change: autobuild/specs/TS6D/SPEC.md Q30.57 and docs/design/part-30.md ("Cleaning", "Abort") empty the source of a move, or the target of an aborted one, with `purgeTenantBatch`; that function (packages/db/src/purge.ts) always works at the database `platform.tenants.database_id` names, so after the switch it would delete the tenant's live rows, and on an abort those of the source. TS6D needs a form that names the database and refuses the tenant's current one before Q30.57 is built.
7. **The room in the core list is counted again**, at the head of the lane, on main's `tools/accept/suites.json` of that day, with `totalSeconds` of tools/accept/run.mjs: pull requests 138 and 220 are in main at 25691b4a5, and with that merged the sum is still 12,596 of 12,600 s (counted by hand on the merged list, no suite run); what lands after it can change that (board order 676). No limit goes under 1.5 times the slowest recorded run, whoever lowered it, and no cap is raised. A suite of this track that does not fit stands outside the core list, with its own command and its reading in the closing report, and the report and the pull request's text say so openly.

## The gates

**Two tests that depend on the date.** packages/db/test/migrate/all.slow.test.ts (gates of TS6BS13a, TS6BS13b and TS6BS14a) fails when the scratch template `erp_tpl_<hash>` was built on an earlier UTC day (TS6B-F10): until TS6BS14a has repaired it, drop that template before the gate when the day has changed, and it is built anew. packages/server-admin/test/lifecycle/stack.slow.test.ts is red in the last 7 to 8 days of a month, on main too (TS6B-F9, order 542): it stands in no gate; TS6BS14a records its red cases by title before and after its work. **At the closing** it is run once more on the final tree and the result, with the titles and the date, goes into the pull request's text: after main brought its repair, or on another day of the month, it must pass whole.

The check `gate <step> <files>` runs the named tests beside typecheck, lint and check, the two lanes of `pnpm verify` on this machine; never start another test run or a step while it runs. In a new container `git rev-parse --is-shallow-repository` may print `true`; the checks that read the history fetch it themselves.

A full `pnpm verify` can fail on this machine where migrate.test.ts and extra.test.ts meet (TS6B-F2). That is a failed run: the builder runs the whole verify again and reports both, and no limit or test is changed for it. `node tools/checks/report.mjs` failed on main for the row of `test:split`; TS6BS16 has the answer in its brief. `tools/accept/run.mjs` has no `--help`: any call but `--floor` and `--check` starts a real run.
