# Plan review of track TADK

The planning agent wrote the plan from `autobuild/SPEC.md`. Three critics read it: completeness and
architecture, step design, and model, effort and cost (all on Opus at high; Fable reviews wait for the
owner). The track session decided the open choices; the planning agent applied the findings. The plan
has 22 steps: the outline's 19 and three split off (TADKS09B, TADKS16B, TADKS17B).

`node autobuild/ab.mjs validate`: no errors, no warnings. The three warnings of the first plan (M1, M2 and
M3 without an `integrate` step) are gone: TADKS02, TADKS07, TADKS09B, TADKS14 and TADKS17 are of that kind.

## Decided before the review

- `plan.models` leaves out `fable`: the retry ladder and the third review try would start it.
- The full verify is run by the builder, not by the gate (`autobuild/CHAIN_C.md`, difference 8).
- The spec's table E1 to E7 names settled days that Meta and LinkedIn (48 hours) cannot have reached: in
  those cases `now` is noon of the next day. The completeness critic computed all 28 pairs too: agreed.

## Critic 1: completeness and architecture

| # | Finding | Done |
| --- | --- | --- |
| 1 MUST | TADKS12's property "with them in flight" contradicts Q41.119 | Applied: every subset of the allowed changes, applied or not, lists with one budget change per item |
| 2 MUST | Two monotonic properties of TADKS10 are false | Applied, with the conditions; the jump at `b = p` (33,988; 44,000; 34,012) is a test |
| 3 MUST | `test/reference` locked while corrections are allowed; `spot` and `capabilities` too narrow | Applied: out of `protect` from TADKS09B on, line `Reference corrected:`; `capabilities` takes every more generous spending value; `Plan changes needed:` |
| 4 MUST | A person's campaign and the day-rule-only platform have no way through the gate | Applied: internal `createWorld` in `src/simulate/world.ts`, `createSimPlatform` a thin wrapper |
| 5 SHOULD | Watchdog only in a quarter of the histories, not enforced | Applied: in every history, lowered only by measurement, never under a quarter, counted by the gates |
| 6 SHOULD | No gate runs the fixed cases itself | Applied: `tadk-checks.mjs run` |
| 7 SHOULD | The proof's strength is reported by the program under test | Applied: raw counts in `.tmp/tadk/`, every share worked out again |
| 8 SHOULD | One seed for three runs | Applied: 17, 18, 19; the independent proof with 41 and a second seed its brief does not name |
| 9 SHOULD | The independent proof shares calendar, conversion and table | Applied: own code and constants, `proof-imports` |
| 10 SHOULD | TADKS14: "the guard allows a change to it" cannot hold | Applied as proposed |
| 11 SHOULD | `hardLimit` test covers three functions | Applied: three more in TADKS14, and the check `hardlimit` |
| 12 SHOULD | The check script is not guarded in reviews | Applied otherwise: every gate begins with its SHA-256, which stands in the guarded `plan.json` |
| 13 SHOULD | No planning record | This file |

## Critic 2: step design

| # | Finding | Done |
| --- | --- | --- |
| 1 MUST | A red test from outside leads to BLOCKED | Applied: pull request 103 is merged into the branch; procedure, table of known failures, `base`, in `TADK-common.md`. The line `Verify: outside failure:` was taken out again on 22 December 2026 (see the end) |
| 2 MUST | Shallow clone breaks TADKS19 | Done by the track session; see "Takeover" |
| 3 MUST | A finding of TADKS02 has no moment for repair | Applied: kind `integrate` on five steps |
| 4 MUST | TADKS10 can deadlock on the reference | Applied, as critic 1 no. 3 |
| 5 MUST | "Mending" against `protect` | Applied: the line `Found in an earlier step:`; `change.ts` free in TADKS06 |
| 6 MUST | TADKS15's suggested solution fails its gate | Applied, as critic 1 no. 4 |
| 7 MUST | `Mended:` lines are lost on a retry | Applied: written at once into docs/DECISIONS.md, read there by the gate; check `mended` |
| 8 SHOULD | One missing path switches `protect` off | Applied: only paths that TADKS01, TADKS06 or TADKS09 must have made; `package` and `cases` prove they exist; TADKS15 has a check instead of 17 paths |
| 9 SHOULD | Check script unguarded in reviews | Applied (SHA-256) |
| 10 SHOULD | The exact match on `Verify: exit 0` | Applied: the grep is gone, `report` ignores list marks and what follows; form to copy in `TADK-common.md` |
| 11 SHOULD | 5 s limit bites under load | Applied: 1.5 s a test measured alone, seconds per step from TADKS07 on |
| 12 SHOULD | TADKS17 is more than one sitting | Applied: TADKS16B; the planted faults run in TADKS17's gate |
| 13 SHOULD | Replacement steps break the checks | Applied: a trailing small letter is ignored |
| 14 SHOULD | Runners frozen by wording | Applied: in `test/run/`; only `fixtures/**/*.json` is frozen |
| 15 SHOULD | TADKS19 reads a file git ignores | See "Takeover" |

## Critic 3: model, effort and cost

| # | Finding | Done |
| --- | --- | --- |
| 1 MUST | Red base commit | As critic 2 no. 1 |
| 2 MUST | No time margin, speed checked too late | Applied in part: gates in TADKS16 and TADKS17, but 45 and 60 ms side by side on all processors in place of 35 and 50 (60 ms is 25 minutes; the watchdog now runs everywhere). "Never under 1 in 20" refused: the floor is a quarter |
| 3 MUST | KAD1 and planted faults side by side | Applied: one after the other; `once` refuses to start beside another proof or a verify |
| 4 MUST | 500 histories in one file take over 30 s | Applied: four files of 125; TADKS16's 200 become part of them |
| 5 MUST | `time` checked first in TADKS17 | Applied: from TADKS07 on (8, 9, 9, 10, 12, 13, 15, 16, 18, 19, 22, 25, 30 s) |
| 6 MUST | A dropped review passes silently | Applied: `reviewed` in the gates of TADKS16, 17B, 18 and 19; see "Dropped review" |
| 7 MUST | The independent run in one process | Applied: one child per processor, 10 minutes, `timeout_s` 2400 |
| 8 SHOULD | Reviewers' full verify | Applied: `Checks: exit 0`; full only in TADKS01, 17B, 18 or for files outside the package |
| 9 SHOULD | `max_attempts` 3 | Refused: the chain's procedure fixes 4 |
| 10 SHOULD | Heavy proofs repeat on unchanged code | Applied: `once`. A failure is not stored, so `ab.mjs` still repeats it: it may come from a loaded machine |
| 11 SHOULD | Gate order | Applied: hash, report, quick checks, three phases, tests, heavy proofs last |
| 12 SHOULD | Stale `Verify:` line after a retry | Applied in `TADK-common.md` |
| 13 SHOULD | TADKS17's run times | Applied: `play` uses all processors; no shrinking with `--plant`, at most 2 minutes else |
| 14 SHOULD | Looking at a long run costs turns | Applied: the exact waiting command |
| 15 SHOULD | Fixture diffs too large to review | Applied: `show`, answers hidden until asked for |

## Second round (step design critic, the only one asked again)

Two MUST findings, both applied: `capabilities` also reads the review report of TADKS02 (and of a
replacement step); the import rule of TADKS01 names what `src/simulate` may import, `./world.ts` and
types from `../index.ts` included. The other MUST findings of round 1 were confirmed as solved.

## For the orchestrator

**Before `init`.** `git rev-parse --is-shallow-repository` says `false`; a full verify on the base has ended
(add what is still red to the table in `autobuild/steps/TADK-common.md`); then
`node autobuild/steps/tadk-checks.mjs seal` and `node autobuild/ab.mjs validate`.

**Never while an agent works or a gate runs:** another builder, a test run, a verify. In TADKS16 to TADKS19
the times are measured. `once` refuses to start while a verify is alive; after a stopped gate look for
what it left (`pgrep -fa 'vitest|tools/verify.mjs|worker.ts'`) and stop only what this run started.

**Integrate windows** (the gate answers `milestone_closed` and issues nothing):

| After | Do |
| --- | --- |
| TADKS02 | Read `Plan changes needed:` and `Higher than the table:` in the report and in the review report. If a value is higher: correct `CAPS` and the worked numbers of that platform in `SPOT` (E1 to E7, `budget`, `guard`, `watch`, `item`) and the brief of TADKS09, then "Changing the check script" |
| TADKS07 | Paths, hashes and problem order that TADKS09 and TADKS16 rely on |
| TADKS09B | `Unclear:` and `Found:` lines; readings that change a brief of TADKS10 to TADKS14 |
| TADKS14 | Names under `Provides:` against TADKS16 and TADKS16B; any changed worked number |
| TADKS17 | Milliseconds per history and the watchdog's share (`play`); planted faults; briefs of TADKS17B to 19 |

In each window also run `node autobuild/steps/tadk-checks.mjs reviewed <next step>`, and rebuild the local test
databases (the commands stand in `TADK-common.md`). With no change `node autobuild/ab.mjs next`; else edit,
`validate`, `node autobuild/ab.mjs replan`. A number is changed only because a rule became stricter or a
vendor's page allows more; never to let a step pass.

**Changing the check script.** Every gate begins with the SHA-256 of `autobuild/steps/tadk-checks.mjs`. After
an edit: `node autobuild/steps/tadk-checks.mjs seal` (writes the new hash into every step of `plan.json`),
`validate`, `replan`. Only while no step is in progress: in a window, or in a rescue. If a step reports
BLOCKED because a worked number no longer holds, the rescue is that moment. When a gate fails on the
hash, an agent changed the script: put it back with `git checkout -- autobuild/steps/tadk-checks.mjs`.
A changed script also makes stored passes of `once` void; that is meant.

**Replacement steps.** `<old id>` and a small letter: `TADKS10a`, `TADKS09Ba`. `exports`, `report`, `mended`, `kept`,
`reviewed` and `docs` then treat it as the old step. Keep the old id in the arguments of `once kad1` and `kad1`
(the row of docs/KPI_LOG.md). When a step that makes fixed cases is split, its last part must hold all of
them: `kept` compares with the newest commit of that id. New text in `plan.json` needs the hash too: `seal`.

**Dropped review of an owed step** (`"review": "dropped"` in the gate's answer or in `state.json`). Look after
every owed step: TADKS02, 09, 09B, 10 to 17 with 16B, 17B, 18. `ab.mjs` keeps the build as done and goes on, and
issues the next step in the same answer, after which `replan` refuses. So **before the gate of a third review
try** of such a step run `node autobuild/ab.mjs pause "last review try"`: the gate still runs, and nothing is
issued after it. If the review was applied: `resume`. If it was dropped: add a step `<id>a` of kind `test`,
opus at high, review opus at high, whose brief is "review the diff of `<id>` as its brief's Fable-owed line
says, mend what is wrong", with the checks of `<id>`, directly after it; put it into `depends_on` of the
steps that need `<id>`; `seal`, `validate`, `replan`, `resume`. The gates of TADKS16, 17B, 18 and
19 fail without it, and no builder can repair that.

**Takeover in a new container.** `git fetch --unshallow origin` when the clone is shallow (TADKS19's
`frozen.mjs --reviewed` needs the old merges); `pnpm install`; database start, `pnpm db:setup`,
`pnpm db:migrate --target test` and `--target split`. `.tmp/` is lost, and with it `verify.json`, `outside.json`
and the stored passes: proofs run again by themselves, but a TADKS19 between build and gate must be **built**
again.

**A red test from outside** (`autobuild/CHAIN_E.md`, difference 12). No step closes on a red run: `report` takes
only `Verify: exit 0`. The builder writes the test to `autobuild/FINDINGS.md` as `TADK-F<n>`, names it in the
report (`Outside failure:`), and runs again with the machine to itself. After three red runs it reports
BLOCKED: rebuild the test databases, see that nothing else runs, then `node autobuild/ab.mjs retry`; a second
BLOCKED of the same step would block it for good, so change something first (the cause, or the hour).
`tadk-checks.mjs base` tells whether a test fails without this track (a worktree at `/tmp/tadk-base`; remove it at
the end with `git worktree remove --force /tmp/tadk-base`); it closes nothing. If `main` is merged into the
branch during the run, set `START` in the script to the new base commit and `seal`.

**Closing.** `autobuild/CHAIN_C.md`, differences 6 and 9; `Deploy: nothing`. Merge `main` again before "ready"
(`autobuild/CHAIN_E.md`).

## Integrate window after TADKS02 (22 December 2026)

TADKS02 and its review read on the vendors' pages that more may be spent than the spec said. Changed
before any money step was built; every rule became stricter; done steps and their briefs are untouched.

| What | Where |
| --- | --- |
| Meta's and TikTok's week starts anew at a budget change; Meta 7.25 × with an end day; LinkedIn's day rule after a change; `since` over a month end | Q41.110 to 41.113, 41.120, 41.124, 41.126; decisions 23 to 26 |
| Google's month starts anew at a moved end day, nearer or later; rule 5d taken as it is | Q41.110, 41.112, 41.113, 41.119, 41.120, 41.125, 41.126; decisions 27 and 28 |
| Table of Q41.115: Meta with and without an end day, E8 and E9 new | Q41.115, `SPOT`, tags in `KINDS` |
| Own table of the simulated platform, from the pages | TADKS15 |
| Rare end-day moves in the stand-in; two more planted faults; pages for the independent proof | TADKS16, 17, 18 |
| Only `Verify: exit 0` closes a step; findings `TADK-F<n>` | `TADK-common.md`, `report` |

- The planner worked every number out again with a model of its own. It agrees with both reports except for
  Meta's E4: 41,350 and 41,825, not 39,600 and 40,075. The reports count 0 for 9 January by the cap of its
  week; but `since` lies in a later week, and rule 4a, like 5a for months, gives no cap then.
- `CAPS` stays: no number of `CAPABILITIES` changed. The line references to `autobuild/SPEC.md` in the briefs were
  moved with the text.
- Open for the chain session: a moved end day at Google with `p + 1` in `itemAfter` (rule 5c), and the room the
  server has to leave below `largestDaily` (docs/DECISIONS.md, `TADK plan`). If it says yes: Q41.112, E8 and E9
  (34,000 and 42,000 plus 2 for the extra unit), `SPOT` (`item`, `spend`, `guard`), the briefs of TADKS09 to TADKS12,
  then `seal`; best before TADKS09 is issued.
