# Review of the plan of track TWS12 (31 December 2026)

Three critics who did not write the plan read it. Each finding was checked against the code before it was applied; **none turned out wrong, all 26 are applied**. Weight: *high* = a wrong pass, a hole or a dead end if left; *medium* = lost work or a gap; *low* = wording.

## Gates

| No. | Finding | Weight | What was done |
| --- | --- | --- | --- |
| 1 | A line in a report proves nothing about the code | high | `autobuild/handoff/TWS12/gate.mjs` and `package-tests.sh`: a run is kept with exit codes and a hash of the code; the build gate passes without it, the review gate asks for it on exactly the present code. Self-test of 27 cases, run and green; `package-tests.sh` itself was only checked for syntax, its first real run is S01's |
| 2 | Whole verify beside the package run; GitHub cannot stand in before the merge | high | The whole run takes the place of the package run at S03, S06a, S07b, S10, S13, S14b, S15; local until the merge, then `gate.mjs github` checks run, commit, jobs and code |
| 3 | S14's and S15's whole run | medium | One run while the hash is equal (S14b's and S15's now, and S16's); any step may use it |
| 4 | Package lists missed readers by path | high | The list is derived by the script from the diff, package.json and paths in strings; nobody types one. `WAITS_FOR_STAFF` is exported in S01 |
| 5 | A missing test file passes unseen | medium | `test -f` before every command that names a new test file |
| 6 | K1 and the isolation files | high | `kpi:k1 --gate` (900 s) in S01, S14, S14b, S15; platform-api and definer-temp-types tests in S01, S04, S07a, S08; `world.ts` owned by S01, S07a, S08 |
| 7 | K4's time; "70 minutes" | low | K4 900 s; the sentence is gone |
| 8 | S11 asked for GitHub jobs that cannot run | high | Local proof in S11's gate with e2e/sites.spec.ts; the line `Browser jobs: green` belongs to S14b, and S15 asks for it |

## Steps

| No. | Finding | Weight | What was done |
| --- | --- | --- | --- |
| 9 | The merge needs a step of its own | high | S14b with its brief, `gate.mjs merged` (ancestor, second parent, TWS1's archive), the pause before it, and HANDOVER.md with the order and the trap of the archive (tried in a scratch repository) |
| 10 | S06, S07, S10, S11 too broad | medium | S06a/S06b, S07a/S07b; S10 has both pages; S11 is the journey alone, on Opus, with small repairs; its budget (about 22 s left) comes from a measurement |
| 11 | Reviews | medium | Opus, high, everywhere; Fable, high, for S14 only, over S01 to S08, with the ceiling, the fallback and a second short pass |
| 12 | Frozen contract | medium | The instruction stands in S01, S04, S07a, S08; `- CONTRACT` lines are exempt from the prefix |
| 13 | risk-look.test.ts; a factory; the 20 documents; `why` | medium | Named as locked in S06a with the reason (S06b protects it too); `lookWithinOf(look)`; the 20 stay as tests; `why` of S05 and S15 corrected |
| 14 | States and access of the pages | medium | S07a (each state, 360 px, keyboard, right to left, axe in Chromium by a test of its own) and S10 as in S09 |

## Behaviour

| No. | Finding | Weight | What was done |
| --- | --- | --- | --- |
| 15 | The limit of the look counted in one process | high | `countDoor` in the shared table before the look; no counter, no look; two instances of the module in the test. Names agree in client app, workspace and worker while they share `AUTH_SECRET`; a workspace with another secret would count apart, for the owner's own company only |
| 16 | site_states right only the next night | high | `sites.state` also listens to `site.version.saved`; `clear` writes `site.state.changed`; cases with the daily jobs off |
| 17 | Restricted and shut companies | high | `account: 'records'` for `sites.state`, `.states`, `.look`, `.tell`; service mail in every stage; cases |
| 18 | `back`, `resume`, end of a stop | high | Nightly look at the previous version and at paused and stopped sites; `endStop` looks first. No seam for `resume` and `back`: named in S06a should a day be too long |
| 19 | Clearing held for the kind | high | A code is a kind and a short hash of what matched; cases |
| 20 | A look that throws at night | medium | Caught for each version, counted, alert `sites_look_failed`, again the next night |
| 21 | The cursor | high | Columns of `platform.site_states` through `site_look_note`; `regionCursor` not used; a case with two companies |
| 22 | Reports from private links, deletion, export | high | S07a and S07b; the token nowhere; 24 months whatever the state; the export proven empty of reports, measures and states |
| 23 | Alarms for robots and entries | medium | `sites_refusing`, `sites_entries_failing` (stand-in rows) in S08 |
| 24 | Notices lost or doubled | high | Events `site.stopped` and `site.stop_ended`, whose id is the key; a notice of the end. This needs a second small seam in TWS1's `stopSite` |
| 25 | The holder of the main domain loses the right | high | A critical alert until staff take the names off; refused while two companies have `staff`. It is not taken off by itself |
| 26 | The time of a reading | high | `statement_timestamp()` in read committed, asked before the rows are read; a case with a held reader |

## Warnings that stay

- `node autobuild/ab.mjs validate` says that S06a and S06b protect packages/server/test/sites/risk-look.test.ts, which does not exist yet: right, S05 makes it.
- S14b protects only the two gate scripts: a merge touches everything. Its review reads every conflict.
- S15 has no review: it changes no code, and scripts decide each of its claims.
- S15 and S14b cannot start before TWS1 is in `main`; the run is paused, nothing ends `BLOCKED` for it.
- `NOT FROM BLOCKS` for both staff pages: there are no blocks over staff views in `main`; TBLK12 converts them.
- What `back` or `resume` brings online may have been looked at up to a day before.
- Failed entries and visits are counted with stand-ins until TWS8 and TWS3 are there.

## Replan of 1 January 2027, after S01

Asked for by the chain session (orders 1031, 1123, 1214, 1263): fewer steps, and one large run for steps that stand on each other. The tables above name the steps as they were; S03 is in S02 now, S06b in S06a, S08 in S07b, S12 in S11. 19 steps became 15, and 16 large runs after S01 became 6 (the sixth is the closing's, S16: the independent review of this replan found that tests read the documents it changes). No check, test, case or "Done when" item was dropped: the test paths of the old and the new plan were compared by a script.

| Steps | Done | Why |
| --- | --- | --- |
| S02, S03 | merged into S02 | the same file of the contract, folder and tests; stopping answers as the overview does |
| S04 | left | the main domain is a risk of its own, with a function of its own |
| S05 | left | the limit of the look stands, reviewed, before anything sets the check |
| S06a, S06b | merged into S06a | what is cleared and what the night flags again is one rule; apart, both sides would guess. This takes back half of finding 10 |
| S07a | left | a stranger's way in, over database, door, website and browser: full as it is |
| S07b, S08 | merged into S07b | the same part of the fleet's tick, file of alarms and procedures; S07b alone was small |
| S09, S10 | left | three screens with every state are about 17 files, too many for one sitting; S10 copies a pattern that is reviewed by then, on the cheaper model |
| S11, S12 | merged into S11 | both put right what does not fit between the steps; the journey then walks what stays |
| S13 | left | a judge that did not repair what it measures |
| S14, S14b | left | the Fable review and the merge, in this order |
| S15, S16 | left | S16 writes down what S15's gate measures after its builder has ended; and with a review the slow measurements would run twice |

Stacks and runs: HANDOVER.md, "A stack". The gate's script got the words `owed`, `stacks`, `settle`, `owe` and 77 more cases in its self-test (104 in all, 32 of them from the independent review), the refusals among them; the replan and a stack of two were tried with ab.mjs in a copy of the repository.

Warnings that stay: `validate` names one path less (S06a alone protects risk-look.test.ts, which S05 makes).

## New order of 1 January 2027, for the second machine

S05 and S09 are built and reviewed by another session on `claude/final-build-tws12-b` and taken in here (HANDOVER.md, "A step from the second machine"). Order: S04, then S07a, S07b, S05 (stack B), S06a, S09, S10 (stack C), the rest as before. No step, check, test or review is lost, and the number of whole runs is the same.

- S07b stands before S05 and not after S06a: nothing in it needs the look, so the second machine has the time of two steps here for S05 and of three for S09, and S06a stays behind S05.
- S05, S06a and S09 have one check more, `take.mjs check`; each later step protects `take.mjs`. Self-test of its own; tried with ab.mjs in a copy of the repository (S04 to S05, both gates, a stack paid by the step that was taken in).

## GitHub's run before the merge (1 January 2027)

Allowed by the chain session, with conditions. `hub.mjs` is new; `gate.mjs` has `pending` and a wider `github`; `commit_trailer` begins with `[skip ci]`. No check, test, review or limit is changed; the whole verify of a stack may be GitHub's, and one step may be built while it goes on.

- Tried in a copy with a made-up remote and a stand-in of GitHub: offer, red review gate, second try, offer again, run waited for, one step ahead built and held, green run, payment. GitHub's answers were looked at on a real run of another track (its log names the joined commit, and that commit's tree can be asked).
- Not tried, because it needs a push: that a push with `[skip ci]` leaves a run that goes on alone. It follows from ci.yml (only a new run replaces browser jobs). Watch the first one; the gate ties a run to its commit and code whatever a push does.

## Order changed once more, 1 January 2027, 05:45 UTC

The second machine finished S05, S09 and S06a sooner than thought, so they are taken in first. Stack B is S05, S09, S06a (S06a was built upon S09, so S09 comes before it); stack C is S07a, S07b, S10. Checks, reviews and the number of whole runs are as before; the test lists of S06a and S07b are longer by the files that count rules, procedures, jobs and mails (the red of stack A).

## Before the merge (1 January 2027)

TWS1's code is in `main`, its archive is not. Changed: `gate.mjs merged`, and with it the base of the pull request and what `github` takes, asks for the commit 5a021f0f7d and the files of TWS1's code instead of the archive, and for one thing more, that no run file of another track was lost (a plain merge loses 60 in silence: tried). `merge.sh` makes the real merge from the rehearsed one. S14b holds the list of MERGE.md in seven groups of tests, K1 alone and three browser files alone, and decides what the merge left open; KWS23 goes behind TWS1's stand-in there and is measured again in S15. S07a's check names e2e/site-report.ts in the place of the deleted test. Nothing was dropped or given more time than the commands it was split from (the independent review put the folder `fleet` of packages/server-admin back, of which one file was left). S14b's gate also asks for its own KWS23 reading.

Not measured: how long each group takes here; the limits are 20 minutes each, for about three to ten.
