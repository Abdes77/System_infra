# TIP1S12 · The check neutral-words

## Outcome

`pnpm check` fails when an industry's word stands in the platform's code, catalogs, templates or tables, and the places where such a word is right today are listed one by one with a reason.
(Q48.110)

## Read

- tools/checks/no-crm-code.mjs (the model), tools/checks/lib.mjs (`rootFromArgs, sourceFiles, tokens, read, lineOf, finish, isTestPath`), tools/checks/design-colors.mjs with
  design-colors-allow.json and its fixture `unused-exception` (the allow file and its stale entry)
- tools/checks/index.json; docs/HOWTO.md: "Add a check"; tools/checks/test/log-tables.test.ts (the form of a test of a check)
- autobuild/SPEC.md: Q48.110 and the last two paragraphs of the appendix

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

- tools/checks/neutral-words.mjs, neutral-words.json, neutral-words-allow.json, fixtures/neutral-words/**, test/neutral-words.test.ts; the entry `"neutral-words"` before `"selftest"` in
  tools/checks/index.json; DECISIONS lines

## Do not change

- Any product file: the words that stand there today go into the allow file. tools/checks/lib.mjs, other checks, time limits. **One exception**: when a file or a name in
  packages/industry-packs/src holds an industry's word, rename it there, with its test, and name it in the report; the lists of the package stay as they are.

## Interfaces

**The list** `neutral-words.json` (`{ "words": [...], "phrases": [...] }`): car, cars, vehicle, vehicles, automobile, boat, boats, vessel, yacht, motorcycle, moped, bike, truck, lorry,
caravan, camper, trailer, tractor, excavator, tyre, tire, wheelset, chassis, vin, hull, keel, mast, sail, outboard, marina, berth, fuel, gearbox, towbar, plate, odometer, mileage, garage,
workshop, dealership, dealer; showroom floor, number plate, license plate, licence plate, registration plate, test drive, trade-in car, fleet car, engine hours; Swedish bil, bilar, fordon,
båt, båtar, däck, verkstad, bilhandlare, registreringsnummer, provkörning. **Whole words, each also with `s` and `es`**, in any case: `tyres` is found; `carrier`, `card`, `scar`, `template`,
`boilerplate`, `bilägare` and `småbil` pass: the edge of a word is anything but `\p{L}` and `\p{N}` (flag `u`), never `\b`. An escape in a string or a JSON text (`\n`, `\t`) counts as a
space and `\uXXXX` as the character it stands for, so `"\nbil"` and `"b\u00e5t"` are found. A phrase is found over neighbouring words, in a text and in an identifier (`numberPlate`, `test_drive`). Two entries that hit the same place are said once: the
longest that fits (`number plate`, not also `plate`), and an entry that is another one with `s` or `es` is said and counted as the shorter (`cars` as `car`), here and in the allow file.

**What is cut before the search**: identifiers, strings, JSON keys and texts, SQL names and the file's own path, all in the same way: between a small and a capital letter, before the last
capital of a run (`VINNumber`), at underscores; identifiers also at digits. So `'carPicker'` in a string and the key `"numberPlate"` in a catalog are found. **`tokens` knows only ASCII
identifiers**: the check joins an identifier with the letters and digits (`\p{L}\p{N}_$`) that touch it in the source before it looks it up, so `båt` and `däck` as an identifier or in
JSX text are found and `bilägare` and `småbil` pass there too. A run of capitals followed by one small `s` at the end of a word (`VINs`, `CARs`) is one word and not cut. SQL names and paths
are cut at digits like identifiers (`car2`, `0300car.sql`), strings and JSON are not. Between the words of a phrase stand white space, hyphens or a cut, nothing else. Each text (after its
escapes) and each path is brought to NFC before the search, so `båt` written with a combining ring is found; the line is that of the source.

**Known limits, named in the header comment and in docs/DECISIONS.md**, because lib.mjs stays: `/\bcar\b/` is read as `bcar`; what follows `/[/*]/` or `//` inside a pattern or a JSX text is
taken for a comment; a phrase in JSX text is not found, its single words are; `\x62` and `\u{62}` are not read; folders that `sourceFiles` skips (`build`, `dist`, `coverage` …) and files that
are not UTF-8 are not read; `es` on every word also hits `cares` and `vines`, neither of which stands in the areas today.

**Where it looks**, seven areas in one constant: `packages/*/src/**`, `apps/*/src/**`, `packages/*/locales/**` (the app's catalog is `packages/i18n/locales/en.json`, not under `src`),
`packages/*/dictionaries/**`, `templates/**`, `packages/db/migrations/**`, `packages/db/online/**`. In them files `.ts .tsx .js .jsx .mjs .cjs .mts .cts` (through `tokens`: identifiers
and strings, no comments), `.json` (keys and texts), `.sql` (names and texts without comments; `online` holds `.ts` files), and the path of each of these files (a file of another kind is not read, its name neither). So
feature keys, block types, tables, columns and constraints are covered without rules of their own. **Not read**: tests (`isTestPath`), `*.md`, `*.csv`, `docs/`, `autobuild/`;
`packages/industry-packs/packs/` and `fixtures/`; `packages/industry-packs/src/icons.ts`; `packages/site/src/examples/` (invented companies); `packages/country-packs/packs/`; and, **a
deviation from the spec with its reason in docs/DECISIONS.md**, `templates/crm/intake/fixtures/` (invented files of customers, the import's test data). Every exemption is one line in one
constant with its reason; `industry-packs/packs/`, its `fixtures/` and `country-packs/packs/` lie outside the seven areas and need no line, the test only holds that they are not read. `@erp/ui` has no file of icon names yet: exempt nothing for it, TIP12 adds the line with the file. **An area that gives no file fails the check** (`no files in
<area>`), for the repository and for any root that has a `pnpm-workspace.yaml`, and an exempt file does not fill its area; a fixture has none and carries only what it needs. With `main` merged about 2,660 files are read.

**The allow file**: a list of `{ "file", "words": { "<word of the list>": <number of places> }, "reason" }`. A word covers its `s` and `es` forms; a place is one word on one line. **The
number must be exact**: another number fails with `exception for <file>: <word>: <n> places, <m> found`, none found with `unused exception: <file>: <word>`; so an excuse never covers a new
slip in the same file. A file twice, an entry without a reason, without words, with a word that is not in the list or with the longer form (`cars`, `vehicles`, `boats`) fails, and so does a number that is no
whole number of at least 1; a file that is no JSON or no list fails with a message of the check, not with an error of node. The planner's search of 25 December 2026 over `main` 0f415bde3 with this branch
(search again on your tree: counts move) found these 15 files, a number behind each word (the four files the spec names are in the rows `ai-evals`, `knowledge` and `pdf.ts`):

| File | Words | Why it stays |
| --- | --- | --- |
| packages/ads-text/src/rules/words.en.json | dealer 6, car 1 | the forbidden phrases of advertising platforms: a phrase is the content of the list (new with track TADW) |
| packages/ai-evals/src/calibration/probes.ts; src/testing/demo.ts | tyre 2, bike 1; tyre 2 | invented examples of an evaluation |
| packages/knowledge/src/rank.ts | dealer 1 | a word list for ranking |
| packages/server/src/adapters/pdf.ts | trailer 1 | the trailer of a PDF file |
| packages/intake/src/shapes.ts; packages/server/src/intake/ai-map-request.ts | bil 5, car 1; the same and boat 2, vessel 2 | "bil" is short for billion; `car` stands in a comment that `tokens` reads as text after a regular expression with a quote; an invented example in an instruction to a model |
| packages/server/src/finder/catalogue/categories.json | 20 words, 67 places (vehicle 10, dealer 11, car 9, truck 5, automobile 4, motorcycle 4, boat 3, fuel 3, workshop 3, båt 2, garage 2, marina 2, tyre 2, and bike, bilar, bilhandlare, fordon, trailer, verkstad, vin 1 each) | the catalogue of kinds of businesses: a name of a trade is its content |
| packages/site/src/parts/{area,contact,hero,legal}/sample.ts | workshop 1 each | sample texts of a website |
| packages/intake/dictionaries/sv.json (line 347) | registreringsnummer 1 | "Registreringsnummer företag" is a header for a company's number |
| templates/crm/intake/profiles/google-contacts.json, outlook-contacts.json | mileage 4; car 4, mileage 4 | column names of another system's export |

**A new part that needs a word for its own use adds it to the list, not to the exceptions**: the header comment says so. No product text is changed in this step. A hit that is a real slip
(an industry's word in a key, a type or a text people see) is not excused: report it under `Slips:` and, since you may not touch the file, `STATUS: BLOCKED` with the place. **The reviewer
judges `ai-map-request.ts` itself**: whether its invented example may stay in an instruction every company's import uses, and writes the answer down.

**Speed.** There are about 1,200,000 tokens but only 66,000 different ones: look up each different token text once (a `Map` from text to found words) and the line number only for a hit. The
planner's trial over the merged tree took 1.3 s this way; without it an earlier one took 10.8 s. Aim at under 3 s for the repository; write it as `Check time:`. One message per word and
line: `<file>:<line>: "<word>" (<identifier|text|name>)`; `name` is a hit in the file's own path and has line 0. When an exception's number is lower than what is found, all places of that
word in that file are printed in this form too, beside the line `exception for …`. Then `finish('neutral-words', errors, '<n> files, <m> exceptions')` (`m`: the entries, one for each file); TIP1S13 reads both forms. The words
become one regular expression of our own list only; they are escaped.

**Fixtures** (each a small tree with `expect.txt`): `identifier` (packages/records/src), `string`, `catalog` (packages/i18n/locales/en.json), `template` (templates/crm/objects), `table` (a
migration), `file-name`, `phrase` (`numberPlate`), `swedish`, `plural` (`tyres`), `unused-exception` (its own allow file at tools/checks/ in the case folder), `exception-other-file` (an
entry excuses one file, the word stands in another), `exception-count` (two places, the entry says one). **The list** always comes from beside the check itself; **the allow file** comes from
the root it is given, and a root without one has no exceptions: so a fixture carries only what it needs. **`neutral-words.test.ts`** builds small trees in a temporary folder and runs the
check on them: carrier, card, scar, template, boilerplate, bilägare, småbil, a comment, a test file, each exempt place, a word in an allowed file pass; the `es` forms and `"\nbil"` (in a
string of code and in a JSON text), `'carPicker'` in a string, the key `"numberPlate"` in a catalog, `"b\u00e5t"`, `const båt = { däck: 1 }` and `båt` in JSX text are found, while
`const bilägare = 1` and `const småbil = 1` pass; a hit in a path has line 0; an exception with a number too low prints every place; a root with a `pnpm-workspace.yaml` and one area without
files fails; every word and phrase of the list is found alone.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S12').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s12-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S12 verify exit $?"' > .tmp/tip1s12-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s12-verify.log | grep -q "^TIP1S12 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S12 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F12-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S12.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S12:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `node tools/checks/neutral-words.mjs` exits 0 on the repository in a few seconds (`Check time:` in the report)
- tools/checks/index.json holds `"neutral-words"` before `"selftest"`; without the entry the selftest does not run the fixtures and says nothing
- the 12 fixtures stand; `node tools/checks/selftest.mjs`, which runs each and compares its text, passes inside its 60 s (219 fixtures took about 21 s before this step) and its time is in
  the report (`Selftest time:`, before and after)
- `neutral-words.test.ts` passes with titles starting `passes:` (14) and `found:` (12), nothing skipped
- the report has `Exceptions:` (each file with its words and the reason) and `Slips:` (none, or the places)
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- Rewording any product text; words of parts that are not built; the documents (TIP1S14 describes the check in HOWTO).
