# TAB3S14b: review, second part of two

I did not see the work. Nothing found is serious: no way to get a version given that is out, wanted back, unchecked, switched off or past a limit, and no way to write a list or a mode without the right to. The four repairs of the step are right; I took two of them out and saw their cases fail, for the other two I have the builder's word. Three new low points and one more side of an old one stay open, for the tracks that build the first kinds.

Model: fable
Verify: exit 0 in 6183 s, 175,696 tests, run by the track's session after the review: `main` ac70546eec was merged after the builder's run (TAB3S14b.review.verify.json)
Own fault: in the merged place kept.ts I let every read write its answer into the cache, so an older answer replaces a newer one; kept.test.ts found it ("has it counted from his call, and its end is that of his wait alone", 1 of 10 red). Taken back, the file is as it was.
Since TAB3S14a: in its files only this step's repairs G1 and G3 changed (apply-fns.ts, apply.ts, applies.ts and close.ts of the platform, tenant-apply.ts, tenant-applies.ts, tenant-watch.ts, steps/watch.ts, the judge of KTB 7), and both are right; lifecycle/delete.ts got lines of `main` beside the test engine's, whose own lines and order are unchanged; the migrations new since then are `main`'s and none of 4320 to 4329 or 4380.

**What I changed.** No product code and no test. Three documents:

- docs/ARCHITECTURE.md: three lines on what a kind's `current` must answer after an `apply` (TAB3-R3).
- autobuild/FINDINGS.md: TAB3-R1, TAB3-R2 and TAB3-R3, all low and open.
- docs/DECISIONS.md: one line `TAB3S14b (review)`.

No file outside `docs/` and `autobuild/` changed, so the three KPIs were not run again and no full verify is asked for.

**Frozen contract files.** The step's own change (`git diff a26a0b0a7d 32a6ae97f9`) touches none. The range named for this review also holds, from the merges of `main` and with `main`'s own records: `docs/contracts/configuration.md`, `docs/contracts/permissions.md` and `tools/contract-frozen.json`. The two that both sides changed earlier, `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`, are reviewed in autobuild/reports/TAB3CONTRACT.review.md: both stand. No repair of this step or of TAB3S14a touched what they say, so I did not read them again. Its two low wording points are for the next change of tenancy.md.

**What I ran.**

| Command | Result |
| --- | --- |
| `node autobuild/steps/tab3-checks.mjs attacks 51 58 …/given-out.test.ts` | attacks 51 to 58 each have a passed case |
| `… told platform list,start,arm,touch,apply,watch …/platform-guard.test.ts` | 46 stories passed |
| `… told tenant start,arm,touch,apply,watch …/tenant-guard.test.ts` | 37 stories passed |
| `… needs TAB3S14b`, `… tab2-files TAB3S14b`, `… found TAB3S14b` | has what it needs; 0 repairs in files of TAB2; 0 findings open |
| `node tools/verify.mjs --only check`, after my changes | exit 0 in 129 s |
| G2 and G4 taken out, their two cases alone | both red; put back |
| my own fault, kept.test.ts | 1 of 10 red; put back |

**Not run:** KTB 7, 8 and 9, the long test list of the brief, the three isolation files, typecheck and lint (only `.md` files changed), and the full verify. `tab3-checks.mjs verified TAB3S14b` could not compare: the tree of the full run is not in this clone.

## TAB3S14b: what is given out and what staff reach

Verdict: right.

**The four repairs.**

- **G1** (`endOverHand`, both homes): right. It is asked under the lock of the row, reads over the transaction it is in, takes the locks in the one order, and passes `rev`. On the platform the alert reads the record of the apply; in a tenant the watch tells, and tells again later when the count failed.
- **G2** (`validUntil` ends with the confirmation): right, to the millisecond. A page gives until `watchedUntil - 1 ms`, the server while `now < watchedUntil`. The other conditions that depend on time alone, the age of a read and the end of new units, a page already carried, so a page and the server now differ only by the 10 seconds of the cache.
- **G3** (`tellBlockedEnds`): right. A closing ends its tests with the origin `watch`, so the search finds them; a count is made once.
- **G4** (`experiment_worse` closes with the index row): right.

**The cases are honest.** They run on real rows and the real steps of both ticks. I took G2 and G4 out and saw attack 51 "a page drawn just before …" and attack 58 "the alerts along the whole way …, tenant" fail. Attack 52 compares whole answers at a held commit, so the state before and the state after are both proven in every run.

**The judge of KTB 7** has one rule more (rule 8: a watch that ends as `applied` while something else is in use). The builder did not play KTB 7 with G1 taken out, and neither did I. That histories reach this end is shown by the builder's first run, which was red in 14 of 1,000 for this very end.

**Low points, all open.**

| Id | What | At worst | Whose |
| --- | --- | --- | --- |
| TAB3-R1 | In a tenant the end of G1 is told to staff by the engine's own watch alone. `endTenantApplied` answers `false` to any other caller, and the later telling looks only for ends of the origin `watch`. | A kind that watches itself ends such a test and staff never hear of it. No code does that today. | part 44 |
| TAB3-R2 | `current` at the end of a watch is not marked as the kind's when it fails, unlike `apply`, `undo` and `finish` (the review of TAB3S14a). | A `current` that throws one of the engine's own codes is passed by in silence and the test never ends. | TAB5, TAB6, part 44; the mark is TAB3's when a kind needs it |
| TAB3-R3 | G1 asks more of a kind than before: after an `apply`, `current` must answer the `ref` and `content` the test holds for the winner. | A kind that words it differently has every watch end as `stopped`, `undo_blocked`, with an alert and without `finish`. | TAB5, TAB6, part 44; TAB3S16 in the hand-over |
| TAB3-V1 | Area: who may end a watch. Looked at afresh: open as the first review left it, and one more side of it since this step. | Low. | part 44 with TAB4 |
| TAB3-V2 | Area: a change by hand while a winner is watched. The end is repaired (G1); the days before it are as they were. | Low; no limit is passed. | part 44 |

V1 and V2 stand here by id, area and severity only; the full text is in `.tmp/tab3/review-open-points.md`, which is not committed.

Smaller still, and without an id:

- G1 writes `undo_refused_at` and `undo_code` on the record of the apply although nobody tried an undo. `applies.list` then shows a refused undo. The alert's text says what happened.
- In a tenant the change of G1 is audited as `experiments.ended` while its event is `stopped`.
- When one count of `tellBlockedEnds` fails, the other ends of that pass are not told either, and in `upkeep` the old units of that tenant are not deleted that day. The next pass does both.

**Judged, with the builder's answers.**

- **10 seconds twice** (TAB3-F7), **a late note** (TAB3-F8): agreed, low. Both end at the old version, uncounted.
- **The feature is off** (TAB3-F9): agreed, low. Design 7.3 says such a test counts as switched off, which is what a page does; the server gives the winner that is in use until the closing takes it back, five minutes at most. Frozen stories state the server's answer.
- **The stand-in rule**: right, and the one text of `experiment_none_allowed` tells both cases.
- **What is in use, what the row says and what `armFor` gives**: by the engine's own moves two of them differ for the 10 seconds of the cache at most, and with `fresh` only for an ask that was under way, which answers the state it read. They differ longer in two known cases: TAB3-V2, and TAB3-F9.

## TAB3S09b: the guard as it was changed

Verdict: right. Read whole: `chooseVersion`, `pageArm`, guard-run.ts, both arms.

- The winner stands in only after lines 2 to 4 of design 5.1 have passed: off, a wanted return and a pause all answer with no winner. It is never given without its own check for that act. When its facts come too late the read counts as failed, the test is paused, and nothing is given.
- A page and the server say the same for a unit of `a`, of the winner, of a dropped version and for nobody.

## TAB3S10a: staff procedures

Verdict: right. Read whole: procedures/experiments.ts, the staff's policy.ts, their contract entries.

- I found no way to write a list without `experiments.limits` or a mode without `experiments.manage`. A start with `confirm` writes what was waived on the test alone. `TAB3 attack 29` holds the matrix, and a test holds that policy.ts is the only writer.
- Every look into a tenant goes: the tenant exists, the log row of the request, the record of the look, then the data. The four moves that show nothing of a test (`create`, `start`, `setShares`, `stop`) write the log row first and answer ids, a `rev`, a stage and `undone` only.

## TAB3S10b: the seven alerts

Verdict: right. Read whole: alerts.ts.

- None stays true for ever by itself. `experiment_watch_silent` stays while a test cannot be confirmed (a kind this process does not know, a list that cannot be read), which is its reason. The platform's watch confirms a test also while testing is switched off, so the switch raises nothing.
- Heard by nobody: a tenant's silent watch (TAB3-F3, known), and TAB3-R1.

## TAB3S12: KTB 8 and KTB 9

Verdict: the times measure what callers get. The child notes when each ask was made and when its answer came, around the product's own functions; the judge counts by when the answer came. Pages draw with `pageArm` from an answer they keep. The figures of KTB 8 were stored: of 50 returns 30 went back by stored totals and 10 by units the engine measured. I read the asking loop and the judge, not the whole harness, and ran neither.

## The repairs of TAB3S11 to S13 in these files

Nothing wrong found in guard-run.ts, kept.ts, open.ts, policy.ts, touch.ts or the two `recheck` steps as they are now. I did not read migrations 4320, 4321, 4323 and 4380; their functions are read in TAB3CONTRACT.review.md.

## Merges

| Place | Verdict |
| --- | --- |
| kept.ts (TAB1S12b) | Right. A caller of `fresh` gets a read that begins after his call. A read that fails or hangs reaches those who wait for it and nobody else. An older answer never replaces a newer one, which my own fault proved a test holds. |
| The order of both ticks | Right. Platform: returns, closing, due units, verdicts, recheck, watch, old units, upkeep, index rows. Tenant: returns, figures, recheck, watch, index rows, old units. Both sides' text stands. |
| fleet/alert-rules.ts | Right: 24 rules, the seven after `experiment_figures_missing`, `ads_wrong_account` last. I did not count the 35 with the data lifecycle; its test does. |
| packages/db/src/platform-api.ts | Right. `platformApiIn` refuses a call with a time limit. `main`'s new `personal_switch` has one and goes through `platformApi` alone. |
| lifecycle/export-columns.ts, lifecycle/delete.ts | Right: the columns of this track are named; the three tables of the engine are deleted after the tenant's row, as before. |
| tenant-watch.ts, an account that is not open | Right: nothing is applied, ended or confirmed; a wanted return goes first. |
| `main` 44b7b2e62c and ac70546eec | Nothing of the test engine changed: its folders and tests are as at the end of the step. No line that names an experiment differs in contract.ts or export-columns.ts; audit.ts and platform-api.ts got `main`'s lines for the personal switch and for the staff member of an audit row, which I saw but did not review. |

Not read line by line: store.ts and tenant-store.ts beyond the stop and the commit of a move, the schema files, the isolation lists. The tests that hold them passed in the builder's run.

## The track as a whole

Both parts of the review are done, and both find the brake sound: what always holds (design 5.7) held against every attack of TAB3S07, TAB3S14a and TAB3S14b, and KTB 7, 8 and 9 met their targets in the runs logged on 30 December, since when no file of the test engine has changed. Nothing of this track is open at high or medium. Open at low: TAB3-F3 to TAB3-F9, TAB3-V1, TAB3-V2 and TAB3-R1 to TAB3-R3, each with its owner in autobuild/FINDINGS.md.

One thing the next tracks must know before their first kind: all of TAB3-V1, TAB3-V2 and TAB3-R1 to R3 are about a kind's own `current`, or about a kind that ends its own test. No product code registers a kind yet, so none of them can happen today. TAB3S16's hand-over to TAB5, TAB6 and part 44 should name them together.

Plan changes needed: TAB3S16, as the builder wrote, and the line above.
