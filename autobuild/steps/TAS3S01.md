# TAS3S01 · The speech adapter and its stand-in

## Outcome

One file knows how speech becomes text and text becomes speech. Azure Speech in an EU region answers when its two
variables are set; on a developer's machine and in tests a stand-in answers; everywhere else a call says "not configured".
Another provider would be a second file behind the same interface. Nobody calls it yet (TAS3S03b, S04).

## Read

- autobuild/SPEC.md: "Where the track starts", Q46.70, Q46.71
- packages/server/src/adapters/vies.ts (the pattern: source by environment, injected `fetch`, fixture), vendor-http.ts (the
  transport to reuse), pdf.ts lines 50 to 80 (`isLocal`)
- packages/server/test/adapters/vendor-http.test.ts from line 430 and t15v-dodges.test.ts from line 995 (who may import vendor-http)
- tools/checks/egress-allow.json; .env.example lines 200 to 222; packages/einvoice/src/xml.ts (`escapeXml`)
- `docs/HOWTO.md`, "Call an outside system"

## Owns

- packages/server/src/adapters/speech.ts, speech-fixtures.ts; packages/server/src/voice/voices.ts, ssml.ts (`SoundType` and the fixture sounds are made here: the stand-in needs them first)
- packages/server/test/adapters/speech.test.ts; packages/server/test/voice/fixtures/** ; its additions to vendor-http.ts,
  the two guard tests, egress-allow.json, .env.example, packages/server/package.json (`@erp/einvoice`), pnpm-lock.yaml

## Vendor facts (read on the vendor's pages on 23 December 2026: take them as given)

Look up only what is open (is MP4 with AAC, which Safari records, taken?) or a fact that a test of yours contradicts:
`curl -sSL "https://learn.microsoft.com/en-us/azure/ai-services/speech-service/<page>?accept=text/markdown" -o .tmp/tas3/<page>.md`, then grep; the pages are
`fast-transcription-create`, `batch-transcription-audio-data`, `rest-text-to-speech`. If the network refuses, it stays "not confirmed".

| Fact | Value |
| --- | --- |
| Listen | `POST https://<region>.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15`, multipart: `audio` (file), `definition` (JSON `{ "locales": [...], "phraseList": { "phrases": [...] } }`) |
| Its answer | `durationMilliseconds`, `combinedPhrases[].text`, `phrases[].locale` |
| Host | the guide shows `<resource>.cognitiveservices.azure.com`, the REST reference `westus.api.cognitive.microsoft.com`: the regional form needs only the region |
| Kinds | WAV, MP3, OPUS/OGG, FLAC, WMA, AAC, AMR, WebM, SPEEX. **MP4 is not named**, only AAC: note it as "not confirmed", keep `audio/mp4` |
| Speak | `POST https://<region>.tts.speech.microsoft.com/cognitiveservices/v1`, SSML body, headers `Content-Type: application/ssml+xml`, `X-Microsoft-OutputFormat: audio-24khz-48kbitrate-mono-mp3`, `User-Agent` (required, a generic name) |
| Key | `Ocp-Apim-Subscription-Key` for both; 429 = too many requests |
| Regions with fast transcription in the EU | `swedencentral`, `westeurope`, `northeurope`, `francecentral`, `germanywestcentral`, `italynorth` |
| Voices, all on the vendor's list | `en-US-JennyNeural`, `sv-SE-SofieNeural`, `de-DE-KatjaNeural`, `fr-FR-DeniseNeural`, `es-ES-ElviraNeural`, `ar-SA-ZariyahNeural` |

## Interfaces

- `speech.ts` exports exactly: `SoundType` (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`), `SpeechAdapter`:
  `transcribe(i: { audio: Uint8Array; contentType: SoundType; locales: readonly string[]; phrases?: readonly string[]; signal?: AbortSignal }): Promise<{ text: string; locale: string | null; seconds: number }>`,
  `speak(i: { text: string; locale: string; signal?: AbortSignal }): Promise<{ audio: Uint8Array; contentType: 'audio/mpeg'; characters: number }>`;
  `EU_SPEECH_REGIONS`; `SpeechUnavailableError` with `reason: 'config' | 'provider' | 'language'`; `speechAdapter(env = process.env, opts?)` (`fetch`, limits
  and clock for tests). Making the adapter never throws; a wrong setting is thrown by the call.
- Which one: both variables: Azure. None: the stand-in only when `APP_ENV` is `development` or `test` **and** neither `VERCEL` nor `VERCEL_ENV` is set (a hosted app with a wrong `APP_ENV` must not answer people with a made sentence); else every call throws `config`. Only one of
  the two, or a region outside `EU_SPEECH_REGIONS`: `config`, locally too. The region is checked before it is put in a host name.
- Azure: 20 s to listen and 10 s to speak **for everything together**, the second try included. One second try, only on 429 or 5xx and only while
  time is left. No redirect. Answers at most 1 MiB (text) and 4 MiB (sound). An answer without the expected members is `provider`.
- Reuse `vendorRequest`. It gives text only, so add beside it a form that gives bytes with the same limits (`vendorRequestBytes`, one shared body
  reader; the present callers and their tests unchanged). Add speech.ts to the allowed importers in the two guard tests: the way
  vendor-http.ts line 6 prescribes. Titles of existing tests stay as they are. Add the egress line with its reason (fixed vendor hosts by an allowed region, key only in the header, redirects refused).
- **Test seam:** `setSpeechForTests(adapter | null)` wins over everything and is refused unless `APP_ENV` is `test`, like `setEgressForTests` in adapters/egress.ts line 243. The later steps use it. The package's index does not export it.
- The caller's `signal` ends the request at once, the second try too; the error is then `provider`.
- An error carries only its reason and, for `provider`, the kind or HTTP status. Never the provider's body, the sound, the text, the key or an
  underlying `cause`. speech.ts writes no log line.
- `voices.ts`: `VOICES`, one voice per language (en, sv, de, fr, es, ar) as `{ language, locale, voice }` with the names of the table, and
  `voiceOf(langOrLocale)` by base language (`ar-XB` gives Arabic), null for a language without one. `speak` with such a locale: reason `language`.
- `ssml.ts`: `ssmlOf(text, voice)`: the text only as escaped character data in one `<speak><voice>`; characters XML 1.0 forbids and lone surrogates are removed
  before `escapeXml` of `@erp/einvoice` (it throws on them; the import rules allow the server that package).
- The stand-in (`speech-fixtures.ts`): a table from the SHA-256 of a sound to `{ text, locale, seconds }` with one entry per fixture sound; any other sound answers a
  fixed English sentence with `seconds: 0`, which means "not measured". Speaking answers one fixed MP3 under 3 KB, held as base64 in the file, for every text.

## Fixture sounds (no licence question: we make them)

`packages/server/test/voice/fixtures/`: `beep.webm`, `beep.mp4` (Chromium's own MediaRecorder), `beep.ogg`, `beep.mp3`, `beep.wav`, `beep-aac.mp4`, each 1 to 2 s and under 60 KB, and
`picture.webm` (video only). Tried here: `chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })`
from a script in .tmp, a page on http://localhost, `new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32000 })`, the same with `audio/mp4`;
the others with `/usr/bin/ffmpeg` (`-c:a libopus`, `-b:a 32k`, `-ar 16000`, `-c:a aac`; `-f lavfi -i testsrc=d=1:s=64x64 -c:v libvpx`).

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S01: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/adapters`.
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S01 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S01.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S01.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `pnpm test packages/server/test/adapters` passes; `speech.test.ts` proves, with an injected `fetch` and a local server: the exact requests, both
  time limits with a server that never ends its answer, one second try on 429 and 503 and none on 400 or 401, a redirect refused, a too large answer refused
- the table of settings holds: both, one alone, none × `APP_ENV` development, test, staging, production, unset × `VERCEL` or `VERCEL_ENV` set or not × a region in and out of the list; `setSpeechForTests` throws outside `test`; a caller's `signal` ends a waiting call
- a marker in the sound, the text, the key and the provider's error body is found in no thrown error (`util.inspect` with depth) and no console, stdout or stderr output
- `ssmlOf` with `</voice><voice name="x">`, `&`, quotes, a CDATA end, control characters and a lone surrogate gives one voice element whose text, parsed back, is the input without the forbidden characters
- the report says what was looked up, what contradicts the table, and what stays not confirmed
- .env.example has `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` with comments (client project; empty: the stand-in locally, "not available" when hosted)
- the report has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. Check the time limits against a server that dribbles, every way the key, the sound or the text could leave (errors, causes, logs), the host built from the region, and when the stand-in answers.
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S01` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- Measuring a sound (TAS3S03a); procedures, limits, usage and the feature key (TAS3S03b, S04); storing sound (TAS3S05); the live test (TAS3S07); the documents (TAS3S10)
