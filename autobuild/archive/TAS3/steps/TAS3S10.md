# TAS3S10 · Documents

## Outcome

Whoever builds the microphone button (TAS7), changes the provider, sets the plan's limits or switches voice on for a customer finds what they need, and the owner finds the few things only a person can do. Documents only; every name, number and code is taken from the code, not from the spec.

## Read

- autobuild/SPEC.md; autobuild/reports/TAS3S*.md (Deviations, `Skipped:`, `UI deferred:`, `For the chain session:`, the table of TAS3S09)
- packages/api-contract/src/contract/voice.ts; packages/server/src/adapters/speech.ts (exports); packages/server/src/voice/limits.ts, voices.ts; packages/runtime/src/assistant/recorder.ts (exports)
- the last section of docs/ARCHITECTURE.md, of docs/BUILD_REPORT.md and of docs/HUMAN_TODO.md section 12 (their form); "Follow a new TikTok API version" in docs/HOWTO.md (length to aim at); `git show origin/main:autobuild/specs/TAS7/SPEC.md`, Q46.144; the page of TAS3S06b (apps/client/src/views/settings/voice.tsx or its file in apps/client/src/screens/)

## Owns

- added sections or lines in docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md; under autobuild/ only your report. docs/SETTINGS.md is generated: `pnpm settings:docs` must change nothing

## What to write

- **docs/ARCHITECTURE.md**, `## Voice in and out (track TAS3)`: the way of a recording from the browser to the text and of a text to the sound; the four procedures with their codes; what is counted where and before what; what is kept (nothing; or with the setting, for whom, how long, the order of writing and removing); the restore (keeping goes off, both sweep rules) and the staff export (recordings are left out); the headers; the page `/settings/voice`: who sees the switch (`settings.module` and `customize`), who the list, that nothing is played, and what is not there: the microphone, sending and spoken answers are track TAS7's; what leaves for the provider (the sound, record type names, the workspace's name, the text to speak) and that it stores nothing after the answer, with the source; own share measured.
- **docs/HOWTO.md**, `## Replace the voice provider` (and in "Store a file of a new kind", point 4, one sentence: the staff export leaves out `voice_recording`): a new file behind `SpeechAdapter`, the egress line, the voices, what the tests ask, the live test before switching. Also one line in "Commands" for `pnpm test:live speech`.
- **docs/BUILD_REPORT.md**, `## Final build, track TAS3`: what was built, the table of readings, what is not verified: the live run, prices, MP4 from Safari, real telephones.
- **docs/HUMAN_TODO.md**, in section 12 a heading `## Part 46: the assistant, voice (track TAS3)` at the end of the file with ids `12.TAS3-<n>`, each with who and a `Confirm:` line: (1, owner, before `assistant.voice` is switched on) an Azure Speech resource, pricing tier S0, region Sweden Central (a customer whose administrator shall switch keeping on needs the feature `settings.module` beside `assistant.voice`); its key as `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION=swedencentral` in the hosting project `client`;
  (2, owner) Microsoft Azure Speech in the list of subprocessors and the privacy notice, with what is sent, and that a workspace may keep recordings for 30 days; (3, Claude, after 1) `pnpm test:live speech`: at most 12 % per language, MP4 understood; (4, Claude, after 1) read the prices in the account and write them into docs/plan/COSTS.md, then set `voice.seconds_month` per plan (part 42); until then the feature stays in no plan.
  Check docs/ACCOUNTS.md first: nothing the owner already gave is asked again.
- **docs/plan/COSTS.md is not touched**: the builder's rules keep `docs/plan/**` closed, and no price can be read without an account. One decision line says so.
- **For the closing**: your report repeats, under `For the chain session:`, the four rule rows of TAS3S05 with "whichever of TAS3 and TAS8 lands second adds this file", the joining of the `assistant` object in en.json (TAS3S02) and the front door's figure (TAS3S08).
- **The job in an account that does not pay** (board, orders 652 and 684): `voice.recordings.sweep` must run in every billing stage, because it only deletes; its wanted value is `defineJob({ account: 'records' })`, a form that is not in this branch yet. One sentence in the ARCHITECTURE section says it is wanted, not built; the report repeats it under `For the chain session:`.
- **docs/DECISIONS.md**: at the end of the section of this track, the spec's "Decisions taken by default" that no step wrote yet, and one line that names the differences between spec and code found on the way (from the reports).
- **What is left of the screens** goes into no list of postponed work: autobuild/UI_DEFERRED.md stays as it is. The switch and the list are built (TAS3S06b). The other `UI deferred:` lines of the reports go, checked against the code, under `For the chain session:` of your report, so that it can post them on the board:
  **for TAS7** (its spec, Q46.144, does not say it yet): the microphone shows before the first recording that the sound will be kept (`keeping` of `voice.recordingList`), and each code has its text (`sound_kind`, `sound_long`, `sound_empty`, `voice_language`, `voice_day`, `voice_text_empty`, `AI_UNAVAILABLE`, `QUOTA_EXCEEDED`, the recorder's codes); **for TUI08**: the limits `voice.user_day_seconds` and `voice.seconds_month` in the staff's plan page.

## Rules of this track

- Tracks TAS8, TAS9 and TAS10 write beside this one: add sections and lines, restructure nothing. Decisions are lines `- TAS3S10: …`.
- Prune nothing and measure nothing again: the readings are those of TAS3S09. No full `pnpm verify` is needed; no code changes here.

## Done when

- each heading named above exists; every path, command, key, code and number in the new text exists in the code (check each with grep, and say in the report that you did)
- `node tools/verify.mjs --only check` and `node tools/checks/owner-docs.mjs` exit 0. `node tools/checks/report.mjs` is not part of this step: it is red today for a suite outside this track (`kpi:ai`); do not chase it
- `pnpm settings:docs` leaves docs/SETTINGS.md unchanged
- `git status --short` shows only the five documents and your report; autobuild/UI_DEFERRED.md is unchanged

## For the reviewer

You did not see the work. Read every statement against the code: names, codes, limits, the order of writing, who sees what. A sentence that promises more than the code does (who can hear a recording, what is kept, what was tried live) is a MUST. Run the commands of "Done when"; no full `pnpm verify`: this replaces that sentence of your prompt.

## Out of scope

- Any code; rewriting what other tracks wrote; docs/plan, docs/design, docs/REQUIREMENTS.md
