STATUS: DONE

# TIMPVWS03 · Reading a connected project

New in `packages/server/src/intake/connected/`: `collector.ts`, `guard.ts`, `claim.ts`, `object.ts`, `save.ts`, `index.ts`. Changed: `intake/collect.ts` (`owner`, `confirm`), `jobs/intake-collect.ts`. Tests: `test/intake/connected/kit.ts` and `read.test.ts` (44 tests) new; three `known gap` tests turned round; one test of `collect-job.test.ts` adapted.

## Done when

1. **The `tests` command of the plan** (seven files, at least 200 tests, every named text), on the final code: `386 tests passed`, `timpvw-gate tests ok`, exit 0.
   - CW1 to CW12, CW38 and CW39 each stand in a title of `read.test.ts`, on the sample source.
   - CW4: the losing job runs through a queue; its event is done and the run is still `running`. CW5: eight tests. CW12: nothing is read again. CW38: at a second page as large as the first, at the last page, and between the last page and the end. CW39: another account, the same account, no account id (twice).
   - CW11: also a property test over names and pages, `namedFields` against what `beginObject` stores.
2. **Three `known gap` tests turned round**: an offset that always dies ends in a pause, however often a person goes on; two objects of one connection, of one project or of two, are read one after the other; a second person signed in reads nothing (G6). Each expects `intake/connected/object.ts` as the only caller of `readSlice`.
3. **`confirm:`** two tests through the job with a made-up collector: false writes nothing, leaves the event open and is due at once, then true ends the run; it is asked with the project locked.
4. **`lines` and `paths`**: `collect.ts` within 8, both airtable files within 40, `collect-job.test.ts` within 15, no file outside the step's paths: each `ok`.
5. **static**: `node autobuild/steps/timpvw-gate.mjs static` → typecheck, lint and check each `exit 0`, `timpvw-gate static ok`.

Beyond the plan, by the gate: all of `intake/connected` with `isolation/intake.test.ts` → `219 tests passed`; `no-values`, `whole-path`, `propose-job` and `stage` → `73 tests passed`. No whole `pnpm verify`, as the brief asks.

I took eleven protections out one at a time, restored each, and looked whether a test fails. Ten were noticed: the question for `rev`, for the connection, for `connected_at`, for the state of the table (at a page and at the end), both rules for a claim that stood still, the person's right, both places that put tables out of date. The eleventh, a first form of the one for accounts without an id, changed nothing in effect, since the branch after it does the same; the form that does change something is among the ten.

Rule 14: nothing outside the repository was searched (platform-specific code), no package added, no file copied. Used from here: `readSlice`, `askPage`, `askAccount`, `joinFields`, `nextWait`, `openSource`, `readerOf`, `stateOf`, `noticed`, `commitInSlice`, `beginObject`, `stagePage`, `endObject`, `addSourceInfo`, `lockConnection`, `connectionPin`, `moving`.

Deviations:
- While writing the tests I ran single files and single titles with `gate.mjs locked pnpm exec vitest run …`, to see messages, which `tests` does not print. It is the gate's lock, but not its `tests` command. The results under 1 and "Beyond the plan" are all from `tests`.
- `CW5` asks for a wait of an hour with at most 16 commits; the test counts every audit entry of the waiting run but its start.
- The kit's collectors take the place of the built-in one while a slice of the kit runs (by project, each with its own clock), and it accepts less than a whole `StartedSource`, so that `airtable-signin-harden.test.ts` can use its own vendor.
- Choices the brief left open are in `docs/DECISIONS.md`, section of the track (eight lines).

Limits that stay:
- When the vendor refuses the question for the account (or a page of fields), its `Retry-After` is not known: `askSource` hands on only a code. The wait then follows our fixed steps, 30 s first, so the vendor may be asked again earlier than it said. Pages of rows do keep to it. To repair this, `sources/run.ts` has to hand the wait on; it is frozen for this step.
- An error of ours while a page is saved is a failed attempt of the job. Counting such failures (`failures` in the state) is left to S04.
- The pause for a page past the workspace's limits (`too_many_rows`, `too_many_bytes`) is built but has no test here; how a read stops is S04.

For the next steps:
- `kit.use(options | collector)` changes the collector of a project between slices; `standStill(runId, hours)` ages a run; `withCollectors(work)` lets a queue of the test run the kit's projects. Two projects that share a clock are driven slice by slice, not by two `run()` at once: the one that waits would move the time inside the other's slice.
- `near: true` of the source kit works only for a vendor whose requests have a text body; the sample's have none.
- `autobuild/state.json` was already changed when I began; I did not touch it.

Skipped: none. Only fakes were used; there was no live check to run.
