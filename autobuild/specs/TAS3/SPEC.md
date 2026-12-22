# Spec of track TAS3: voice in and out

Part 46, the assistant (`docs/design/part-46.md`; read D11, D12, 3 (4620), 4.4, 9 (KAS13)). Speech becomes text and text becomes speech through a provider that can be replaced. The
text then goes the same way as typed text; this track does not know the assistant. Needs: nothing. Migration `4620` (tenant); 4620 to 4629 are this track's.
Step ids `TAS3S01` and on. Branch `claude/final-build-tas3`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- Adapter patterns with a stand-in: `packages/server/src/adapters/einvoice.ts`, `pdf.ts`, `vendor-http.ts`. A direct call to a vendor host needs its line in `tools/checks/egress-allow.json`.
- Usage: `UsageCounters.add(metric, value)` (`packages/server/src/usage.ts`); daily counters `countDailyKey` (count calls, not seconds: see Q46.75).
- Module settings: `defineModule` in `packages/server/src/settings-module/modules.ts`, `docs/HOWTO.md` "Declare a module setting".
- Files of a new kind: `docs/HOWTO.md` "Store a file of a new kind"; schedules: "Add a schedule".
- `apps/client/vercel.json` sends `Permissions-Policy: camera=(), microphone=(), geolocation=()` and a `default-src 'self'` without `media-src`: today the browser gives no microphone and plays no sound made in the page. Pinned by
  `packages/server/test/security/F-07-headers.test.ts` and the fixtures of `tools/checks/deploy-config.mjs`.
- The provider: Azure Speech. From its documentation (read 22 December 2026): `POST https://<resource or region>.../speechtotext/transcriptions:transcribe?api-version=2025-10-15`, a form with `audio` and `definition` (`locales`, `phraseList`), key in `Ocp-Apim-Subscription-Key`; takes WebM, OGG, MP3, WAV, FLAC, AAC. Regions with it in the EU: `swedencentral`, `westeurope`, `northeurope`, `francecentral`, `germanywestcentral`, `italynorth`. Text to
  speech takes SSML and answers MP3. Neither fast transcription nor real-time synthesis stores anything after the answer. Checked and open facts, with sources: table in design D11; the ones marked "to check in TAS3" are step S01's. Where the documentation differs, it is right.

## Requirements

- **Q46.70 The adapter.** `packages/server/src/adapters/speech.ts` with `SpeechAdapter`, `speechAdapter()`, `SpeechUnavailableError` of design 4.4. Azure is used with `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`; both or neither, checked when used, never at start-up. A region outside `EU_SPEECH_REGIONS` is
  `config`. Time limits: 20 s to listen, 10 s to speak; one retry on 429 or 5xx within the limit; no redirect. The provider's errors never carry sound, text or the key into a log.
- **Q46.71 The stand-in** answers from fixtures by the hash of the sound, and speaks a short fixed MP3; it is refused where `APP_ENV` is production (`AI_UNAVAILABLE`, reason `config`).
- **Q46.72 `voice.transcribe`** (design 4.4). Kind of sound found from the bytes: `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`; at most 120 seconds and 1.5 MB. `VALIDATION`: `sound_kind`, `sound_long`, `sound_empty`, `voice_language`, `voice_day`. Locale from `lang`, else the
  user's app language, else English. Names help recognition: at most 50 labels of the record types and the workspace's name as phrases; no record data.
- **Q46.73 `voice.speak`** (design 4.4). The text is escaped into SSML, never taken as SSML. One voice per language in `voices.ts` (English, Swedish, German, French, Spanish, Arabic first), named from the vendor's list; a language without a voice is `voice_language`.
- **Q46.74 Who.** Feature `assistant.voice`; effect `spend`; refused in a support session and preview. The stop for all is added by TAS1. Rows in `assistant/rules/voice.ts` (all `never`) when TAS8 is in `main`; otherwise TAS8 adds them when it merges `main`.
- **Q46.75 Limits and usage.** Limit key `voice.user_day_seconds` (default 1,800, heard and spoken seconds together; spoken seconds are counted as characters / 15). The day's sum per user is kept in the shared counters by adding seconds (extend `countDailyKey` by an amount, its present callers unchanged). Metrics
  `voice_in_seconds`, `voice_out_characters`, `voice_requests`, and `voice_seconds` (both ways). Quota `voice.seconds_month` over `voice_seconds` (`docs/HOWTO.md` "Add a quota"): `defineQuota`, `meta.quota` on both procedures, `QUOTA_SITES`; the plan gives its value (part 42), none means no quota.
- **Q46.76 Nothing is kept** by default: no sound and no transcript in a table, a log, an error or a trace; proven by a test with a marker.
- **Q46.77 Keeping, if the tenant wants.** Setting `voice.keepRecordings` of module `assistant` (off). On: after a successful transcription the sound is stored (kind `voice_recording`, already checked) with a row of `tenant.voice_recordings`; removed after 30 days by the job `voice.recordings.sweep`, which can be killed and run twice. Only the
  speaker lists and removes them. The answer of `transcribe` says `kept: true`.
- **Q46.78 The browser may listen and play.** `apps/client/vercel.json`: `microphone=(self)`, `media-src 'self' blob:`; admin and portal unchanged; the header test and the deploy check follow. A `packages/runtime/src/assistant/recorder.ts` without any look: `startRecording()`, `stop() → { bytes, contentType, seconds }`, using `MediaRecorder`, WebM/Opus or MP4, 32 kbit/s, microphone released at once at stop,
  leaving the page or 120 s; loaded only when used.
- **Q46.79 Isolation.** Case inputs for the four procedures and the job; attack case 4 of design 5.2.
- **Q46.80 Live and documents.** `packages/server/test/live/speech.live.test.ts` (40 recordings of people, 10 each in English, Swedish, German and Arabic, from a data set whose licence `CLAUDE.md` allows or that is in the public domain; its name and licence in `THIRD_PARTY.md`. The provider's own voices are not used: they do not measure people. Without such a data set for a language its figure is "not measured"; KAS13), runs only with a key. `docs/HUMAN_TODO.md`: the lines of design section 11, point 9 (TAS3).
  `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Replace the voice provider"), `docs/SETTINGS.md`, `docs/plan/COSTS.md` (price, once read), `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KAS13 voice | live: ≤ 12 % words wrong per language; not live: marked so. Our own share ≤ 200 ms at p95 with the stand-in | `pnpm test:live speech`; `pnpm test packages/server/test/voice` |
| Nothing kept | 0 markers found in tables, logs, errors | `pnpm test packages/server/test/voice` |
| K5 size of the start of the app | unchanged | `pnpm kpi:k5` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing until `assistant.voice` is on and TAS7 shows the microphone. The browser may then ask for the microphone on the workspace's own address.

## Independent review

Step S08, Opus at high effort. No change to permissions, so no Fable step.

## Frozen clauses changed

None. The header test changes because the header does; `docs/DECISIONS.md` names the reason.

## Out of scope

Live two-way speech; wake words; recognising who speaks; voice for the portal; calling by telephone.

## Decisions taken by default

- Azure Speech, region Sweden Central; Deepgram (`api.eu.deepgram.com`) is the runner-up and would be a second file behind the same interface (design D11).
- 120 seconds per recording; one request, no streaming (design D12).
- Prices are written to `docs/plan/COSTS.md` when an account exists; until then the feature stays in no plan.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Admin: switch keeping of recordings on or off, with what it means | `settings.module.set` |
| A user: own recordings, remove | `voice.recordingList`, `voice.recordingRemove` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS3S01 | The adapter and its stand-in | build | Q46.70, Q46.71; egress line; the vendor's pages read again, differences noted. `pnpm test packages/server/test/adapters` | opus, high | opus, high | Q46.70, Q46.71 |
| TAS3S02 | Table and setting | build | `4620`, setting, file kind. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q46.77 |
| TAS3S03 | Listening | build | `voice.transcribe`, kinds of sound, limit, usage. `pnpm test packages/server/test/voice` | opus, high | opus, high | Q46.72, Q46.74, Q46.75, Q46.76 |
| TAS3S04 | Speaking | build | `voice.speak`, `voices.ts`, SSML escaping with hostile text. The same suite | sonnet, medium | opus, high | Q46.73 |
| TAS3S05 | Keeping recordings | build | Storing, listing, removing, the sweep killed half-way and run twice. The same suite, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q46.77, Q46.79 |
| TAS3S06 | The browser side | build | Headers, `recorder.ts` with a fake `MediaRecorder`. `pnpm test packages/runtime`, `pnpm check` | sonnet, medium | opus, high | Q46.78 |
| TAS3S07 | Live test | test | The recordings, the counting of wrong words, runs without a key as "skipped". `pnpm test:live speech` | sonnet, medium | opus, high | Q46.80 |
| TAS3S08 | Harden | harden | A read by someone who sends hostile sound and text: size, kind, SSML, log, other user's recording. `pnpm kpi:k1 --gate` | opus, high | opus, high | all |
| TAS3S09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2,kpi:k4 --strict`; KPIs in the report | sonnet, medium | none | all |
| TAS3S10 | Documents | docs | Q46.80 | sonnet, medium | sonnet, medium | Q46.80 |

Order: S01 and S02 first; S03, S04 after S01; S05 after S02 and S03; S06 any time; S07 after S04; then S08 to S10.
