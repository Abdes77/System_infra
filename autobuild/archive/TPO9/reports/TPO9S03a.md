STATUS: DONE

TPO9S03a: counting and fitting a text (`src/finders.ts`, `src/text.ts`).

Done when:

- `test/text.test.ts` (all 112 texts of `x-weights.json`, the ways of counting, every network and form of `link` with and without the link, hashtags there / too many / doubled, the AI line due / not due / without words, fit twice is fit once by `fast-check` over the seven rules, linear time): `pnpm test packages/posts` -> `Test Files 7 passed (7)`, `Tests 451 passed (451)`.
- `test/finders.test.ts` (rules 1, 2, 4, 5, each clause with a text that fits and one that does not): same run.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S03a` -> `tpo9 step TPO9S03a: ok`.
- `pnpm install --frozen-lockfile` -> `Done in 1.6s`.
- `pnpm test tools/checks` -> `Tests 420 passed (420)`.
- `node tools/verify.mjs --only typecheck` -> `verify: ok in 1.4 s`; `--only lint` -> `verify: ok in 8.4 s`; `--only check` -> `verify: ok in 56.0 s` (licences among the checks).

Package tests: 2.2 s

No full `pnpm verify`, as the brief says.

Rule 14: emoji and top-level domains are the generic parts. Used the packages the plan tried, `emoji-regex` 11.0.0 and `tlds` 1.261.0 (licence MIT confirmed with `npm view`; no dependencies). `twitter-text` not taken (the measure only, by `x-weights.json`). No further search; no file copied.

Deviations:

- `test/surface.test.ts` expected `zod` as the only run-time dependency and `test/pure.test.ts` allowed only `zod`; both now name `emoji-regex` and `tlds` too, as the brief's two packages require.
- Choices where the brief says nothing (the first four are in `docs/DECISIONS.md` in part): a link that rule 1 does not read as one whole address is looked for as written, so that fitting twice does not add it twice; a wanted hashtag that is none by rule 4 goes into `leftOut` as `hashtag`; `leftOut` names each kind once; `length` and `over` use the rules' number (no account facts, the signature has none); a host is the longest run of labels, and its last label has to be in the list (no shortening from the right).

Skipped: none.
