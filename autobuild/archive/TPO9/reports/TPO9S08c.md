STATUS: DONE

Built: Instagram `pictures.altMax` 1,000 (source I2, read 2026-12-24, confirmed; `rev` 2) and the optional `otherIds` on both forms of `PublishAnswer` and on the `published` form of `LookAnswer`.

Done when:
- At Instagram 1,000 signs pass and 1,001 give `too_long` at the medium, counted in UTF-16; the pretended network takes the first and refuses the second.
  `test/check.test.ts` ("an alternative text at Instagram": 1,000 letters and 500 two-unit signs pass; one more gives `too_long`, place `media q`, over 1) and `test/stand-in/judge.test.ts` (`'pictures.altMax': 1_000` in `NUMBERS`, so the exact/one-beyond pair runs with `alt_too_long`; plus the UTF-16 case). `npx vitest run packages/posts`: 19 files, 3353 tests passed.
- Answers with and without `otherIds` are both valid: `test/wire.test.ts` (`satisfies`), compiled by `tsc --noEmit -p tsconfig.test.json`.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`: `tpo9 step TPO9S08b: ok`, exit 0.
- `node tools/verify.mjs --only typecheck`: exit 0 (47 tasks successful). `--only lint`: exit 0 (`verify: ok`; the warnings it prints are in files this step did not touch). `--only check`: exit 0 (`check ok: ...`).
- No full `pnpm verify`, as the brief says.
- `docs/DECISIONS.md`: two lines beginning `- TPO9S08c: `, the second with the note for TPO2 and TPO6.

Alternative text of a video (asked by the brief): neither side refuses one because of `altMax`. `checkPost` skips media of kind `video` (`src/check/channel.ts`, `checkLengths`), and the pretended network reads `altMax` only in `judgePicture` (`src/stand-in/judge.ts`). They treat it alike; no rule of either side was changed. A test on each side now holds this.

Existing code: nothing to search for; a rule value and two type members.

Deviations: `rev` of `instagram.json` raised from 1 to 2. No text in the files or the schema says when `rev` must rise (the schema only says it needs no source); the plan of TPO9S10 lists `rev` among the things a change of a number touches, so it was raised, and the golden object in `test/rules.test.ts` says so.

Skipped: none.
