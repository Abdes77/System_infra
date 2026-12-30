# TIP1S13 · Measuring

## Outcome

Two figures say whether the track keeps its promise, and each run writes them down: broken packs accepted and good ones refused (KIP1), industry words outside packs (KIP2). (Q48.104,
Q48.110)

## Read

- tools/kpi/industry.mjs: its header comment holds the contract of a KPI file (TIP1S15); tools/kpi/test/industry-files.test.ts
- packages/industry-packs/src/testing.ts (`samplePack`, `attempts`, `checkPackWith`), src/packs.ts, src/lists.ts (`PACK_ISSUE_CODES`), src/path.ts, test/check.test.ts;
  tools/checks/neutral-words.mjs (its output)

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `RegExp(`, `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from
'@erp/` may stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`:
`constructor`, `toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide
margin. No text, name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- tools/kpi/industry/KIP1.mjs, tools/kpi/industry/KIP2.mjs, tools/kpi/industry/packs/broken.mjs (and other helpers in that folder), tools/kpi/test/industry-packs.test.ts; autobuild/kpi.json
  and docs/KPI_LOG.md through the command; DECISIONS lines

## Do not change

- The runner tools/kpi/industry.mjs and its tests: a fault in it is `STATUS: BLOCKED` unless it is a few lines with a case in `industry.test.ts`.
- packages/industry-packs and the check: a broken pack that is accepted, or a good one that is refused, is a finding. Repair it only when it is a few lines in `src/check/` with a case in
  `test/check.test.ts`, and name it under `Found:` in the report; else `STATUS: BLOCKED`. Never take a broken pack out of the set because it is accepted.

## Interfaces

`tools/kpi/industry/packs/` may name keys of the packs (`veh_…`, `bt_…`): it is no neutral code, and `neutral-words` does not read `tools/`.

The runner finds a file by its name, reads `id`, `track`, `title`, `figures` and `measure({ root, quick, log })`, judges and writes. Both files have `track = 'TIP1'`, so the readings are
**`TIP1-KIP1`** and **`TIP1-KIP2`**. Plain Node: `packages/industry-packs/src/index.ts` and `src/testing.ts` load without a build.

- **KIP1**, figures `accepted` (broken packs accepted of 200, `atMost: 0`), `refused` (good packs refused, `atMost: 0`), `wrongReason` (refused, but not with the expected answer,
  `atMost: 0`). `broken.mjs` exports `brokenPacks()`: exactly 200 entries `{ name, from, pack, before?, refs?, issues }`, `from` being `attempts`, `vehicles`, `boats` or `services`. `KIP1.mjs` exports
  `checks = { checkPack, checkPackWith }` (the second with `{ words: WORDS, sections: { ...SECTIONS, demo } }` filled in) and `judgePacks(checks, entries, packs)`, which answers
  `{ values, misses }`. The 40 of `attempts()` go through `checkPackWith`; **all others and the good packs go through the public `checkPack`**. The other 160 are made from the three real packs,
  each by **one change** of a good pack. **`issues` is the whole expected answer, `[{ path, code }]`, the same shape as in TIP1S11: any difference counts as a wrong reason**, a right code at
  a wrong path and one issue too many included (compared are the pairs of path and code in their order; an optional detail is not). **The answers are written from the rules of TIP1S05**
  ("Where an issue stands", "One value, one judgement" and its table, in autobuild/steps/TIP1S05.md) **and of TIP1S06, never copied from what the check printed**; what reads as an address is
  asked of `looksLikeAddress`, which is the rule (docs/DECISIONS.md, TIP1S03); paths as `src/path.ts` writes them (`fields.veh_fuel` for a field that is gone, `name["sv-FI"]`). A field taken
  out is `not_defined` at each place in the `fields` of a class and nowhere else (not in `required` or `publicFields`), and with `before` also `removed_field`; a throwing proxy inside the
  pack stands at its own path. The changes are a table in code, `code → base pack, place, value (or the sign for "taken out")`, with fixed places, so the set is the same at every run and everybody sees which pack is used
  for what: at least 60 from `vehicles`, 50 from `boats`, 20 from `services`; no two entries are alike: the name is made of `from`, the place and the kind of change, and all
  names are different. **Every code of `PACK_ISSUE_CODES` stands in at least three of all 200**
  (`address_not_allowed` from the attempts too): those of versions with the good pack as `before`, the three of `refs` with invented `ModuleRef`s, `not_plain_data` with a cycle, an accessor
  and a throwing proxy. A **broken** pack counts as accepted when the check gives `[]` **or throws**; a **good** one counts as refused when any of its three ways gives an issue **or throws**
  (`createPackRegistry` included; one pack counts once). The registry judges all in one call: a `PackRegistryError` counts for each pack its `issues` name in `pack`, any other error for all; it is
  always the real one, the false checks of the test concern the first two ways only. The good ones: the packs of `PACKS`, each alone, against itself as `before`, and all through `createPackRegistry`. When there are not
  exactly 200, or `PACKS` lacks `vehicles`, `boats` or `services`, `measure` throws; a further pack in `PACKS` counts as a good one, and the detail names their number. **`--quick` uses all 200 too**; it takes no time. The detail names the count of entries for each `from` and the first five misses.
- **KIP2**, figure `words` (`atMost: 0`): runs `node tools/checks/neutral-words.mjs` as a child process and counts the places it prints, on stdout and stderr
  together (`finish` of tools/checks/lib.mjs writes them to stderr, each indented by two spaces, under a heading): the lines of the form `<file>:<line>: "<word>" (…)`,
  line 0 included (a hit in a path); a line `exception for …` is no place. Exit 0 with its line of success is 0; exit 1 with at least one place is their number; anything else (a crash, a
  signal, output that cannot be read, exit 1 without a place) throws. So does a success over **fewer than 2,000 files** (about 2,660 with `main` merged), and so does a check that no longer
  bites: `measure` first runs it on `tools/checks/fixtures/neutral-words/identifier` and throws unless that exits 1 with at least one place. On success the detail has the numbers of files and
  exceptions (printed only then), on a miss the first five places. `says`: places with an industry word that no exception names.
- `judgePacks` takes the checks as an argument, so that the test proves that it can miss (the false ones replace both, and the gate tries two of them itself): with a check that accepts everything (200), one that refuses everything
  with `format` (3 good ones refused, and wrong reasons), one that throws (200 accepted, 3 refused), one that gives **the right code at a wrong path**, one that adds **one issue** to each
  right answer (200 wrong reasons each), one that adds only a `detail` (none). The reading of KIP2's output is a function of text and exit code.

Then measure and write: `INDUSTRY_STEP=TIP1S13 node tools/kpi/industry.mjs --only KIP1 --gate`, and the same with `KIP2`. The gate runs both once more with `--gate --no-write`. Nothing
generic is built; no search.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S13').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s13-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S13 verify exit $?"' > .tmp/tip1s13-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s13-verify.log | grep -q "^TIP1S13 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S13 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F13-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S13.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S13:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- both commands exit 0 and have written `TIP1-KIP1` and `TIP1-KIP2` with `pass: true` and value 0, and a row each in docs/KPI_LOG.md
- `industry-packs.test.ts` passes with titles starting `set:` (4: 200 entries, all different, every code three times, the least number of each real pack), `judge:` (7), `words:` (8), nothing
  skipped; `industry-files.test.ts` finds both files
- the report has the lines `KIP1:`, `KIP2:` and `Found:`
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- An acceptance suite in tools/accept/suites.json (pure packages have none; the KPI command and the package's tests are the proof); limits of time; the figures of other tracks.
