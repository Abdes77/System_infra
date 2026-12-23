STATUS: DONE

Done when:

1. `node autobuild/steps/tab3-checks.mjs told memory list,start,arm,touch,apply,watch packages/server-admin/test/experiments/guard/guard-stories.test.ts` -> `tab3-checks: 47 stories passed for memory`. Each is registered as `<home> GS<nn>: <title>` by `tellGuardStories(home, name, groups)` in `tell.ts`.
2. The stories bite: `describe('the stories bite')` in `guard-stories.test.ts` tells all 47 stories to ten faulty copies and compares the exact list of stories that fail, each with an `AssertionError`:
   - a refused unit is counted in `a`: GS17, 18, 20, 27, 29, 30, 32
   - a paused test draws: GS22, 23, 24
   - a drop begins no new stage: GS27, 29, 30, 31, 32
   - an undo overwrites a later change: GS36, 45
   - a kind applies in the mode staff first: GS33
   - a confirmation with an old rev is taken: GS14
   - the record is written outside the transaction: GS34
   - a silent watcher leaves a watched winner in use: GS22
   - a fourth test of the AI starts: GS11
   - time that testing was switched off counts: GS41
3. Later groups missing: `describe('the stories keep the order of the groups')` tells each group to a memory home without the later groups (and, after `list`, with only the five list members that `home.ts` names). All pass. A second case tells `apply` and `watch` to a home connected up to `touch`: every one of those stories fails and names the missing group.
4. No story reaches past `GuardHome`, none waits, no `skip`, `todo` or `only`: a case reads the sources of the stories, `kit.ts`, `home.ts` and `tell.ts` for their imports, those words, timers and `Date`. All stories also pass for memory homes named `platform` and `tenant`, each with and without `hasFresh`.
5. The three phases: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each exit 0.
6. The full run: `VERIFY-END exit 0 in 1533 s`; 1596 test files and 62917 tests passed. 26 files and 48 tests elsewhere in the repository are marked skipped; none is in this step's file.

Verify: exit 0 in 1533 s

Beyond the brief (scratch script, not kept): I broke the memory home in 65 other ways, one at a time. 62 failed at least one story at once. One survivor showed a weak GS03 (a followed kind that is not registered); the story was repaired and now catches it. The other two survive: `decide` without its check for `waits`, and `apply` without its check of the state. On a test that is already watched, the comparison with what is in use refuses the call anyway. But no story covers `decide` on a test that is `running`, because the brief does not say what should happen; see "For the reviewer".

Rule 14: nothing generic, so nothing was searched. Used from this repository: `@erp/experiment-rules` for every rule, `newId` of `@erp/db/id`.

Settled details:
- `tellGuardStories` takes a home or a function that is asked for a home before each story. A tenant's home needs the function, because GS43 takes the feature away from its tenant.
- `list` is always there with at least `save`; its other members are optional in the type. `start`, `arm`, `apply` and `watch` are optional objects. `touch` has no member of its own.
- Members added to the brief's: `list.unregister` (GS03), `arm.askTogether` (GS29, so that "at once" does not depend on luck), `apply.records` and `apply.killedAfterFirstCommit` (GS34 and GS42: a home that splits the work over two transactions passes a kill at the first write). `place` also takes `waived`, `read` also answers `waived`.
- `kit.ts` holds the shared limits, versions and helpers. `tellStory` ends the placed tests a story left open, so no tick of a later story meets them.
- The family `site` belongs to GS03 alone, because a family's mode is one row for the whole platform. GS01 therefore does not look at `site`.
- GS14 also covers a list saved after the amounts were shown; `changed_since` and `limits_missing` are both accepted there.
- GS33 also says: `no_winner` for a version the figures do not name, `staff_only` for the AI without a test, and staff cannot use a version that breaks a limit.
- GS31 checks "dropped, then the revision" by reading the test while `recheck` runs. It never fails a correct home, but it may miss a wrong one whose moment is too short to be seen.
- GS30 also says that a touch whose report failed drops the version at the next refused act.
- No transaction was added, so the lock table is unchanged. Three lines were added to docs/DECISIONS.md.

For later steps: what a home must do for each member stands at the member in `home.ts`. What is easy to miss:
- `now`, `pass`: the home's own clock, handed to everything that decides by time. `pass` runs no tick, and a confirmation must hold for at least a minute of it.
- `kind`: with `complete: true` it saves the `suggested` value of every limit of staff, per currency, and of `ENGINE_LIMITS` for a kind the engine watches. `currencies` is a function, asked anew each time.
- `place`: checked against the newest revision, confirmed unless `silent`. While `watching`, the winner is in use and the apply record (before `a`, by `origin`) and the stage of 9,000 to 1,000 are written too.
- `endPlaced`, `recheck`, `tick`: only tests and kinds of this home. Files run beside each other in one database, and GS41 lets 14 days pass.
- `confirm`, `silence`: move the end of the last confirmation. `read`: `dropped` is the code or null, `returnWanted` is a boolean. `events`: the names `dropped` (with its version) and `ended` are counted.
- `list`: every home needs `save`, `read`, `setMode`, `inUse` and `putInUse` after the group `list`, a tenant's home too. `read().rev` is what `save` compares, not necessarily the test's `limitsRev`. `in_use_breaks` carries `breaks: { subject, ref }[]`, each thing once. `save` does not check open tests; `recheck` does.
- `start`: `limits_missing` and `changed_since` of a kind that confirms amounts carry `codes`, `rev` and `amounts` (the facts of each version, under their names).
- `arm`: `switchOff('all')` must not reach homes in other files. `unitFor` finds a unit for the present stage. `touches` sums over the days. `noted` answers one version for each row.
- `apply`: `undo` that is refused keeps its note for staff. The two `killed…` members resolve after the kill, throw when nothing was written, and do not count a confirmation of the watcher as a write.
- `watch`: `figuresFail` makes the reading of figures fail, `loseFeature` takes the feature from the tenant.

For the reviewer:
- No story says what `decide` does on a test that is `running`, and none lets a tick move a test that runs or waits. The brief has neither. If a later step needs them, now is the time to add them, as the files are frozen after this step.
- GS23 is strict as the brief says it: a unit that was given `b` still gets `b` within 10 seconds while nothing can be read. A home that falls back to `a` at once fails it.

Deviations:
- `memory-guard-home.ts` has 497 lines, over the brief's "about 450", and its rows, transactions and rule-free members are in a second file, `memory-rows.ts` (207 lines). Together the reference has 704 lines.
- Two files the brief does not name: `kit.ts` and `memory-rows.ts`, both in the folder this step owns.
- docs/ARCHITECTURE.md got one line: `server-admin` may import `experiment-rules`. The older sentences there that no package imports it yet were left as they are.

Skipped: none.
Flaky: none.
