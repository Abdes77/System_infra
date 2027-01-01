# TIMPCS07b · A name that is only an id is no name, and no name twice

## Outcome

A person who brings pipelines or stages from a connected platform is never offered "4471209" as the name of a new option: where the platform's list of names is missing, the set-up says that the name is open. And a record type or field that somebody else published meanwhile is not made a second time.

## Read

- docs/design/part-40-settings.md P2, P3, P9, 5.1; autobuild/steps/DIFFERENCES.md; autobuild/handoff/TIMPC/s08-notes.md (the ruling of 30 December 2026)
- packages/server/src/intake/{setup,setup-wishes,setup-settle}.ts; packages/server/src/intake-setup/**; packages/api-contract/src/contract/intake/setup.ts; how source info names options (`addSourceInfo`)
- packages/server/test/intake/{setup-client.ts,setup-wishes.test.ts,setup-propose.test.ts,setup-ops.test.ts}
- For reading only: `git show origin/claude/final-build-timpvw:autobuild/handoff/TIMPVW/HANDOVER.md` if it exists, and how that branch writes options (`<stage> (<pipeline>)` for double names)

## Owns

- packages/server/src/intake/{setup,setup-wishes,setup-settle}.ts, packages/server/src/intake-setup/**, packages/server/src/procedures/intake/setup.ts, packages/api-contract/src/contract/intake/setup.ts
- packages/server/test/intake/setup-ids.test.ts (new); packages/server/test/intake/setup-client.ts (what a client does with the note); one paragraph of docs/ARCHITECTURE.md only where it describes the set-up

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/**; every other file of `procedures/` and of `packages/api-contract`

## Interfaces

- **The rule.** A new option (stage, pipeline) whose label is nothing but an id of the source is not suggested as a name: the item is shown as open, with a note of its own in the view.
- **The boundary.** Only for a connected platform's column that is known to hold ids, where the plan's text is still the cell and no name came from the source's list. Never for digits as such: "2024" or "1" in an uploaded file's choice column is a real name.
  Look first how the source info of today tells such a column. If nothing of today's data can tell it, do not guess from digits: say so in the report and build the smallest mark that the source info can carry.
- **`ops` and `settle`.** Such an item, chosen to be created and not named by the person, is `not_ready` for `ops`; it is ready once the person gives a name, uses an existing option or leaves it out. If the code speaks for something smaller, take it and give the reason. `settle` follows with no rule of its own.
- It also covers projects planned before TIMPVW's step.
- `ids:` tests, each through the procedures: the list is there, the name is suggested; the list is missing, the option is open and `ops` refuses; the person names it, `ops` goes; an uploaded file with digits is as before; the list comes later, the name is there at the next `propose` and a name the person gave stays.
- **Two of one name** (found by TIMPCS07's review). When a colleague publishes a record type "Product" between the proposal and `draftApply`, the set-up still makes its own, and there are two of that name; an option in the same case is `stale`. See it fail in a test first, then make a new record type behave as an option does
  (and a new field, which nobody tried), in `ops`, with the person proposing again. A name is compared as the proposal compares it. Of a type the person cannot see nothing is told: what `propose` does for a hidden one of the same name holds here too. Tests: `same name: a record type`, `same name: a field`.
- **The client** lets a person name an open item: `Choice` in `setup-client.ts` has no `label` yet, and `asks.choices` is asked only when `may` forbids something; both are widened here (said by TIMPCS07a's builder).
- What the note tells follows the visibility rules of the item: nothing hidden is named by it.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- Lines for `docs/DECISIONS.md` go to the end of the section "## Final build, track TIMPC", which stands before "## Final build, track T15D"; never to the end of the file: every merge of main conflicts there.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` is GitHub's run** (board order 1031 of 29 December 2026): you start none. When everything of "Done when" holds, write the
  report with, alone on a line, `Verify: github`, and end. The build gate commits and pushes; GitHub runs static, all tests in 8 shards and the browser suite on that commit; the gate of the review passes only when every job is green.
- **After a red run** the failing part comes to a fresh agent. A failure this step caused is repaired by its cause, never by a loosened test.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-ids.test.ts 7 'ids:>=5' 'same name:>=2'` exits 0; each of the tests that refuse fails once the guard is taken out
- `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup.test.ts 13 'KIMP44:>=3' 'cut:>=7' 'colleague:>=2'` and `pnpm test packages/server/test/intake packages/server/test/intake-setup` pass
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` exits 0
- the report has a section `Plan changes needed:` ("none" is an answer)
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, last; the report says `Verify: github`

## Out of scope

- Reading lists from a platform (TIMPVW and the connectors); any live call.

## Note for the reviewer

Can a real name be held back, or an id pass? Try a choice column of an uploaded file with digits only.
