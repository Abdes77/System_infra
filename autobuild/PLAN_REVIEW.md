# Review of the plan of track TIMPC (29 December 2026)

Three critics read `autobuild/plan.json` and the briefs: A architecture, B step design, C cost; 39 findings. Each was checked against the code first. "D.." is a row of
`autobuild/steps/DIFFERENCES.md`, "S.." is step TIMPCS... The plan now has 12 steps: S04a (save and look), S06a (undo and revert) and S07a (the way back, the way without the builder) are split off
for their size.

## Duties of the track session

1. **Wait for the whole verify, not the builder.** A builder ends with `Verify: runs` in its report and the run started detached. Wait with **one** background command, its limit 7,200,000 ms:
   `while pgrep -f '[t]impc-checks.mjs whole' > /dev/null; do sleep 20; done; tail -n 3 /tmp/<id>-verify.log`. Start no gate, no agent and nothing heavy before it ends (2,300 to 4,300 s).
2. **Green** (`exit 0`): change the line `Verify: runs` of `autobuild/reports/<id>.md` to `Verify: exit 0`, then run the gate. Never before, and never when the log says anything else. The gate reads the log itself: its last line, and that
   it began after the last change of code.
3. **Red**: leave the line, run no gate. `node autobuild/steps/timpc-checks.mjs verify <id>` prints the failing part; give that, the brief and the report to a **fresh** builder of the step's model and effort (`opus`, `high`; S09 `sonnet`, `medium`), which repairs, writes the
   report anew and starts a new run. Then from 1. If the wait ended and the log has no line `exit`, the run was killed: start it again as the brief says.
4. **After a review that changed code** the gate asks for the reviewer's lines, prints the files, and passes: no whole verify ran over them. The run of the next step does; S09's run covers those of S08, and its gate refuses a run that began before the last
   commit of code. Merge nothing between a run and its gate.
5. **S09**: before the gate also replace `VERIFY_SECONDS` in `docs/BUILD_REPORT.md` with the number of the line `seconds` of `/tmp/TIMPCS09-verify.log`.
6. **S07 and S07a** are of kind `integrate`: read `Plan changes needed:` in their reports before `next`.
7. Steps run one after another. No agent of this track runs on Fable, retries and rescues included; `plan.json` has no such model to climb to.

## The whole verify on GitHub (29 December 2026, 23:40 UTC)

Board order 1031 (scope all): GitHub's run, every job green on the pushed head of the track's draft pull request, takes the place of the local whole run. Duties 1 to 3 and 5 above are replaced by this:

- The build gate of a step commits and pushes; the reviewer starts beside GitHub's run of that commit; the gate of the review is run once both have ended. It reads the jobs of that commit itself (`timpc-checks.mjs verify`). No step closes without a green whole run.
- At most one run of this track at a time, older ones and those of a push that holds only a review are cancelled. While a pull request of the lane waits for a machine ours is cancelled and started again later; after 20 minutes of waiting, or on a red that is not of the step, the whole run is made locally after the reviewer has ended (`timpc-checks.mjs whole <id>`), which the same check accepts.
- Why now: attempt 1 of TIMPCS01 ended red after 4,395 s in 8 tests of three files of `packages/server-admin` the step does not touch (`restore/swap`, `restore/imports`, `revenue/deletion`); the three pass alone (45 of 45), and main 13d894911d is green in all shards. For the chain session: they disturb each other in one long run on one database.

## Chain F takes over (31 December 2026)

- The branch is `claude/final-build-timpc-f`. Main ac70546eec was merged between S06a and S07.
- **TIMPCS07b is new**: the guard for new options whose label is only an id of the source, which stood in the notes for S08. S08 is the independent review and does not build what it reviews.
- **TIMPCS08 runs on Fable at high**, the one required review before the merge; duty 7 above is replaced for this step only. The row in `FABLE_OWED.md` and its check `owed` fall away, since nothing is owed then.
  When the account's Fable usage is 70 % of the week or more, the step runs on Opus at high and the row and the check come back.
  Until S08 is next, `plan.json` names `opus` for it and `models` stays without Fable, so that no retry of a build step climbs to it. **Before S08 starts**: add `fable` to `models`, set the model of S08 to `fable`, `node autobuild/ab.mjs replan`; take `fable` out of `models` and set S08 back only after S08 is closed.
- S08 also got the notes of the hand-over: what a profile leaves out (TIMPVW) and how a load ends (TIMPS).

## Findings

| No. | Taken | What was done, or why not |
| --- | --- | --- |
| A1 MUST | taken | One rule, D26 and S06 step 3: the transform fits the published field. One that already fits stays (an e-mail stays cleaned). Tests `fits:`, with the property test over 50 set-ups. S01: a pipeline field or stage column the plan does not take is no wish |
| A2 MUST | taken | D33: read-only fields and types are not in `live`; `save` answers `not_fitting` as for unknown ones. Tests `read-only:` in the gates of S04 and S04a, and attack case 57 |
| A3 MUST | taken | D35: the theme is in `live`; the look is settled when `setupOps` has nothing to do for it (the same rule that writes it, so no second one); `made` holds name and logo. `settle look:`, `undo look:`, `only a look:` in the gates of S06, S06a, S07a |
| A4 MUST | taken | D32: `undo.next` says `rollback` or `revert`, also when a colleague rolled back; a repeated `revert` answers `nothing_settled` and the client asks `get`. `rolled back:` and `cut back:` in the gates of S06a and S07a. Found with it: a proposal after a bare rollback must not use the old ids (`fresh ids:`) |
| A5 MUST | taken | D37: judged by `counts` and the undo run, never by the ledger. `load stands:` in the gates of S06a (at least 5) and S07a |
| A6 MUST | taken | Not exported today, true. S06 may add that one line (`lines 1`; everything beside the file protected); `listVersions` gives the pins, so no own SQL is needed |
| A7 SHOULD | taken | D16: the body after some first part of the operations. Test `half applied:` with over 200 operations, in the gate |
| A8 SHOULD | taken | D11: the member `setup` is written out in S06; tests `audit:` in S06 and S06a, `checks:` in S06 |
| A9 SHOULD | taken | S06a: `checkPlan` runs, its error is `VALIDATION` and the way on is a new plan; D36 for swept source info. Tests under `revert:` |
| A10 SHOULD | taken | D34, with B12; also in attack case 54 |
| A11 SHOULD | taken | S06 step 2: every id in `optionIds` of every item not left out; test `options:`, attack case 56 |
| A12 SHOULD | taken | `without builder:` in S07a; S09 names the load with `leaveOut` as not verified, and its gate looks for it |
| A13 SHOULD | taken | D31: the role `tags` goes by the column's name or the platform's key (`tag`, `tags`); everything else by name. Tests `tags:` |
| B1 MUST | taken | `.env.example` in the paths of S03 (adds the line) and S06 (removes it, and the gate greps it) |
| B2 MUST | taken | The brief of S03 says so; `red` fails when a case file or `world.ts` holds the name (tried in a scratch repository) |
| B3 MUST | taken | All briefs: never touch the baseline, name a renamed test for the chain session |
| B4 MUST | taken | `grep` for the call, and the bundle by the test `hints: bundled` (see C9). It reads esbuild's `metafile`, not a marker text: the file's words also stand elsewhere |
| B5 SHOULD | taken in part | The delete list of `seedIntake` is in S03. No new id anywhere: the seeded `revision` is the project's own id, so `IntakeIds` and `TenantIds` stay. `INTAKE_TABLES` was already S02's line, in its brief and paths, so S03 does not get the file |
| B6 SHOULD | taken | `mounted` and the stricter `red`, both tried with right and wrong input in a scratch repository |
| B7 SHOULD | taken | `verify` reads the log. Stricter than asked: the run must have **begun** after the last change, because a file changed during it is not proven |
| B8 SHOULD | taken | All three files in gate and "Done when" of S04, S04a, S05, S06, S06a |
| B9 SHOULD | taken | S07 and S07a register the real `setup.json` and undo it; won and lost must land on the template's closing options |
| B10 SHOULD | taken | Exactly those three files opened to S07 and S07a, everything beside them protected; `Plan changes needed:` in brief and gate |
| B11 SHOULD | taken | `wishesOf` copies the look from the stored wishes, for `propose` and `revert`; test `look: kept by a new proposal` in the gate |
| B12 SHOULD | taken in part | With A10, D34. Not when there are neither problems nor operations: then the answer is `nothing` for everybody, which tells nothing and which the way without the builder needs (A12) |
| B13 SHOULD | taken | Part 6, in the same commit as the project's row: S02 and D8 |
| B14 SHOULD | taken | Both files out of S01's paths; a label counts at the start of a title or after a space |
| C1 MUST | taken | `models` is haiku, sonnet, opus |
| C2 MUST | taken | 2,300 to 4,300 s in every brief. The wait has the limit 7,200,000 ms; the run itself has none, since it runs in a session of its own |
| C3 MUST | taken | As the duties above; one command, `timpc-checks.mjs whole <id>`, writes start, seconds and exit into the log |
| C4 MUST | taken | The review of S09 is opus at high |
| C5 SHOULD | taken | `static`: `ensure.mjs` once, then the three side by side; prints the output of the one that failed. No shared output: typecheck writes `.turbo` only, lint nothing, check a temporary folder and its own scratch database. 84 s here with typecheck from its cache; typecheck alone took 78 s uncached |
| C6 SHOULD | taken | "Done when" names `static` only, once, before the whole verify |
| C7 SHOULD | taken | Order: paths, lines, greps, report, verify, static, tests, K1, K2. S09: documents before `accept:run`, K1 and K2 |
| C8 SHOULD | taken | One `pnpm test` with all eleven files, `timeout_s` 1800 |
| C9 SHOULD | taken | The Vite build is gone; the functions-only build of the client took 1.4 s here |
| C10 SHOULD | taken | Canned answers in the working tree, removed before the report |
| C11 SHOULD | taken | Note for the reviewer in S08 |
| C12 SHOULD | **not taken** | Steps run one after another: there is one working tree, where the `paths` check of one step would fail on the other's files, and one test database |

## The local whole run in GitHub's parts (30 December 2026, 00:45 UTC)

GitHub started no run for draft pull request 290: `docs/DECISIONS.md` conflicted with main (both ended with a new section; ours now stands before "track T15D"). The second local run was red in one time test outside the track (`builds the largest image in under a second`, `packages/ads-wire-meta` or a neighbour, while typecheck, lint and check ran beside it) and was stopped. `timpc-checks.mjs whole` therefore runs what ci.yml runs, in its parts: static first and alone, then the 8 shards in turn. No test is left out. A shard red only in files that are not this track's ground is run once more, as COORDINATION section 3, point 4 allows for a GitHub job; the log keeps `RED: <files>`, and each such file is reported to the chain session for the keeper. When main moved into the branch after the build, the gate accepts the run of the merged head.

03:20 UTC: `whole <id> resume` goes on after the last green part when no code changed since the run began, as GitHub re-runs failed jobs only. The ground of the track is `packages/db`, `packages/intake`, `packages/api-contract`, the intake and isolation tests of the server and every file the track changed; `packages/intake-docs` had been counted in by mistake. First case: TIMPCS02, shard 4, `packages/intake-docs/test/hostile.test.ts` "PDF: 2 million lines, drawn", which is finding TIMPU2-F1 of main.

03:45 UTC: the red test above is repaired by cause (finding TIMPU2-F1; the patch of chain D's session, two files of `packages/intake-docs/test`, taken by its word as a commit of its own). `whole <id> resume <test folder>` then runs static, every test of that folder and all parts not green yet on the new files; the green shards stay. Looked up: `attacks.ts` and `hostile.test.ts` are imported by nothing outside `packages/intake-docs/test` (the server's tests use only `read-many.ts` of it).
