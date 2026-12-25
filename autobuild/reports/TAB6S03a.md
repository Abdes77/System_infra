STATUS: DONE

TAB6S03a: groups, the check of a text, facts and limits. The new pure file is `packages/server/src/experiments/kinds/text-rules.ts`; its names are exported by `experiments/index.ts`; its test is `packages/server/test/experiments/text-rules.test.ts`.

Done when:

- `pnpm test packages/server/test/experiments/text-rules.test.ts packages/server/test/experiments/text-cases`: `Test Files 3 passed (3)`, `Tests 320 passed (320)`. The test runs all 72 cases against `faultsOfTexts`, unchanged.
- The 14 lists of `WORD_CASES` run against `forbiddenIn`, unchanged; each entry found is refused with `text_words_never` by `checkFacts` with the words of `textFacts` (same run, "the staff's forbidden words").
- The further cases are in the same file: good version, each fault with its limit, wrong `ref`, `proposal:` for both acts, no and other `builtIn`, foreign group, built-in version, `builtInSum` after one changed word, `speaks`, hostile contents under 200 ms (same run).
- The built-in words of both groups have no fault (test "the built-in words have no fault themselves").
- `node autobuild/steps/tab6-checks.mjs phases`: `lint: exit 0`, `typecheck: exit 0`, `check: exit 0`.
- `pnpm check:licences`: `licences ok: 902 packages`.
- Full verify: see the line below. A first full run ended with exit 1 (2744 s) on one test, the pinned export list in `kinds.test.ts`; after adding the new names the second run passed.

Verify: exit 0 in 2519 s

Rule 14: installed packages first. Taken: `linkifyjs` 4.4.0 (MIT, already in the lock file, now in the catalog and `@erp/server`) for links and addresses, `libphonenumber-js` (already a dependency) for numbers with a country code, `Intl` for currency codes, tags and word segments, `URL.canParse` for IPv6. Not taken: `tldts` (linkify has its own list of endings; punycode and `www.` are two short expressions here); `@microsoft/recognizers-text-number-with-unit` (not installed, a large language-model set that also reads words the rule leaves out and would not answer "this mark, this code, in capitals" as the cases ask); `node:net` (the `egress-only` check forbids it outside `@erp/egress`).

Settled details:

- The content is read once into a copy. A getter, a symbol or hidden property, a property beside `group`, `texts`, `builtIn`, or a `builtIn` that is no string is `text_shape`. A `builtIn` string that is no check sum is `text_ref` (from `textFacts`).
- `textFacts` gives `words: []` when the content is refused as a whole (shape, group, size).
- Stricter than the rule: any `name://`, `www.` and punycode names are links; `_`, middle dots and bullets join the digits of a number; private-use and noncharacter code points are invisible characters.
- A time beside at least two further digits stays part of the number (telephone numbers written in pairs), except after a year, so that `{{date}} 10.30` passes. By the rule of 7 digits some contrived sentences are refused, for example `10.30 - 16.45 (12 places)`.
- The two lines are in `docs/DECISIONS.md` under the track's section at the end.

Deviations:

- `tools/checks/pins.mjs` (not under "Owns"): one entry `linkifyjs: '4'`. Without it the `pins` check refuses any new catalog package. No check does less.
- `packages/server/test/experiments/kinds.test.ts`: it pins the exact export list of `@erp/server/experiments`; the 13 names the brief says `index.ts` exports were added to it. Nothing was removed.

Skipped: none.
