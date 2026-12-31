# Plan review of track TAB3 (23 December 2026, two rounds)

## Round 1

Three critics read the first plan (23 steps): completeness and architecture (A, 15 findings), step design (B, 13), model, effort and cost (C, 11). Each finding was checked against the files. 38 of 39 were applied, one was not (C10, decision of the track session). The plan has 23 steps again: S02b was joined to S02a, S03b was cut in two.

## A: completeness and architecture

| # | Result | Where, or why |
| --- | --- | --- |
| A1 MUST | applied | S08a, S08b, S10a, story GS45: a stop of a watched winner takes it back first; blocked: `stopped`, `undo_blocked`; an undo that throws refuses the stop |
| A2 MUST | applied | S08a, S08b, story GS46: `in_test` for an apply without a test and the undo of another apply while a test of the subject is open |
| A3 MUST | applied, stricter | S04, story GS44: ref **and** content of `a` must be what `kind.current` answers, else `changed_since` |
| A4 MUST | applied | S08a, S08b: no `verdict` argument; the server reads it in one function per home, with a seam for software tests only; S03a: `applyRefusal` gets the whole verdict and answers `no_winner` |
| A5 MUST | applied | S04 point 3: the kind's row `'update'` for an AI test, an advisory lock on tenant and kind in a tenant |
| A6 MUST | applied | S02a, S02c: 80 for every code; S03b: `defineTestKind` refuses a limit code over 76 |
| A7 MUST | applied | S06a, S06b: the clock is read again in each round and before the answer; all loads of an ask get 1.5 s; cases with facts of 11 s and a database that never answers |
| A8 MUST | applied | S08b follows design 7.6: closing ends the test as `stopped`, `feature_off`, in the change of the undo; story GS43 says so |
| A9 MUST | applied | S02a: `rev` default 0; S03c has the case |
| A10 SHOULD | applied | S04: the AI's limits bind when the test's origin or the caller is `ai`; a draft the AI rewrites becomes `ai` |
| A11 SHOULD | applied | S01 (`complete`, GS08), S03b |
| A12 SHOULD | applied | S06a |
| A13 SHOULD | applied | S02a: DELETE taken from `erp_admin` on applies, and on kinds too |
| A14 SHOULD | applied | S03b; a code that begins `engine.` or holds a `:` is refused as well |
| A15 SHOULD | applied | S03b, `notes.differences` |

## B: step design

| # | Result | Where, or why |
| --- | --- | --- |
| B1 MUST | applied | S01: order of the groups, a story uses its own and earlier ones only, base members `place`, `recheck`, `confirm`, `silence`; the staff half of GS32 is GS47 in `apply`; proven by homes without the later groups |
| B2 MUST | applied | `notes.after_merge` names the case and how it is adapted; TAB1 was asked too |
| B3 MUST | applied | `notes.after_merge` (42 and 40 `keep` tables, tests before `resume`), TAB3-session.md point 2 |
| B4 MUST | applied | S11, S12: repairs in this track's files with a case and `Repaired:`; stories, contract tests, applied migrations and `packages/experiment-rules` stay protected; the gates run all stories |
| B5 SHOULD | applied | S11, S12: a finding stays red on the same code whatever a second run says, and is played 20 times first on other code; command `found` |
| B6 SHOULD | applied | S12 |
| B7 SHOULD | applied | S02c: the comparison stands in packages/server-admin; TAB1's test of the columns is in Owns |
| B8 SHOULD | applied | TAB3-session.md point 1, `notes.pauses` |
| B9 SHOULD | applied | TAB3-session.md (new); pause when the agent before the wait is started. The check-in prompt has to name the file: the track session's work |
| B10 SHOULD | applied | S03b reads, S03c writes |
| B11 SHOULD | applied | S11: 800 s of its own, histories in which the fault can occur |
| B12 SHOULD | applied | checks of S15 |
| B13 SHOULD | applied | S06b |

## C: model, effort and cost

| # | Result | Where, or why |
| --- | --- | --- |
| C1 MUST | applied | `reviewed` in tab3-checks.mjs; `needs`, the first check of every later step, asks it too; `notes.required_reviews` for a step that replaces one |
| C2 MUST | applied | `fable skip` works while the review is issued and its agent did nothing |
| C3 MUST | applied | `same-as-reviewed whole` in the gates of S15 and S16; TAB3-session.md point 6 for a repair and for the merge at closing |
| C4 MUST | applied | reading lists of S07 and S14 |
| C5 SHOULD | applied | S07: Q43.301 to Q43.307; S14: Q43.308 to Q43.312, in the reviewer's second pass |
| C6 SHOULD | applied | the reading is recorded with `fable on` or `fable skip`; Opus passes only at 70 % or more, or `unreadable`; wording aligned |
| C7 SHOULD | applied | `needs` refuses while fable is switched on |
| C8 SHOULD | applied | S10a opus high |
| C9 SHOULD | applied | S02a holds 4320 to 4322 |
| C10 SHOULD | **not applied** | every step that changes the tree keeps its full `pnpm verify` (CLAUDE.md); S01 and S16 lost their exemption (`notes.gates`) |
| C11 SHOULD | partly | the gate's own measuring runs stay; S16 copies the figures from autobuild/kpi.json, which the gate of S15 wrote last |

## From track TAB2

`TestReport` gets `drop` in both homes; the Verdict is taken from the report, never from the event `verdict` (S08a, S08b, `notes.differences`).

## Round 2 (one critic, D, 9 findings, all applied)

| # | Result | Where, or why |
| --- | --- | --- |
| D1 MUST | applied | S02a: the fingerprint covers `experiment_touches` by tenant only, not `experiment_kinds` |
| D2 MUST | applied | S02a: column `undo_refused_at` in both applies tables, bound to `undo_code` by a check; S08a and S08b write it, S10b reads it |
| D3 SHOULD | applied | S02a: `module_setting_presets_of` as the example, codes in three places |
| D4 MUST | applied | TAB3-common.md, "One lock order", for start, stop, decide, apply, undo, touch, recheck, save, mode and the confirmation; S02c, S03c, S04, S05, S08a, S08b, S09a, S10a point to it; rounds without a deadlock in the tests; S07 and S14 judge it |
| D5 MUST | applied | S08a, S08b: `applied` with a standing apply finishes without an undo; every other outcome undoes first and keeps the outcome asked for |
| D6 MUST | applied | S03c, story GS06: version `a` of every open test is checked at a save. S10a names what an undo beside no open test puts into use against a limit |
| D7 SHOULD | applied | S01: `told()` is a member of `apply`, read from the rows |
| D8 SHOULD | applied | S11, S12 protect TAB1's files in `packages/experiments` by name; `src/page.ts` stays free |
| D9 MUST | applied | with D4 and D5 |

**TAB7 is merged (198232f0c).** Its wait is gone from `notes.pauses` and TAB3-session.md; `needs TAB3S03a` passes. The briefs were compared with the merged package and with TAB7S08's "For the chain session": names and signatures agree. Made clearer: which names `surface.test.ts` gains (S03a); nulls of a test for `chooseVersion` (S06a); `returnCode`, `dropped`, `limitsComplete`, `off` for `nextMove` (S09a; `offMs`, `applied`, the row of `a` were there); waived codes with their currency (S04); an act without a limit, and the fact `currency` (S16). A `never` touch while a test waits is treated as while running, taken by default; S03a writes the line to docs/DECISIONS.md.

## Tried out

In a throw-away repository with this plan and `ab.mjs`: `fable on` refused at 71 %, `skip` refused at 12 %; the review of S07 issued on Fable, the switch to Opus after a refused call, and `ab.mjs` still counting it as "no work"; the switch refused when files had changed; `reviewed` and `needs` refusing a dropped review and an Opus review without its FABLE_OWED line; `found` with an open, a closed and an unnamed finding. Commands that need the track's own code run for the first time in their steps.

## Warning of the plan check

"The last step should be kind accept": the documents come after acceptance on purpose; S16 changes no code, and its gate proves it.

## After the first part of TAB1 (23 December 2026)

The briefs TAB3S02c to S16 were compared with TAB1 at b8be7dfb (merged) and with its finished step S09a. Where each point went: autobuild/steps/TAB3-after-tab1.md. What changed beyond names:

| Found in the code | Result | Where |
| --- | --- | --- |
| `startPlatformTest` locks the test's row, then the subject; the lock order of this track is the other way round, so a start and a stop could wait for each other | the start is turned round, in both homes | S04, TAB3-common.md |
| `policyIn` made a missing row before it locked the family's: with `setMode` of a family that is a circle | each row at its turn, in the order of the keys; the family's row is made too | S03c |
| `authDb` and `platformApi` share a pool of 4 without a time limit; `current`, `facts` and the verdict were to be read inside a transaction over a second connection: four at once hang for ever, and the database sees no deadlock | `platformApiIn(tx)`, a connection argument everywhere, cases with six at once | TAB3-common.md, S03c, S04, S08a, S11 |
| gates.ts lies in `packages/server` and cannot import `policyIn` of the staff side; its `run` has neither tenant nor reader | the home hands both over | S04 |
| a tenant's system actor is always a `kind`: no test of the AI there, and a blocked undo at closing would have been marked as done | `by` for the system actor; closing acts as `watch` | S04, S08b |
| new shares and stop take a `rev` | every move decided on what was read passes it | S05, S08a to S10a |
| the tenant job sends index rows first, for up to 8 of 20 seconds, and fails without the platform | returns, recheck and watch stand before it | S05, S09b |
| a platform step meets the tests of every test file | seam `kinds` | S05 |
| open.ts has the cache the policy needs | taken out and shared, no second one | S03b |
| two notes at the very same moment can both count | nothing is done: no limit, drop or version depends on it; awaited in one process | S06a, S11 |

**Order.** S10b stands before S10a; KTB 1 and KTB 2 through the real gate moved from S04 to S11, because their harness is TAB1S10. So 13 steps, TAB3S07 with its required review among them, need nothing that is still to come. `tab3-checks.mjs needs` asks for TAB1 step by step and refuses steps and runs that are not TAB3's. TAB3S14 waits for all code of TAB1 and reads what its merges changed in the files TAB3S07 reviewed.

**Protection opened in one place:** S02c may change `docs/contracts/tenancy.md` (its §3 has no rows for this track's three functions; recorded and reviewed by TAB3S07); no check was dropped. Added: `docs/contracts/tenancy.md` in S02c, `packages/db` in S03c, S08a and S08b, the fleet tests in S05, KTB 1 and KTB 2 in S11, TAB1's five migrations in every protect list.
