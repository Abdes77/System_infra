STATUS: DONE

# TWS11S01a: the shared type of a found value, the packages of the readers, a linear cleanText

## Built
- `packages/knowledge/src/profile/found.ts`: the brief's code, taken from the brief to the letter.
- `stdnum` 1.17.5 and `@csstools/css-tokenizer` 4.0.3 in the catalog and in `allowedMajor`; `@csstools/css-tokenizer`, `libphonenumber-js`, `stdnum` and `fast-check` (dev) in `packages/knowledge/package.json`.
- `imports.test.ts`: the three packages and the exact list `ALLOWED_SUBPATHS` (all 31 `stdnum` names of the brief exist, none dropped), with accept and refuse cases.
- `cleanText`: linear. Trailing blanks go by walking back over each line's end; `text.test.ts` compares it with the old body over 3,000 generated texts and 17 hand-written edges, and times 2 MiB inputs.
- `docs/DECISIONS.md`: one line.

## Done when
- `pnpm install --frozen-lockfile --offline`: exit 0. `git diff --stat pnpm-lock.yaml`: `1 file changed, 29 insertions(+)`, only `stdnum`, `@csstools/css-tokenizer`, and the new entries of `packages/knowledge` (the three packages and `fast-check`).
- `pnpm test packages/knowledge`: `Test Files 8 passed (8)`, `Tests 90 passed (90)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: all exit 0 (`check ok: ... licences, pins ...`; lint shows only warnings and infos, none in a changed file).
- `node --input-type=module` in `packages/knowledge` imports `fast-check`, `stdnum/se`, `libphonenumber-js/max`, `@csstools/css-tokenizer`: `imports ok`.
- `cleanText` on 2 MiB of tabs, blanks and `" x"`: about 7, 6 and 5 ms (the test's limit is 500 ms).
- Every code point from U+0000 to U+10FFFF, between two letters, gives what the old filter gave: `code points that differ 0` (one-off script, not kept).

## Reused
- The packages of the brief; no code copied, so no `THIRD_PARTY.md` row. Versions and licences read from the npm registry (both MIT, no dependencies).

## Deviations
- In `cleanText` the per-character filter loop is also replaced, by one pattern over the same code units. With the loop, 2 MiB of blanks took 300 ms of the test's 500 ms, too close for runs beside other work. Lone surrogates are kept, as before.

## Skipped
- None. The full `pnpm verify` is not run here (TWS11-common: TWS11S04z runs it).
