STATUS: DONE

Verify: exit 0 in 2212 s

## Done when

- `word-errors.test.ts` and `live-fixtures.test.ts` pass: `pnpm test packages/server/test/voice/word-errors.test.ts packages/server/test/voice/live-fixtures.test.ts` -> `Test Files 2 passed (2)`, `Tests 19 passed (19)`; both are also part of `pnpm verify` (1911 files passed, 29 skipped; 77991 tests passed, 65 skipped).
- `pnpm test:live speech` without a key: exit 0, prints `speech live: skipped, not set: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION`, `Tests 13 skipped (13)`.
- `pnpm check:licences`: exit 0, `licences ok: 820 packages`; THIRD_PARTY.md has the row for `packages/server/test/live/fixtures/speech/**`.
- The live run is under `Skipped:`; the verify line is above.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## What is there

- 40 recordings (10 each en, sv, de, ar) from Common Voice 17.0 (CC0-1.0), plus one Swedish recording as WebM/Opus and MP4/AAC; 1.57 MB together; no speaker id, age or accent. All four languages could be fetched.
- The live file was also run once with a made adapter set through `setSpeechForTests` (no network, temporary file, removed): with the true sentences all 13 cases pass; with an empty hearing the four languages print `KAS13 <lang>: 100.0 % of <n> words wrong (target 12)` and fail, as do the two browser cases.

## Rule 14

Rule 14: no installed package counts wrong words; npm search "word error rate" found `word-error-rate` (ISC, 0.0.7, last changed 2022), `stt-evaluation` (ISC, 2021), `text-ocr-benchmark` (MIT, OCR). None taken: a few lines in `word-errors.ts`, definition from https://en.wikipedia.org/wiki/Word_error_rate.

Deviations:
- The two lines the live test prints go through `process.stdout.write`: the test runner here hid `console.log` of skipped and passed cases.
- Some of the data set's `.mp3` files are MP4 inside (kept unchanged); the live test sends each with the kind `readSound` finds.
- `autobuild/state.json` shows as modified in the working tree; this step did not edit it.

Skipped:
- The live run (no key): `AZURE_SPEECH_KEY=... AZURE_SPEECH_REGION=swedencentral pnpm test:live speech`. The `docs/HUMAN_TODO.md` entry belongs to TAS3S10 (out of scope here), so none was added.
