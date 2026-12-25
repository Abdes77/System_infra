# Review of TAS3S07

Two small problems, both fixed. No product code changed (one comment in a test, one test case, one decision line), so by the brief the full `pnpm verify` was not run again.

## Found and changed

1. **Low, a wrong statement.** The comment in `packages/server/test/live/speech.live.test.ts`, a line in `docs/DECISIONS.md` and the step's report say that some of the data set's `.mp3` files hold MP4. They do not: `readSound`, `file-type` and `ffprobe` all say MP3 for all 40; five (three Arabic, two Swedish) only carry an ID3 text tag `major_brand M4A`. The comment is corrected and a correcting decision line added at the end. The behaviour (kind taken from `readSound`) was right and is unchanged. The sentence under "Deviations" in `autobuild/reports/TAS3S07.md` is wrong in the same way; I did not edit that file.
2. **Low, a gap in a test.** `live-fixtures.test.ts` looked only at files directly in the two folders: files in a further subfolder would have been in no manifest and not noticed. Added a case: the main folder has only `browser/`, and `browser/` has no folder.

## Checked, nothing to change

- **Counting:** every example counted by hand again, the Arabic one (4 words, 1 wrong) and the marked/unmarked pair (5 words, 0 wrong) included; all agree. No other word-distance code in the product; `packages/intake/test/headers.test.ts` has a test-only distance helper for that package's own test.
- **Source:** the data set's card at the pinned revision says `cc0-1.0`. All 40 files are byte for byte those of the archives; the 40 sentences equal the transcript, all with 2 or more up votes and no down vote, 10 different speakers per language, all from 3.0 to 9.0 s by `ffprobe`.
- **The choice:** walking the archives in order by the stated rules gives exactly these files, with the one English sentence passed over as the decision line says. Nothing was picked for being easy.
- **No speaker named:** the manifests have only the named keys; the files' tags hold only encoder and container data.
- **Cannot pass by measuring nothing:** ran the live file with a made adapter (no network, temporary file, removed). True sentences: 13 pass. First word of each sentence dropped: 12.8 to 19.6 %, all four languages fail. Empty hearing: 100 %, four languages and both browser cases fail. A thrown error with a marker text: six cases fail and the marker is not printed.
- `THIRD_PARTY.md` row: complete and right.

## For whoever reads the first live figure

One Arabic sentence is written `و أخيراً ظهر`, with the "and" apart. A provider that joins it, as is usual, gets 2 words wrong out of 51 (about 4 points of the 12). The brief fixes the cleaning, so it was left as it is.

## Commands run after the changes

- `pnpm test packages/server/test/voice/word-errors.test.ts packages/server/test/voice/live-fixtures.test.ts`: 20 passed
- `pnpm test:live speech` without a key: exit 0, `speech live: skipped, not set: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION`, 13 skipped
- `pnpm check:licences`: exit 0, `licences ok: 820 packages`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run: the live test against the provider (no key).

No frozen contract file was changed by the step or by this review.
