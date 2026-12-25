# Notes for the orchestrator of track TS6B

Rewritten on 24 December 2026 with the plan of the join (autobuild/PLAN_REVIEW.md, "Replan for the join with TS7B"). TS6BS01 to TS6BS13 are done. T11F is in main. Track TS7B (regions, b0c04a8bf) and main b069e2035 are merged into this branch by hand before the next step starts; TS7B is **not in main yet** and lands before this track.

TS6BS13 · **TS6BS13a** (J1, the join) · **TS6BS13b** (J2, known regions) · **stop B** (the security review) · TS6BS14 · **TS6BS14a** · **TS6BS14b** (the repairs, in three parts) · perhaps **TS6BS14c** (the key ring of `dispatch`, see below) · TS6BS15 · TS6BS16 · closing

The stop is not known to `ab.mjs`. When a step passes its last gate, `gate` issues the next step in the same command, so it is made with `ab.mjs pause` **before** that gate: `gate` works while the run is paused, commits and pushes the finished step and answers `next: { action: "paused" }`; `current` is then null, the tree is clean, and after `resume` the next step gets
`current.base` = the HEAD of that moment, so commits made in between (a merge, the review report) are not in the next step's diff. A pause for another reason (the owner, a usage limit) that falls into a stop does not replace its steps.

`plan.models` is haiku, sonnet, opus on purpose: the ladder raises a failed step to the strongest listed model, and Fable is for one review only.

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

The repairs are three steps, split by file (the table in autobuild/steps/TS6BS14.md): TS6BS14 how a database comes into service and stays there, with the staff side and the regions; TS6BS14a migrations, the gate, archive runs and the workflows; TS6BS14b making and removing. Each hands a finding on to a later one only (`F<n>: TS6BS14b | <file>`). A step with nothing to repair changes no code and says so; it is not skipped, because TS6BS14a also runs two slow lifecycle tests no step ran since the last merge of T11F, and `findings` of the last one says whether every finding has its answer.

## The key ring of `dispatch` (track TS6C, pull request 220)

`DATABASE_SECRET_KEYS` opens the sealed credential of every role, and 220 lets the client role read the row of `dispatch` (orders 606 and 615; finding TS6C-L2-1; row CF-TS6C-3 of the threat model). This track took the repair (order 625). Its brief is `autobuild/steps/TS6B-dispatch-keys.md`; it stands in no plan, because it builds on 220's code.

**Look when TS6BS14b is under way**: `git fetch origin && git ls-tree origin/main autobuild/archive/TS6C`. Issue the pause before the last gate of TS6BS14b in either case (as at stop B), and look once more then.

- **220 is in main before TS6BS15 starts:**
  1. `main` is merged into this branch, by hand, with its independent review (`autobuild/reports/TS6Bmerge<name>.review.md`). At 3c9b4882b and 8cbf1905f the merge meets registry.ts, queue.ts, platform-api.ts, contract.ts, tools/db/databases.mjs, packages/jobs/src (drain, schedules, worker), fleet/alert-rules.ts, tenancy.md, the lists of suites and the frozen records. `platform_api.dispatch_endpoint` and the region guard (TS7B) both have to stand on the result, and item 3 of "Closing" is done here.
  2. `git mv autobuild/steps/TS6B-dispatch-keys.md autobuild/steps/TS6BS14c.md`; its first line becomes `# TS6BS14c · …`, and its paragraph "This is no step of autobuild/plan.json yet" goes out.
  3. autobuild/plan.json gets the step between TS6BS14b and TS6BS15: id `TS6BS14c`, title "A key ring of its own for the queue's credential", milestone M5, kind `harden`, model `opus`, effort `high`, `depends_on` `["TS6BS14b"]`, `covers` `["Q30.27"]`, `review` `{ "model": "fable", "effort": "high" }`, `skip_verify` true, `protect` as TS6BS14b; checks: `node autobuild/steps/ts6b-checks.mjs frozen` (600 s), `… ci`, `… hourly`, and (2400 s) `pg_ctlcluster 16 main start >/dev/null 2>&1; node autobuild/steps/ts6b-checks.mjs gate TS6BS14c packages/db/test/registry/seal.test.ts packages/db/test/registry/registry.test.ts packages/db/test/registry/dispatch.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts packages/db/test/registry/grants.test.ts packages/db/test/hosts/registry-write.slow.test.ts packages/db/test/hosts/create.slow.test.ts packages/db/test/regions/guard.test.ts packages/server/test/isolation/client-functions.test.ts tools/db/databases.test.ts tools/db/create.test.ts tools/db/create.slow.test.ts`, with the worker tests 220 brought (`git ls-files 'packages/jobs/test/*registry*.test.ts'`). TS6BS15's `depends_on` names TS6BS14c in place of TS6BS14b. A review on Fable needs `fable` in `plan.models`: add it in the same edit; from then on the third try of a failed step can go to Fable too. At 70 % or more of the week's Fable usage the review is `opus` at `high` instead, with a line in `autobuild/FABLE_OWED.md`.
  4. `node autobuild/ab.mjs replan`, `resume`, `next`.
- **220 is not in main then:** the step stays out, this track goes on with TS6BS15, and the brief stays where it is. Tell the chain session in one message that TS6B lands without it and that the brief `TS6B-dispatch-keys.md` is ready: it opens a repair of its own. At the closing the brief goes with the track's archive.
- **In both cases** TS6BS16 writes into the runbook that nobody stores a `dispatch` credential for a hosted database until that ring is in use. `pnpm db:create` stores one by itself (point C23 of the candidates; TS6BS14b repairs it in any case, chain F's decision of 25 December 2026; until then nobody runs the command for a hosted database).

## TS6BS15 (acceptance)

Its builder makes every long run once and the gate reads the records; only K1, K2 and the split runs are made again by the gate. Its last command is the full `pnpm verify`; run no `tools/verify.mjs` command between its report and the end of the gate, because that empties `.tmp/verify`. The gate's own checks do not.

After the merge of main the core suites stand at 12,594 of 12,600 s, all at 15,849 of 16,200 s, before this track adds its two; the caps are never raised, and TS6BS15 can end `BLOCKED` for lack of room.

The text of the pull request repeats the sentence of its report: "packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)", and, when it is so, "kpi:k1: missed on time, complete run passed" with both readings.

## Closing: after TS7B, at the head of the lane

This track's pull request lands after TS7B's: do not land while `git ls-tree origin/main autobuild/archive/TS7B` prints nothing. `main` is merged into this branch once more, and only when this pull request is at the head of the lane (autobuild/COORDINATION.md, section 3). After `git merge origin/main`:

1. **docs/DECISIONS.md can conflict again** at the record lines of docs/contracts/tenancy.md and the other frozen files. Keep one line per hash; take main's lines for the hashes main has, keep of this branch's only what main lacks, then `pnpm contract:record` (docs/HOWTO.md, "How to change a frozen contract", item 3) and `pnpm check`. `node tools/checks/frozen.mjs --reviewed` exits 0.
2. Main can bring other lists of databases: `git diff b069e2035 origin/main -- packages tools | grep -nE "^\+.*(tenantUrls|loadDbEnv\(|platform\.databases)"`, tests aside. Each hit gets an owner as in TS6BS09b's brief ("What stays with the environment"): a list that can skip a registry database without a word is repaired before the merge. The same for a new connection of a deployed process to a tenant database outside `getTenantDb` and `openTenantPool`.
3. Which of the other tracks have landed? **TS6C** (`git ls-tree origin/main autobuild/archive/TS6C`): it takes its own name out of `OPENING_WAITS_FOR` in tools/regions/set.mjs; if it left it to the later one of the two, take it out here, with the sentence `LEFT` in tools/regions/test/set.test.ts. **TS7C**: then `pnpm db:create` no longer refuses with a standby (TS6BS10).
4. autobuild/FINDINGS.md gets the lines of `For FINDINGS:` in autobuild/reports/TS6BS16.md: the new ones (among them the one on `purgeTenantBatch`, for TS6D), the closed ones (TS7B-F5 and F6, TS7B-F3 only with the test's name from TS6BS13b's report). Old text stays; a closed finding gets an added sentence. Look for free ids again after the merge.
5. The closing commit deletes autobuild/specs/TS7B-JOIN.md, whose two steps are done, and autobuild/PAUSED.md.
6. Tell the chain session: which names left `OPENING_WAITS_FOR`, which remain, and that the finding on `oauthForward` came in and needs an owner before North America opens; that TS7C waited for this archive and can start; and for **TS6D**, whose spec this track did not change: autobuild/specs/TS6D/SPEC.md Q30.57 and docs/design/part-30.md ("Cleaning", "Abort") empty the source of a move, or the target of an aborted one, with `purgeTenantBatch`; that function (packages/db/src/purge.ts) always works at the database `platform.tenants.database_id` names, so after the switch it would delete the tenant's live rows, and on an abort those of the source. TS6D needs a form that names the database and refuses the tenant's current one before Q30.57 is built.

## The gates

The check `gate <step> <files>` runs the named tests beside typecheck, lint and check, the two lanes of `pnpm verify` on this machine; never start another test run or a step while it runs. In a new container `git rev-parse --is-shallow-repository` may print `true`; the checks that read the history fetch it themselves.

A full `pnpm verify` can fail on this machine where migrate.test.ts and extra.test.ts meet (TS6B-F2). That is a failed run: the builder runs the whole verify again and reports both, and no limit or test is changed for it. `node tools/checks/report.mjs` failed on main for the row of `test:split`; TS6BS16 has the answer in its brief. `tools/accept/run.mjs` has no `--help`: any call but `--floor` and `--check` starts a real run.
