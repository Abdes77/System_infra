STATUS: DONE

Verify: exit 0 in 1407 s

Built: `packages/server/src/adapters/speech.ts` (the interface, the choice by environment, Azure Speech, the test seam), `speech-fixtures.ts` (the stand-in), `packages/server/src/voice/voices.ts` and `ssml.ts`, `vendorRequestBytes` in `vendor-http.ts` (`vendorRequest` is now that plus the decoding to text; one body reader), seven fixture files, `speech.test.ts` (32 tests). Nothing calls the adapter yet.

## Done when

- **`pnpm test packages/server/test/adapters` passes.** `Test Files 16 passed (16)`, `Tests 284 passed (284)`; run again after the full verify with the same result. With an injected `fetch` that leads each request to a server on 127.0.0.1, `speech.test.ts` proves:
  - the exact requests: "listening sends the sound and the definition as a form…", "speaking sends SSML with the voice of the language…";
  - the time limits, for listening and for speaking: "an answer that never ends is cut off in time" (a server that dribbles), "the second try has only the time the first one left", "the limits are 20 s to listen and 10 s to speak, for both tries together". The first two run with shortened limits; the third reads the real values handed to `AbortSignal.timeout`, with a clock of the test;
  - "one second try on 429 and 5xx" (429, 500, 503), "no second try on 400, 401, 403, 415 or a lost connection", "a redirect is refused and not followed", "a too large answer is refused…" (at 1 MiB and 4 MiB).
- **The table of settings.** "the table: the variables, APP_ENV, the hosting and the region": 5 values of `APP_ENV` × 4 hostings × 7 settings = 140 rows, each for both calls. "setSpeechForTests wins over everything and is refused outside test". "the caller's signal ends a waiting call, the pause and the second try, at once".
- **The marker.** "no error and no output carries the sound, the text, the key or the body of the provider": 31 errors, `util.inspect` with depth 20 and hidden members, own keys only `name`, `message`, `stack`, `reason`, `detail`; console, stdout and stderr stay empty.
- **`ssmlOf`.** "a hostile text stays the text of the one voice element": 12 texts, read back with `htmlparser2` in XML mode.
- **What was looked up**: next section.
- **`.env.example`** has `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` with comments; check `env-example` passes.
- **Verify**: the line at the top. Whole run: 1,576 test files passed and 26 skipped, 62,283 tests passed and 48 skipped. Before it, `--only typecheck`, `--only lint` and `--only check` each ended `verify: ok`. No code or test changed after the run.

## Looked up

The vendor's three pages, all reachable on 23 December 2026: `fast-transcription-create`, `batch-transcription-audio-data`, `rest-text-to-speech`.

- Contradicts the table: nothing found. Seen on the pages: the API version, `locales`, the answer's members, 429, the required `User-Agent`, the output format. The regions and the voices were taken from the table and not looked up again.
- Not confirmed:
  - **MP4.** Neither list of kinds names it, only AAC; the page adds that the service "might accept more formats". `audio/mp4` is kept.
  - **MP4 from Chromium.** Its MediaRecorder answers `audio/mp4;codecs=opus`, so `beep.mp4` holds Opus and `beep-aac.mp4` AAC, the codec the brief names for Safari. The live test (TAS3S07) should try both.
  - **The regional host for listening.** The guide shows only the `<resource>.cognitiveservices.azure.com` form.
  - **The answer for silence.** An empty `phrases` or `combinedPhrases` is taken as an empty text; a missing one is `provider`.
  - Nothing here was tried against the live service.

## For the later steps

- `SpeechUnavailableError.detail`: the HTTP status, `timeout`, `network`, `redirect`, `too_large`, `aborted` or `bad_answer`; null for `config` and `language`.
- The stand-in's seconds are real lengths: 1.5 s, but 1.42 for `beep.mp4` and 1.536 for `beep-aac.mp4`. The languages differ: `beep.ogg` Swedish, `beep.mp3` German, `beep.wav` Arabic, the others English.
- `picture.webm` is no sound, so the stand-in gives it the fixed sentence with `seconds: 0`. Refusing it is TAS3S03a's work.

## Existing code (rule 14)

No new library: `vendorRequest`, `escapeXml` of `@erp/einvoice`, Node's own `FormData`, and `htmlparser2` (installed) in the test. The registry was not searched for a speech SDK, because the brief fixes two plain requests over the existing transport. The fixture sounds are our own, so `THIRD_PARTY.md` needs no row.

Deviations:
- The second try waits 250 ms, inside the time limit and ended by the signal; the brief names no pause. Reason in `docs/DECISIONS.md`.
- Two checks beyond the brief: a key no HTTP header can carry is `config`, and a spoken answer that does not begin as an MP3 is `provider`.
- Two existing tests keep titles that name only `vies.ts` and `einvoice.ts`, as the brief asks, although `speech.ts` is now allowed there too.

Skipped: the live call to Azure Speech (no key). It is TAS3S07's test and the documents are TAS3S10's; the brief names no line for `docs/HUMAN_TODO.md`, so none was added.
