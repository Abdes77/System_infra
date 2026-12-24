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

## Between TADKS11 and TADKS12 (track session)

The build and the review of TADKS11 found that nothing checks `total.limitMinor` and `funds.receivedMinor`,
and that a sum that is too large leaves the total null without naming a rate. Both briefs of the callers
(TADKS12, TADKS13) now say: refuse a raise, count as over, one fixed case each. Stricter only.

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
- (Answered on 22 December 2026, see the next window.) Open for the chain session: a moved end day at Google with `p + 1` in `itemAfter` (rule 5c), and the room the
  server has to leave below `largestDaily` (docs/DECISIONS.md, `TADK plan`). If it says yes: Q41.112, E8 and E9
  (34,000 and 42,000 plus 2 for the extra unit), `SPOT` (`item`, `spend`, `guard`), the briefs of TADKS09 to TADKS12,
  then `seal`; best before TADKS09 is issued.

## Integrate window after TADKS07 (22 December 2026)

The branch holds the chain session's branch and `main` (703e00eb). Two contract changes of design 14.5 came
with it (section 11, points 21 and 22). The plan has 23 steps now; done steps are untouched.

| What | Where |
| --- | --- |
| New step TADKS07A: both type members, the pause of a dropped account, `fc.assert` waited for | before TADKS08; TADKS09 and TADKS16 need it |
| `endDayMoved`: 5c for a moved end day at Google | Q41.110 to 41.112, E8 to E12 in Q41.115, decision 27; TADKS09, 09B, 10, 12, 15 to 18; `SPOT` |
| `largestMovableDaily`, `largestBudget` with `endDay`, honest comments | Q41.124, decision 28; TADKS14, 16, 19; exports |
| What the caller of `planChanges` owes, played by the stand-in | TADKS16, documented by TADKS19 |
| Seconds of `time`: one to two more per step from TADKS08 on (the plan half takes 6.4 s, 8 planned); 30 at the end stays | `plan.json` |

- `START` was 23b327381 then (1071cf86f since the next window), the merged tip of the chain session's branch: it holds `main` and nothing of `@erp/ads`.
  It is used by `base` only. `kept`, `verified` and `docs` look for the commits of TADKS09, TADKS09B and TADKS18 by
  their subject, `mended` compares with `HEAD`: a merge changes none of them. If a worktree of the old base stands
  at `/tmp/tadk-base`, remove it first (`git worktree remove --force /tmp/tadk-base`).
- Design 14.5 writes `platform: Platform`; no such type is declared there. The kernel uses `AdsPlatform` and the
  check `types` reads it so. For the chain session: write `AdsPlatform` in the design.
- The planner worked E8 to E12 and the budgets out with its model of one item; 20,000 histories each against
  the greedy platform passed the worst case in none (Meta, TikTok, Google with `endDayMoved`, Microsoft).

**Open points of TADKS03 to TADKS07 and their home**

| Point | Home |
| --- | --- |
| A plan can have over a million problems | ready message (TADA, staff screens) |
| Amazon: an ad without `productIds`; an age or gender is accepted | ready message (TADZ). No rule now: Amazon is held and connected only |
| Google `demand_gen` with negative keywords, unchecked on Google's pages | ready message (TADG2) |
| Meta: a form and a phone in one ad | ready message (TADF2) |
| Amounts TikTok cannot state (HUF, IDR, TWD); Meta amounts that round to 0 | ready message (TADT2, TADF2) |
| Microsoft: over 100 places and excluded places together | ready message (TADB2) |
| `dates` at the `startDay` of a running campaign; a last day that is over; every saved version | TADKS16, TADKS19, ready message |
| `still_runs` | TADKS07A |
| `fc.assert` not waited for | TADKS07A, check in `time` |
| A new ad group keeps an earlier end day when the runner moves the campaign's | ready message (TADS); safe side |
| Keywords that differ in capitals only: one is made, one paused | ready message (bindings) |
| A second campaign with a smaller id and nothing under it | TADKS17, property 7 (Repeat); ready message; no money at risk |
| New: a nearer end day of a new version costs at Google and can be refused | TADKS16, ready message |

## Integrate window after TADKS09B (22 December 2026)

11 steps are done; the branch holds `main` 1071cf86f, which is `START` now.

| What | Where |
| --- | --- |
| The decision lines of the case steps are on the Read lists | TADKS10 to TADKS14, TADKS16 |
| Five faults without a case (review of TADKS09) | TADKS10, "Five cases first"; tags in `ADDED`, `cases <kind> TADKS10`. The planner worked them out by hand and the reference agrees |
| Costless item without an end day | Confirmed, and narrowed for a budget in flight: TADKS11, with a case and a correction of the reference. The reference misses it today (30,400; 30,400; 50,400 instead of no figure) |
| Two readings the review of TADKS09B left open | Stricter one: rule 4 against the lowest budget (TADKS12), converting apart (TADKS13), a case each |
| An ended item next month, the range `end`, the costless rule | Q41.111, 2 and 8 now say what the cases say |
| A malformed account pauses all; zones; costless items; starts of waiting creates; `parentId` | ready message 12 to 14 |
| An unknown old budget in `itemAfter`; nine faults that cannot show | left, with the reason (docs/DECISIONS.md; review reports) |

`kept` compares only the cases of the committed step, and `cases` asks for minimum numbers, so added cases pass
both; a changed or missing one still fails.

**Test time.** Measured (seconds from the first test to the last, three workers): TADKS08 6.4 to 9.1; TADKS09 7.6
and 7.9; TADKS09B 8.7 and 8.5; the last gate run 9.4 of 11. The 834 cases of TADKS09 and 09B cost 1.4 s of one
processor; the plan half (`diff-*`, `plan-*`) 18 of the 23. No budget is raised: 13, 14, 16, 17, 20, 21, 24, 27, 30 stay. What was
planned too small is the last step: TADKS17's 500 histories need up to 10 s beside what stands then, and 3 s
were planned between TADKS16B and TADKS17. So any step may make older test files cheaper with the same cases
(`TADK-common.md`), and TADKS17 does it first when under 12 s are free. **Look at `time` in the window after
TADKS14:** over 17 s means a small step for the plan half's tests before TADKS15. One single test is near its own
limit: "applying the changes leaves none (seed 4)" took 1.40 s of 1.50; `ab.mjs` runs a failed check once more.

## Window after TADKS13 (22 December 2026, `main` 6befe96f merged)

| Point | What was done | Where |
| --- | --- | --- |
| 1 The total at a month end | New step TADKS13A. A trial of the rule on a copy of the package: all fixed cases of the guard and of the cost unchanged; 62 of 600 greedy stories ended a month over the total with the old sum, 0 with the new | Q41.114, 118, 119, 123, 124; TADKS13A |
| 2 Stricter rules of TADKS10 | In the spec's text, checked against `src/spend.ts` and `src/item.ts` | Q41.111 to 113 |
| 3 Speed | `speed <ms>` measures the guard, also at a month end: 5 in TADKS13A, TADKS14, 17B and 18, 4 in the new TADKS13B; `time` 19 in TADKS13A (TADKS14 had 20), 15 in TADKS13B; the later steps keep theirs. Trial: 4.5 ms today, 4.9 with the new sums, 4.0 to 4.1 with one cheaper check | tadk-checks.mjs, plan.json |
| 4 Never read figures | The higher reading; no tenant whose worst case fits is paused by it | Q41.123, TADKS13A |
| 5 Histories | Zones and both pairs, raises between the midnights, the sum on the platform's side, `forget_left_month`, `heldTwoMonths` of at least 1 % | TADKS16, 16B, 17, 17B, 18 |
| 6 docs/DECISIONS.md | 47 lines moved back, compared as a set: none changed; the second heading is gone; builders now write at the end of our section | TADK-common.md |
| 7 Scripts | Ids, tags, owed lines, spots (`turns`), `START` 6befe96f, sealed | tadk-checks.mjs |

**Not strict enough, and the smallest change of the contract.** The rule is strict enough for every month the guard looks at.
What it costs is waiting: raises rest for the hours between a tenant's zones (6 for Amsterdam and New York, 25 for the
farthest pair). Allowing `GuardAccount.from` to be the first of the month before while the accounts stand in two months (a
change of its comment, no new member) would let the guard add up the older month and lift the wait.
The third month (docs/DECISIONS.md, the line "open, for the chain session") is settled in the next window, below.

## Window after TADKS13A (22 December 2026, `main` 4a3dfb7e merged)

| Point | What was done | Where |
| --- | --- | --- |
| 1 "Plan changes needed" of TADKS13A and its review | The exception in Q41.114 has every condition; the closed files, the signatures and what is left of the speed work are in the briefs | SPEC.md; TADKS13B, 14, 18 |
| 2 Speed of a reference file | `Reference faster: <file>: <what>`; `mended` compares old and new: 9,580 answers for `spend.ts`, 4,006 for `total.ts`, 10 s. Tried: a comment passes, another settling time is found (2,043 answers) | tadk-checks.mjs, TADK-common.md |
| 3 Test time | `time` is the median of three runs, numbers unchanged. 48 s of one processor on three workers; 15.9 to 16.3 s in the last runs of the review, 19.2 at the slow end. 15 can be reached (12 % less; about half from a faster guard); the brief aims at 14 | tadk-checks.mjs, TADKS13B |
| 4 The month after the next | Rule and table; tried on a copy: 1 of 217 guard cases changes a figure, no verdict; the table equals the dearest `this` of all months of 2026 to 2033 for all twelve kinds | Q41.119, new step TADKS13C |
| 5 "Not read" taken for "nothing" | Two are decided and in TADKS13C (a connected account never read; "never spent"); six more places are listed for its builder and reviewer | Q41.110, 114, 118; TADKS13C |

**Test seconds to the end.** 15 after TADKS13B, 16 after TADKS13C, then the limits as they were: 20, 21, 24, 27, 30. If TADKS13B
stopped at 16, TADKS14 would still have 3 to 4 s and TADKS17 its 10 s for 500 histories: the 30 s do not hang on the last second.
Not run by the planner: the package's suite (it uses the shared test databases); the seconds are those of the last gate run.

## Window after TADKS15 (23 December 2026)

| Point | What was done | Where |
| --- | --- | --- |
| 1 A raise that works late | The day of a change counts by the higher budget. Tried on a copy of the package: 12,000 stories per platform against the simulator, 0 above (before: 2,911 at Google, 1,020 at Meta, 1,665 at Microsoft, sent-again changes among them) | Q41.111, decision 30; new step TADKS15B |
| 2 A budget or end day sent again | Counts the higher of "anew" and "not anew"; never lower than before on 8,413 changes per platform, but for items `itemAfter` never leaves | Q41.112, decision 30; TADKS15B |
| 3 Found while trying | A raise minutes after a pause (rule 3); rows while a change is in flight, and a start after a cut while paused (the caller's) | TADKS15B, TADKS16, TADKS18 |
| 4 Open for the track session | Five numbers in `tadk-checks.mjs` (`SPOT.spend` E5, `SPOT.guard` "month end, both in January"), then `seal`, before TADKS18 | docs/DECISIONS.md |

Test seconds: 22 at TADKS15B, then as before. The package stood at 12.3 s in the review of TADKS15.

## Window after TADKS15B (23 December 2026)

| Point | What was done | Where |
| --- | --- | --- |
| 1 A change on its way to the platform | Up to 60 minutes from the verdict count in `w`, in the guard, the budgets, the funds and the watchdog. Tried on a copy, 30,000 stories per platform from the instant of sending: 0 above (before, of 5,000: 220, 53, 105, 41, 23, 115) | Q41.110, 113, 119, 120, 123 to 125, decision 30; new step TADKS15C |
| 2 What the caller owes | Sent within 60 minutes of the verdict or judged anew; late arrivals in the histories | TADKS16, 16B, 17, 18 |
| 3 Old text | The example in Q41.112; the sentences on the five numbers | SPEC.md; TADKS17, 18 |

Test seconds: 23 at TADKS15C (20.0 in the review of TADKS15B), then as before: TADKS16 has 24, so TADKS15C aims at 21.

## For the ready message

1. **Exports beside design 14.5:** `itemAfter`, `largestBudget` (with an optional `endDay`), `largestMovableDaily`,
   `planVersionProblems`. `LiveObject.platform` is `AdsPlatform`.
2. **TADS, TADA: budgets at Google are planned with `largestMovableDaily`**, not `largestDaily`. With `largestDaily` the
   guard refuses every later move of the end day in a month of 30 or 31 days, and the campaign ends. With
   `moveBy: 3` it is 87 % of it and holds whatever was spent; the "89 %" of the design needs even spending.
   End days are moved on the first days of a month; with 35 days ahead they always come in time. It looks at
   the account limit only, not at the total or the funds.
3. **TADS: a running campaign whose move is refused:** `largestBudget` with that `endDay`, then the cut and the
   move on the same local day, the move after the cut is confirmed.
4. **TADS: `since` is written by `itemAfter` alone**, kept with `endDayMoved` (a column for it), and never set to null
   before its week and its month are over.
5. **`planChanges` pauses the campaigns of a dropped account itself.** `account_unknown` comes from it only for a
   row whose platform is none of the six: then the caller stops the object by hand and tells staff.
6. **The caller of `planChanges`:** runs `planVersionProblems` against every version saved before; passes over
   `dates` at the `startDay` of a campaign that already runs; does not send a last day that is over but pauses;
   at Google a nearer end day can be refused by the guard: then it pauses the campaign on the plan's last day.
7. **TADS:** a new ad group in a running campaign gets the campaign's present end day; the next move of the end
   day must reach every ad group. A list of problems can be very long: cut it before showing it or giving it
   to an AI (TADA).
8. **Bindings:** TADB2: more than 100 places and excluded places together do not fit one request. TADT2: amounts in
   HUF, IDR and TWD. TADF2: amounts that round to 0; an ad with a form and a phone. TADG2: negative keywords on
   Demand Gen. All: two keywords that differ in capitals only.
9. **TADZ (Amazon):** `checkPlan` accepts an ad without `productIds` and a limit of age or gender; the wire must
   refuse or the rule be added, else the limit is dropped unseen.
10. **Meta's figures** of the last 28 days are read again each time (TADKS02).
11. **Design:** 14.5 should say `AdsPlatform`; the figure "about 89 %" in section 11 point 21 needs its condition.
12. **TADS: one malformed account makes the watchdog pause all accounts of the tenant** (its spending is unknown, so
    the total cannot be shown to hold), and the guard refuses every raise. TADS checks what it builds before it
    calls: whole amounts in their bounds, days that exist, one row per item and day, one entry per id, zones that
    are names of the IANA list (an offset like `+02:00` is refused, and Microsoft's own zone names must be
    translated); and it alarms staff when an account is not computable. Q41.116 has the list.
13. **TADS: costless items** (an ad, ad group or keyword being switched on) only beside their campaign as an item of
    its own; and `parentId` is always filled in the live state, else `planChanges` may need a second call.
14. **TADS: a start whose create only waits, is suggested or was refused is `not_ours`:** the start is judged again
    when the create was sent. A running managed campaign without an end day at Google cannot get its first one,
    only a pause: every create carries one.
15. **TADS, TADP: a month end with accounts in several zones.** Between the first and the last midnight a raise or start in an
    account still in the older month is refused with `total_cap` and `worstCase` null. It ends by itself: the caller lowers
    and pauses nothing, does not act on `largestBudget` in those hours, and asks again when all accounts are in one
    month. Closed managed accounts count for it too. Resuming after a safety pause waits as well. The contract could lift the wait by
    letting `from` be the first of the month before (chain session).
16. **TADS: figures that were never read** count as nothing known and every day since the start as still to come; read them soon
    after a first start.
17. **TADS: a connected account is read once, completely, before anything is raised for the tenant**: until then every raise
    has `no_figures`. An item stays in the input with its rows until its last day is settled, also a removed one, and a
    person's campaign seen for the first time gets a row for every day since `from` on which it may have run.
18. **People's campaigns without an end day** count next month as the dearest month there can be, so a raise beside them can be
    refused with `next_month_cap` though the real next month would fit. A verdict's `accountNextMinor` shows that figure;
    `worstCase` shows the real next month.
19. **TADS: over a limit a cut can be refused** (TADKS18): while a campaign is in doubt, at Google for the rest of a month in
    which an end day was moved, no cut is small enough and `largestBudget` is 0. After a tenant lowers a limit TADS tries the
    cut and pauses when it is refused; a pause is never refused.
20. **TADS asks `watchSpend` once more before it sends a raise**, with the raise in `inFlight`, and does not send it when an
    account gets `pause`. `days` hold the highest budget of all changes on their way, each worked or lost.
21. **TADS: exchange rates** carry the 10 % margin of Q41.129, 2; beyond it only the watchdog holds the total. A change sent
    again after a lost answer is told to `itemAfter` once; a refused second attempt is read back after 60 s at the earliest.
22. `Deploy: nothing`; the outside failures `TADK-F<n>` of autobuild/FINDINGS.md.

## Pause of 22 December 2026, 16:50 UTC (the owner: one plan for the three accounts)

**State.** 14 of 23 steps done and reviewed. TADKS13 (`watchSpend`), build, attempt 1 of 4: the code, its
fixtures and tests and the decision lines are written; its builder was stopped during a last full verify,
before the report. On the tree as committed: 3,239 package tests, typecheck, lint, check, `run watch`,
`spot watch`, `signatures watchSpend`, `exports TADKS13` and `kept` pass. Full verify: exit 0 at 16:39 UTC
(1,598 s) on this tree but for `packages/ads/test/reference/spend.ts`, which was then put back to its
committed text; no full verify has ended on the exact tree. The build is not reviewed.

**To go on.** Same container: `node autobuild/ab.mjs resume`, then `next`. New container: first "Takeover in a
new container" above, `node autobuild/ab.mjs takeover`. Start the TADKS13 builder with the printed prompt and
this added: "The step's work is already in the tree (git diff 32cd01d7 HEAD -- packages/ads docs). Check it
against the brief, do not write it again, run the full verify, write the report." Then gate and review as
usual; the diff base (32cd01d7) is in state.json. Enable the check-in trig_01QLy9gB7zxwWGPs5rVPaVtF again.

**Still to do in the window after TADKS14** (all done in the window after TADKS13, above, but for building the test
databases again):
- `autobuild/SPEC.md`: Q41.112 and Q41.113 get the stricter rules of TADKS10 and of its review (lines
  "TADKS10" in docs/DECISIONS.md), because TADKS15 to TADKS18 work from that text.
- `guardChanges` takes 4.1 to 5.1 ms (median) against the 5 ms of Q41.132: plan room, never a higher target.
- The package's tests take 14.9 s of the 17 s allowed at TADKS13; over 17 s after TADKS14 means a small extra step.
- Merge `origin/main`, set `START` in tadk-checks.mjs to it, `seal`, build the test databases again.

## After TADKS18 (24 December 2026)

| Point | What was decided | Where |
| --- | --- | --- |
| Over a limit and in doubt no cut passes | Kept: the stricter side; only the pause is left. Loosening it needs a rule that judges a cut by what it costs once it worked, and both proofs | Q41.120; TADKS19; ready message 19 |
| Duties of the caller | The watchdog is asked before a raise is sent; `days` hold the highest budget possible | TADKS19; ready message 20 |
| `time 30` | Not loosened. Medians from 19.3 to 32.2 s on nearly the same tree in one day, by the machine. When it fails in the gate of TADKS19, the reading is repeated later; no check changes | TADKS19 "Not verified" |

## After TADKS17 (24 December 2026)

1. **Exchange rates.** The zero violations of TADKS17 rested on a stand-in that knew the rates of months to come. The rule is
   now one a server can keep (Q41.129, 2): the highest rate fixed so far plus 10 %. TADKS17B builds it into the stand-in and lets the
   rates differ by up to 9.4 %. TADKS18 uses the same rule in its own model.
2. **For the ready message (TADS):** that margin; a change sent again after a lost answer is told to `itemAfter` once; a refused second attempt is
   read back 60 seconds later at the earliest.
3. **Time.** The machine became slower, so the tests were made cheaper without losing a case (`reports/TADKS17-time.md`, reviewed in
   `reports/TADKS17-time.review.md`). 44 test files became 27: the names `kad1-1` to `kad1-4` of the brief of TADKS17 are `kad1/kad1.test.ts`.
4. Dates at the end of the year 9999 can make three functions throw: mended in TADKS18.

## After TADKS16 (24 December 2026)

The review of TADKS16 saw a limit passed only in histories without the watchdog (4 of 32,000, mended). Q41.130, TADKS17 and
TADKS17B now ask for 40 to 60 % of the histories without it. The check script, its hash and every target are unchanged.
