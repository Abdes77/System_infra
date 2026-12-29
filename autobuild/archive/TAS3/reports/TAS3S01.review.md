No changes needed.

No product code, test or document was changed, so the full `pnpm verify` was not run again (the brief asks for it only after a change of product code). No frozen contract file is in the step's diff.

## Run by the reviewer

- `pnpm test packages/server/test/adapters`: 16 files, 284 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. Typecheck was answered from the build cache.
- A throwaway script (removed) against raw TCP servers on 127.0.0.1, with the limits shortened to 900 ms, for listening (1.5 MB of sound) and speaking.

## Checked

- **Time limits.** A server that never answers, never reads the request, dribbles header lines, or sends 103 answers for ever: each call ended after 900 to 918 ms with `timeout`. The step's own tests cover a dribbled body and the second try sharing the one limit. After a cut-off Node opens an idle connection; no request was sent on it, so nothing is repeated.
- **Size.** A gzip answer that unpacks to 50 MB ended as `too_large`: the unpacked bytes are counted.
- **Second try.** Only on 429 and 5xx, once, and only while more than the 250 ms pause is left.
- **What could leave.** Errors are built from the reason and a kind or status only; the underlying error, the JSON parser's message and the abort reason are dropped; no log line. The URL holds the region and the API version only, so a trace of the request shows no key, sound or text.
- **The host.** The region is compared with the fixed list before it is put in a host name; the key is checked before it becomes a header.
- **The stand-in.** Answers only with both variables empty, `APP_ENV` development or test, and `VERCEL` and `VERCEL_ENV` empty. The test seam is refused outside `test` and is not exported by the package's index.
- **SSML.** Every code point from 0 to 10FFFF was put through `ssmlOf`: none makes `escapeXml` throw, and exactly the characters XML 1.0 forbids and the surrogates are removed.
- **`vendorRequest`.** Same behaviour as before for VIES and e-invoicing; one body reader; their tests are unchanged. The guard tests gained only the new importer and one more assertion for it.
- **Fixtures.** `ffprobe` confirms the kinds; all are 1 to 2 s, and `picture.webm` has video only.
- **Duplicates, licences.** No other speech code in the repository; the transport and `escapeXml` are reused; no copied file.

## Notes for later steps (no fault of this step)

- The stand-in's seconds are not exactly what `ffprobe` reads: `beep.webm` 1.44 (stand-in 1.5), `beep.mp3` 1.584 (1.5), `beep.mp4` 1.461 (1.42), `beep-aac.mp4` 1.5 (1.536). All round up to 2, as TAS3S03b counts them; a test of TAS3S03a should not compare the two exactly.
- A 429 or 5xx answer with a body over the byte limit is reported as `too_large` and gets no second try. The size limit wins, which is the safe side.
