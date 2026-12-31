# Review of TPO9S05 "Kinds"

One fault found in the code and fixed, with a test. One test made sharper. No frozen contract file changed.

## Found

1. Medium, fixed (`packages/posts/src/kinds.ts`). A small hostile input held `checkPostKind` for over a minute: the path of each fault repeated the whole name of every member above it, so one member name of 50,000 characters over 5,000 wrong values (about 65 KB of JSON) took 72 s and 634 MB, and returned 250 million characters of paths. A path now repeats at most 80 characters of a name; the same input takes 11 ms. Test: "repeats only the first 80 characters of a member name in its paths". A line was added to `docs/DECISIONS.md`.
2. Low, changed (`packages/posts/test/kinds.test.ts`). The limit of 32,768 bytes was tested only with about 31,500 and 33,000 bytes, so a slightly wrong limit would have passed. The test now takes exactly 32,768 and refuses 32,769.
3. Note, not changed. The language check asks for a well-formed tag: the old irregular tags (`i-klingon`) are refused, and repeated variants (`de-1901-1901`), which the standard calls well-formed but not valid, pass.
4. Note, not changed. A text of only invisible signs (U+200B) does not count as empty, as `trim()` leaves it.

## Checked

- The eight kinds against the table of the brief, the type `PostKind` and part 58; their guides (294 to 429 characters) order nothing about checks, marks or links.
- Every row of the codes against the code and its test case; the list of facts against `packages/knowledge`.
- By a scratch script: the language expression with tags up to 990,000 characters (at most 23 ms, no exception); 39,000 members, facts or names, 9,000 asks and 800,000 characters of text (at most 168 ms); lists behind a proxy with a false `length` (no exception).
- Exports, the list of `test/pure.test.ts`, `docs/DECISIONS.md`, and that nothing outside the step's paths changed. No copied file, so no row in `THIRD_PARTY.md`.

## Commands, after the changes

- `pnpm exec vitest run packages/posts`: 11 files, 736 tests passed, 2.5 s.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S05`: `tpo9 step TPO9S05: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: the brief leaves it to TPO9S02 and TPO9S10.
