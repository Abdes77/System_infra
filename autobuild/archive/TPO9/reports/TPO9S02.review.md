# TPO9S02: review

Two small faults found and fixed, both in `packages/posts/src/rules/schema.ts`; no value was changed.

## Fixed

1. Low: `readRules` took a source for a path the file does not have, `text.refused.length` or `figures.length`: the length of a list counted as a member. It is refused now. Test: a new case in "refuses a source for %s".
2. Low: `readRules` took `https:docs.x.com` and an address with a space inside as a `page`. Only a full `https://` address passes now. Tests: two new cases in "refuses at %s the value %j".

## Seen, not changed

- `title.count` of YouTube is `confirmed: true`, while the note of `text.count`, from the same page Y1, says that the page names no way of counting. The brief's table asks for exactly this. The wire track of YouTube should settle both when it reads Y1.
- YouTube's 5,000 for the description: the reviewer remembers, without having read the page, that Google counts it in bytes. If so, UTF-16 counts too little for every text beyond ASCII, and the note of `text.count` is wrong. `text.count` is `confirmed: false`; read this first on Y1.
- The schema takes two sources for one path, and pairs the brief does not name in the wrong order (`parts.least` above `parts.most`, `minBytes` above `bytes`, `minWidth` above `maxWidth`). No file has either.

## Checked

- The seven files, value by value, against the brief's table: values, pages, days read, every (f), the notes. The golden objects and the lists of sources in the test agree with the table too.
- The schema's rules against the brief; unknown members, also `__proto__`; frozen answers; `rulesOf` for names that are none.
- `test/surface.test.ts` and `test/pure.test.ts`: `zod` is allowed to `src/rules/schema.ts` alone, the check for `@erp/` packages is unchanged; no test was weakened.
- The lines in `docs/DECISIONS.md`. Nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands, after the changes

- `node autobuild/steps/tpo9-checks.mjs step TPO9S02`: "tpo9 step TPO9S02: ok"
- `pnpm exec vitest run packages/posts`: 5 files, 289 tests passed. Package tests: 0.5 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not repeated, as the brief says; the builder's log ends with "exit 0 in 1921 s".
