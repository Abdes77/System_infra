STATUS: DONE

# TADWS03 · Counting, and the frame of the checker

Built in `packages/ads-text`: `src/count.ts` (`textLength`), `src/hidden.ts` (hidden characters),
`src/check.ts` (`checkAdText`, `CHECKED_LANGUAGES`, the lists `LINE_CHECKS` and `TEXT_CHECKS`), their exports,
`test/count.test.ts`, `test/check.test.ts`, and five `TADWS03` lines in `docs/DECISIONS.md`.

## Done when

- **`pnpm test packages/ads-text` passes**: `Test Files 5 passed (5)`, `Tests 214 passed (214)`. Every row of the
  table of Q41.306 has a test with offsets and `params`; the order has one with 17 mixed issues; all counting
  cases of Q41.305 are there. 500 fixed pseudo-random texts check that nothing throws and no offset splits a pair.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The first `check` run
  failed: `logical-css` read "right-to-left" in two test names as CSS. The names were reworded.
- **Full `pnpm verify`**, run with the gate note's script on the final files:

Verify: exit 0 in 1375 s

  `Test Files 1387 passed | 26 skipped (1413)`, `Tests 50652 passed | 46 skipped (50698)`, no failed test;
  `proof 6f4e5f550ae63d69ec57a120ce92f6d244964c0b`, with `check.test.ts` passed in it. This step skips no test.
  An earlier start of this run was cut off when the container restarted; it gave no result and the whole
  script was run again.

## For the reviewer, the points of judgement

- Emoji: `get-east-asian-width` gives 1 to the 26 halves of flags and to 201 signs that are an emoji only by a
  selector. They count 2, as the brief asks in doubt. That includes ©, ® and ™, so "Acme®" is 6 for Google too.
- A joined emoji is allowed only when Unicode recommends it (`RGI_Emoji` of the runtime, Unicode 17 here). An
  emoji newer than the runtime, or a selector on an emoji that needs none, gives `control_character`.
- The tags inside the flags of England, Scotland and Wales are allowed, though the brief names only joiners
  and variation selectors: they are part of one valid emoji.
- A blank line counts for `min` and `max`, but is not the short line a second length rule asks for.
- Speed, for TADWS12: one line of 100,000 characters took 7 to 196 ms in a one-off run; the slowest was a
  man emoji and a joiner repeated, close to the 200 ms limit.

## Deviations:

- `src/hidden.ts` is a file the brief does not name: it keeps the emoji patterns out of the frame.
- `src/lengths.ts`: `FIELD_ORDER` is now exported, so that the order of `AdText` stands in one place. The package
  entry does not export it.
- The patterns with the flag `v` are built with `new RegExp` from constant strings: TypeScript refuses the literal
  at the project's target ES2023.

Rule 14: no search was needed; the brief names the sources: `get-east-asian-width` (installed), `Intl.Segmenter`
and `\p{…}` of the language. Nothing was copied, no dependency added.

UI deferred: none.

Skipped: none.
