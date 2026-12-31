# TIP1S14 · Integration, acceptance and documents

## Outcome

The track is measured once more as it stands, the documents say what is now built and how to add to it, and one full `pnpm verify` and one `pnpm test:e2e` have passed on the final tree. (all
requirements)

## Read

- packages/industry-packs/src: `index.ts` and the first comment of each other file; the first comments of tools/checks/neutral-words.mjs and tools/kpi/industry.mjs
- autobuild/reports: TIP1S01 to TIP1S13, TIP1S15 and TIP1S16 with their reviews, only the parts on deviations, findings, `For TIP8:`, `For TIP9:`, `For the other tracks:`, `For the chain
  session:`, `Format gaps:`, `Not confirmed:`
- docs/ARCHITECTURE.md: the table of section 1, the list of section 2, and the section "Tests of everything: the arithmetic (track TAB7)" (the form of a pure package's section), and section
  17 "KPI measurement" with its table; docs/HOWTO.md: "Add a country pack" and "Add a check"; docs/HUMAN_TODO.md: "Parts 48 to 57"; docs/BUILD_REPORT.md: its last section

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

- added lines in docs/ARCHITECTURE.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md; autobuild/kpi.json and docs/KPI_LOG.md through the KPI command

## Do not change

- Code, tests, tools, configuration, docs/design, docs/plan, docs/REQUIREMENTS.md, docs/contracts, autobuild/specs, anything another track wrote in a shared document. A command that fails is
  `STATUS: BLOCKED` with the command and the end of its output; repairs are a step of their own.

## Interfaces

In this order, so that the full verify sees the final tree:

1. **`main` is not merged for this step.** The coordinator merged it before TIP1S05 and again right before this step, and merges it once more at the closing of the track (autobuild/CHAIN.md, step 6 b). You never merge, fetch
   or switch a branch, and that `origin/main` has moved is no reason to stop. Write `Merge of main: <the 40 characters of git merge-base origin/main HEAD>` into the report: the last state of
   `main` this tree holds. Then look: `ls packages/posts` (track TPO9): when it exists, the section `post_kinds` (a key of a section has no capital; the design writes `postKinds`) is left
   to a step of its own. A pack writes the plain key of a kind and the section's file puts `pack.<pack>.` in front before `checkPostKind` is asked; for that the step first adds the pack's key
   to `PackRefs` (a section does not know it today) and allows the import of `@erp/posts` (`test/imports.test.ts`, `.dependency-cruiser.cjs`, the grep of the gates). Write it under `For the
   chain session:`, and a line `- TIP1S14:` in docs/DECISIONS.md that corrects the one of TIP1S03, which leaves this out. `node tools/checks/neutral-words.mjs` must pass on this tree; under `For the chain session:` write that **it runs again after the closing merge**, because `main` can
   bring a word or move a number of places in the allow file.
2. `INDUSTRY_STEP=TIP1S14 node tools/kpi/industry.mjs --only KIP1,KIP2 --gate`.
3. **docs/ARCHITECTURE.md**: a row for `packages/industry-packs` in the table of section 1; a line for it in the list of section 2 in the way the list writes a package without workspace
   imports, and one point: pure, imports only `zod`, `apps/client` and `apps/admin` may import it by the general rule for apps and none does yet, no package may, TIP8 and TIP11 add `config`
   and `server`; a section `## Industry packs: the format (track TIP1)` at the end of the file, 60 to 110 lines: what a pack is and what it can never be; the files of `src`; words and their
   order of fallback; sections, their helpers (`startingAmount`, `startingPercent`, `outsideLink`, `checkedBy`, the three references) and what `schemaRules` refuses; what reads as an
   address, with the known gaps (docs/DECISIONS.md, TIP1S03); the stages and codes of `checkPack`; what may change between versions; patterns and why there is no regular expression; objects
   of a pack and what is left out of them; the registry; the three packs; the check `neutral-words`; the runner of the figures; how each is proven. Present facts from the code, no plans.
   **And two rows at the end of the KPI table in section 17**, in the form of the row `KF3 (track T11E)`: `| KIP1 (track TIP1) | …` and `| KIP2 (track TIP1) | …`, each with its command
   (`node tools/kpi/industry.mjs --only KIP1`, `--gate` exits 1 on a miss), what it reads, its target, and the name `TIP1-KIP1` or `TIP1-KIP2` it has in autobuild/kpi.json.
4. **docs/HOWTO.md**, four sections at the end: `## Add a pack` (file, ids by `newId()`, prefix, facts with sources in docs/research/dealership/pack-facts.md, line in `packs/index.ts`, the
   tests that join by themselves, "retire, never remove", and a paragraph on `neutral-words`: a new industry word goes into the list, an exception needs file, words with their number of
   places, and reason; and: **after any change of a pack run `node tools/kpi/industry.mjs --only KIP1 --gate`**, because its 160 changes stand at fixed places of the three packs and `pnpm
   verify` does not run it), `## Add a word` (one file in `src/words/`, its import and entry in `src/words/index.ts`, a row in `TABLE` of `test/words.test.ts`; a pack that gives the word also changes its content test in
   `test/packs/`; never an adjective or pronoun beside a word because Swedish would need its gender, `$t(words:<word>.<form>)`),
   `## Add a section to the pack` (one file, one line, a key of small letters, digits and underscores, the helpers, what `schemaRules` refuses, the neutral value), `## Add a figure of the
   industry parts` (one file `tools/kpi/industry/KIP<n>.mjs`, its exports, how it is judged and stored).
5. **docs/HUMAN_TODO.md**, in the section "Parts 48 to 57", under a heading of its own, `### Part 48: the format of an industry pack`, before `### Part 50: …`, one item in the form of its
   neighbours there: `- **TIP1-1** (a Swedish speaker): read the Swedish words of the three packs and of the neutral list once` with the files; design 48 calls it 12.TIP-3; nothing waits for
   it. And always, because S09 and S10 name parts under `Not confirmed:`, one item `**TIP1-2**` (Claude, or
   a person who can open the source) that names **each unconfirmed fact by its id**, with what it says and where the pack uses it; a part without a row of its own is named with the id
   of the fact it was left out of (`VEH-1`, `VEH-2`, `VEH-3`, `VEH-5`, `BT-1`, `BT-2`); the gate compares the ids of the rows with `confirmed: false`. **docs/BUILD_REPORT.md**: `##
   Final build, track TIP1` at the end, 20 to 40 lines: what was built, the figures, what is not confirmed, what is left to other tracks. **docs/DECISIONS.md**: a line for every deviation
   the reports name that has none yet (`grep -n '^- TIP1S' docs/DECISIONS.md`).
6. Look at every statement of 3 and 4 once more against the code; run each command a HOWTO section names.
7. In the background, one after the other: `mkdir -p .tmp && rm -f .tmp/tip1s14-e2e.log && nohup sh -c 'pnpm test:e2e; echo "TIP1S14 e2e exit $?"' > .tmp/tip1s14-e2e.log 2>&1 &`, and when
   its last line is there `pnpm lint`, `pnpm check` and then the full `pnpm verify`, as written below. Before you start, make sure that no server of an earlier run of yours still stands. A
   browser test that fails: the rule of the full verify holds (its file alone once; if it passes, one second full run at most; a finding with an id in every case; else `STATUS: BLOCKED`).
   **The findings of all steps** (`TIP1-F…` under `For the chain session:` in every report) are collected in your report. **After the full verify run no `verify.mjs` of any kind** (each run
   empties `.tmp/verify`, which the gate reads) and change nothing but your report. **The reviewer runs none either**, repairs only the five documents and runs this step's checks.

Lines of the report: `Verify: exit 0 in <seconds> s, <n> tests passed, <n> failed`; `E2E: exit 0, <n> passed`; `KIP1:` and `KIP2:` with reading and target; `Merge of main:`; `Copied files:
none` (or their rows of THIRD_PARTY.md); `Deploy: nothing` (no variable, migration, job or start-up check; no app imports the package: show that `git grep -n '@erp/industry-packs' -- apps
packages ':!packages/industry-packs'` is empty, or name what it shows); `Frozen contracts: none changed`; `For the chain session:` with what TIP8, TIP9, TIP11, TIP12 and TIP13 must know (the
points of the earlier reports), the facts not confirmed, `post_kinds`, the findings `TIP1-F…` of all steps, that `neutral-words` runs again after the closing merge, and that
autobuild/specs/TIP1/ stays where it is until the track closes.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S14').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate reads its result file and the last line of this step's own log. In the background: `mkdir -p .tmp && rm -f
  .tmp/tip1s14-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S14 verify exit $?"' > .tmp/tip1s14-verify.log 2>&1 &`, then wait with calls under ten minutes, repeated until the last line
  is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s14-verify.log | grep -q "^TIP1S14 verify exit "; do sleep 10; done'`. Change nothing meanwhile. Only when it is `TIP1S14 verify exit
  0`, write the line `Verify: exit 0 in …` named above. Never write that log by hand.
- **When it fails.** A failing test, of this track too (you may change no code): run its file alone. If it passes alone, **one second full run at most, never until green**; if it fails
  alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of `packages/db/test/id/id.test.ts`,
  so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain session:` in the report as a finding
  with an id `TIP1-F14-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S14.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S14:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run no `verify.mjs` at all; after a change run this step's checks.

## Done when

- the readings of this step stand in autobuild/kpi.json (`TIP1-KIP1`, `TIP1-KIP2`, `pass: true`) and in docs/KPI_LOG.md
- the sections, rows and items above stand; `git diff --numstat` shows no removed line in the five documents
- `pnpm test:e2e` exits 0 and the report says so
- a full `pnpm verify` exits 0 on the final tree, `.tmp/verify/vitest.json` is its result, and the report has the lines above

## Out of scope

- Repairs, merging `main`, the pull request, closing the track.
