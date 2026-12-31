# TAB3S01 · Stories first: 47 stories of the guard, applying and going back

## Outcome

`packages/server-admin/test/experiments/guard/` tells who gets which version, who may put one into use and how the old one comes back, before a line of the server side exists: 47 stories against a small interface (`GuardHome`), not against SQL. A reference home in memory passes all of them, so they can be satisfied and the gate stays green. Later steps connect the platform's and the tenant's home and **may not edit the stories**: what you write here is their specification.

This step needs `@erp/experiment-rules` (TAB7) only. The words of a test (state, stage, version) are plain values of your own interface; do not import, copy or imitate `@erp/experiments` or a store of TAB1.

## Read

- autobuild/steps/TAB3-common.md ("What always holds" is what the stories tell)
- packages/experiment-rules/src/{contract,guard,limits,move,policy}.ts
- packages/server-admin/package.json; .dependency-cruiser.cjs where it lists `packages/server-admin`; vitest.config.ts lines 1 to 60

## Owns

- packages/server-admin/test/experiments/guard/** (new): `home.ts` the interface, `list.ts`, `start.ts`, `arm.ts`, `touch.ts`, `apply.ts`, `watch.ts` the stories, `tell.ts`, `memory-guard-home.ts`, `guard-stories.test.ts`
- `"@erp/experiment-rules": "workspace:*"` in packages/server-admin/package.json, `T('experiment-rules')` in its list of .dependency-cruiser.cjs, pnpm-lock.yaml by `pnpm install`

## Interfaces

`GuardHome` has the members below; you may add some, and every later home fills them. Group members are optional objects (`list?`, `start?`, `arm?`, `apply?`, `watch?`), so that a home can be connected group by group. **The groups have an order: `list`, `start`, `arm`, `touch`, `apply`, `watch`. A story uses the base members and those of its own and earlier groups only**, because the steps that connect them come in this order; `list.save` is there for every home.

- `name: 'memory' | 'platform' | 'tenant'`, `hasFresh` (can the caller ask for a read made now), `now()` and `pass(ms)`: the home's own clock, not the real one.
- `place(kind, subject, versions, { state, winner?, shares?, origin?, silent? })`: a test put straight into `running`, `waits` or `watching` in the rows, past every gate and function; `endPlaced(id)`; `recheck()`: the open tests are checked against the newest list; `confirm(id)` and `silence(id)`: the watcher did, or did not, confirm in time; `read(id)` → state, winner, outcome, code, versions with `dropped`, stages, `limitsRev`, `returnWanted`; `events(id)`.
- `kind(spec)`: a kind with `family`, `watchedBy`, `confirmsMissing`, `follows`, `currencies`, `limits` (`LimitSpec[]`) and what is in use for a subject; answers its key. Its version `a` is what is in use unless a story says otherwise. `complete: true` confirms its list with a value for every code, for a kind the engine watches also for the engine's own two (`test_share_most`, `tests_at_once_most`); without them such a list is not complete. A version is `{ ref, facts }`; `facts` may be `'throws'`.
- `list`: `mode(kind)`, `setMode(kindOrFamily, mode, rev?)`, `save(kind, values, { rev, reason })`, `read(kind)` → `{ rev, values, complete, missing }`, `history(kind)`, `inUse(kind, subject)` and `putInUse(kind, subject, version)` (staff change it outside a test).
- `start`: `draft(kind, subject, versions, shares, origin)`, `replace(id, versions)`, `start(id, by, confirm?)`, `shares(id, shares, by)`.
- `arm`: `ask({ kind, subject, unit, act, fresh?, feature? })` → `{ give, counts, why }`; `unitFor(id, version)`: a new unit that will be drawn into that version; `noted(id, unit)`; `switchOff(scope, off)`; `endIntake(id)`; `unreadable(fn)` (nothing can be read while `fn` runs); `touches(id)`; `reportFails(fn)`.
- `apply`: `apply({ id?, kind, subject, version, by })`, `undo(applyId, by)`, `stop(id, staff)`, `verdict(id, verdict)` (what the server's own figures say now; no call takes a verdict), `decide(id, use | 'keep', staff)`, `calls(kind)` (what the kind's `apply`, `undo`, `finish` were asked), `killedAfterFirstWrite(fn)`, `told()` (what staff are warned about, read from the rows: an undo that was refused, a winner that turned worse).
- `watch`: `tick()`, `figuresFail(fn)`, `loseFeature()`.

A refusal is an error with a `code`: `invalid`, `no_guard`, `changed_since`, `wrong_state`, `in_use_breaks`, `in_test`, `limits_missing`, `test_share_most`, `tests_at_once_most`, `staff_first`, `staff_only`, `no_winner`, `leads_differ`, `version_dropped`, or the code of the limit. Every story makes a kind and subjects of its own, so files run beside each other.

**list** (platform): **GS01** without a stored mode a complete kind of the family `automation` is applied by the AI, one of any other family is shown to staff first. **GS02** *the AI applies* is stored and the list is incomplete: staff first; complete: the AI applies; a currency comes into use without a value: staff first again. **GS03** the mode of a family removes the stored modes of its single kinds; a kind that `follows` another uses that one's mode, also when it is not registered. **GS04** an unknown code, a wrong type, a value outside its bounds and a reason of 2 characters each refuse; list, revision and history stay. **GS05** two staff save the same revision at once: one row more in the history, the other hears `changed_since`. **GS06** a value that a version in use breaks, a winner being watched, **or the old version `a` of a watched test** breaks, refuses with `in_use_breaks` and names it (else a return would put something into use that nobody may give out); after the version was changed the same save works. **GS07** while a test of the kind is open a value can be changed and added, not removed (`in_test`); after it ended it can. **GS08** a kind that watches itself and has no staff codes is complete only after one confirmation.

**start**: **GS09** a version, `a` included, that breaks a limit refuses the start with that code; still a draft. **GS10** a test of the AI with challengers at 2,001 of 10,000 is refused, at 2,000 not; one of staff may have more; a kind that watches itself has no such limit. **GS11** a fourth open AI test of a kind is refused, one of staff not. **GS12** an incomplete list does not stop a start; the codes without a value stand on the test as waived. **GS13** (not tenant) a kind that confirms amounts answers `limits_missing` with codes, rev and the amounts of every version; staff who send exactly these start it; other codes, no codes, and the AI do not. **GS14** (not tenant) the draft was replaced after the amounts were shown: `changed_since` with the new amounts, still a draft. **GS15** a new stage of an AI test past the share limit is refused, whoever asks; so nobody gets round GS10 after the start. **GS44** staff changed what is in use after the draft was written: the start refuses `changed_since`, because `a` would no longer be the version in use.

**arm**: **GS16** a unit asked 20 times gets one version and is noted once. **GS17** a refused act gives `a`; the touch is counted for the drawn version and the unit stays counted there. **GS18** a limit without a value refuses the challenger unless it is waived, and never the version in use. **GS19** `a` breaks a limit too: nothing is given, and a touch of `a` is there for staff. **GS20** facts that throw refuse like a missing fact. **GS21** switched off (all, kind; the tenant for a tenant's test): `a` within 10 seconds, at once with `fresh`; nobody is drawn or noted; switched on again each unit has its version. **GS22** the watcher is silent: `a` for all, no new unit is noted; after the next confirmation the units have their versions again. **GS23** nothing can be read: the old answer for at most 10 seconds, then `a`; with `fresh` nothing is given and no touch is counted. **GS24** a new revision of the list gives `a` until the test was checked against it. **GS25** without a unit, and for a company without the feature: the version in use, not counted; while `watching` that is the winner. **GS26** after the last day of intake a new unit gets the version in use and no row, a known unit keeps its version.

**touch**: **GS27** a `never` limit is touched while `running`: the version is dropped, its share goes to `a` in a new stage, its units get `a`, the other challenger goes on. **GS28** while `watching`: a return is wanted, and `a` is given from then on. **GS29** two processes report the same touch at once: one drop, one new stage, two counts. **GS30** reporting fails: the act is refused all the same. **GS31** a new list that `b` breaks: `b` is dropped, then the revision is written, `c` goes on. **GS32** a touch while the winner `waits` for staff drops it, and the test goes on waiting.

**apply**: **GS33** AI, kind and watch put a winner into use only in the mode *the AI applies* with a complete list; staff always. **GS34** using a version calls the kind, writes the record, sets `watching`, winner and a stage of 9,000 to 1,000 in one transaction; killed after the first write nothing of it is there, and the same call then works. **GS35** two staff decide at once: one apply, the other hears `changed_since` or `wrong_state`; the first call repeated changes nothing. **GS36** an undo puts back what was in use and ends the test as `returned`; when something else is in use by now it refuses, changes nothing and staff are told. **GS37** leads that differ: only staff apply. **GS38** the mode changes while a winner waits: it goes on waiting, and `decide` applies it. **GS45** staff stop a test whose winner is watched: what was in use before is in use again, and the test ends as `stopped`; when something else is in use by now that stays and the test ends as `stopped` too. **GS46** while a test of a subject is open, an apply without a test and the undo of an older apply of that subject refuse with `in_test`; after the test ended both work. **GS47** a winner that was dropped while it waited cannot be used by staff (`version_dropped`), and *keep* ends the test as `declined`.

**watch**: **GS39** a wanted return is done in the next tick also when the figures of the tick fail. **GS40** a winner that turns worse is returned when the AI applied it, and only warned about when staff did. **GS41** after 14 days the test ends as `applied` and `finish` ran once; time that testing was switched off does not count. **GS42** killed between two moves of a return: the next tick completes it, once. **GS43** (not platform) the tenant loses the feature while a winner is watched: the apply is undone and the test ends as `stopped`, code `feature_off`.

`memory-guard-home.ts` is a reference for the stories only: plain maps, a promise queue as transaction, every rule asked of `@erp/experiment-rules`. Keep it under about 450 lines.

## Done when

- `node autobuild/steps/tab3-checks.mjs told memory list,start,arm,touch,apply,watch packages/server-admin/test/experiments/guard/guard-stories.test.ts` passes: 47 stories, each registered as `<home> GS<nn>: <title>` by `tellGuardStories(home, name, groups)` of `tell.ts`
- `guard-stories.test.ts` also proves that the stories bite: ten faulty copies of the memory home (among them: a refused unit counted in `a`; a paused test that draws; a drop without a new stage; an undo that overwrites a later change; an apply by a kind in *staff first*; a confirmation with an old rev; a record written outside the transaction; a watched winner that a silent watcher leaves in use) each fail at least one story named in the test
- the same file tells each group to a memory home whose later groups are missing: a story that needs one fails there, not two months later
- no story reaches past `GuardHome`, none waits in real time; no `skip`, `todo` or `only`
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (what a home must do for each member)

## For the reviewer

Read each story as the specification it becomes: would a correct home fail it (too strict, dependent on time, order or on how the memory home does it), would a wrong home pass it? Repair the story, not the memory home alone. After this step the files are frozen, and an error here blocks nine steps.

## Out of scope

- Any SQL, table, server code or adapter of a real home; the arithmetic of a verdict (a story hands over a finished one).
