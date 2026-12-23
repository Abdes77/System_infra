No changes needed.

One question about a licence is open (below). It is not a defect of this step, and nothing was changed for it.

## For the chain session: where `stdnum` comes from
- `stdnum` 1.17.5 declares MIT (package.json, LICENSE.md, registry), so `check` accepts it, and the brief names it.
- Its README, under "Credits", thanks python-stdnum "for providing the inspiration and many of the checksum algorithm sources", and several source files link to python-stdnum files. python-stdnum is LGPL-2.1-or-later (from my own knowledge, not looked up here).
- Not settled: whether parts are translated code, which the MIT label would not cover, or only the same public algorithms. I did not compare the sources. S01 is the first step that imports it, so the choice is cheapest before S01.

## Checked
- `profile/found.ts` is the brief's code block to the letter (`diff`).
- Packages: name, version, licence and integrity in the lock file match the registry; no dependencies, no postinstall script. The lock file has only additions: the two packages and the entries of `packages/knowledge`. No version already in the catalog changed.
- Subpaths: exact match only; all 31 `stdnum/<country>` names import, as do `libphonenumber-js/max`, `@csstools/css-tokenizer` and `fast-check`. The refuse cases cover each new rule; `zod/v4` stays refused.
- `cleanText` against the old body: all 271,453 texts of up to 5 characters over 12 characters (blank, tab, CR, LF, NUL, U+00A0, U+FEFF, U+0085, U+2028, a letter, both halves of a surrogate pair), 300,000 random texts of up to 39, and every code point between two letters: no difference.
- Speed: 19 repeated patterns of 2 MiB through `cleanText` and `cleanLine`, one run each: the slowest took 246 ms (only `\r`). 2 MiB of blanks, U+00A0 or line ends between two letters through `cleanLine`: at most 71 ms. No slow input found.
- Tests: the reference in `text.test.ts` is the old body unchanged; no test was loosened.

## Commands run
- `pnpm install --frozen-lockfile --offline`: exit 0.
- `pnpm test packages/knowledge`: 8 files, 90 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: `TWS11-common.md` leaves it to TWS11S04z.

No frozen contract file changed.
