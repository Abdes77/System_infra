# TAS3S03b · Listening: `voice.transcribe`

## Outcome

A signed-in member of a workspace with the feature `assistant.voice` sends at most two minutes of sound and gets the text back. Each person has a daily allowance, the workspace's monthly quota is respected, and nothing of the sound or the text stays anywhere.

## Read

- autobuild/SPEC.md: Q46.72, Q46.74, Q46.75, Q46.76
- packages/server/src/adapters/speech.ts (`setSpeechForTests`), packages/server/src/voice/{voices,sound}.ts, packages/server/src/ai-limit.ts (`countDailyKey`, `fillDailyKey`), packages/config/src/voice-limits.ts (TAS3S01, S03a)
- the pattern of a `spend` procedure: packages/api-contract/src/contract/ai.ts, packages/server/src/procedures/ai.ts from line 234; packages/server/src/limits/quota.ts (`defineQuota`, `checkQuota`)
- docs/HOWTO.md: "Add a feature key", "Add a quota", "Set `effect` on a new procedure"
- packages/server/src/procedures/offline.ts lines 28 to 36 (refusing support and preview); packages/server/src/notifications/prefs.ts (`readUserSettings`)
- packages/server/test/connectors/needles.ts (`formsOf`, `rootsOf`) and leak.test.ts (a marker looked for in every sink); packages/server/test/procedures/push.test.ts from line 228 (a support session in a test); packages/server/test/billing-stage/matrix.test.ts ("classifies the procedures the design names")

## Owns

- packages/api-contract/src/contract/voice.ts and its lines in contract/index.ts, quota.ts, errors.ts, test/contract.test.ts; packages/api-contract/openapi/v1.json (generated)
- packages/server/src/voice/{limits,transcribe}.ts, packages/server/src/procedures/voice.ts and its line in procedures/index.ts; the feature line in packages/config/src/features.ts; the quota text in both catalogs; `ERP_KAS13=` in .env.example
- packages/server/test/voice/{transcribe,nothing-kept,latency}.test.ts; packages/server/test/isolation-inputs/voice.ts; `voice.transcribe` in the list `spends` of matrix.test.ts

## Interfaces

- **Contract.** `voice.transcribe({ audio: base64, contentType, lang? }) → { text, lang, seconds, kept }`: feature `assistant.voice`, scope `tenant`, effect `spend`, quota `voice.seconds_month`. `kept` is always `false` here (TAS3S05 fills it). The schema takes up to 2,010,000 characters: 1,500,000 bytes are exactly 2,000,000, and the room lets the handler name the fault
  (`sound_long`) instead of a bare `BAD_REQUEST`, still under the 2 MiB body limit of app.ts. `aiUnavailableDataSchema` gains the reason `config` (today `route` and `provider`): an added value; run `pnpm api:openapi`.
- **Order in the handler:** support session or any preview: `FORBIDDEN`; strict base64; `readSound`; language; the monthly quota with these seconds (`checkQuota`); the day's seconds (`countDailyKey`); the provider, with the request's `signal`; usage; answer. Nothing is sent before all of it holds.
- **Refusals**, `VALIDATION` with one issue: `sound_kind`, `sound_long`, `sound_empty` (path `audio`; the last also when the provider heard no words), `voice_language` (`lang`), `voice_day` (path `voice`). `SpeechUnavailableError`: `config` and `provider` become `AI_UNAVAILABLE` with that reason, `language` becomes `voice_language`.
  The type the caller names is not trusted and a difference is no error.
- **Language:** `lang`, else the locale in `tenant.notification_users` (`readUserSettings`; the server knows no other app language of a user), else English; base language to locale by voices.ts. An unknown `lang` is refused, an unknown stored one is English. `lang` in the answer is the base language heard.
- **Phrases:** the workspace's name and the names of the record types in `ctx.config` (what this member sees), in the language or English; at most 50 of at most 60 characters. Never a record's data.
- **The day:** key `voice-seconds:<tenant id>:<user id>`, limit `voiceDaySecondsOf(ctx.limits)`, always refused (as the AI's daily limit). Counted before the provider is asked; a call the provider fails or the user cancels is not given back (decision line).
- **When the provider measured more** than `readSound`: its seconds, **rounded up** (`usage_add` drops the whole request's usage for a number that is not whole), are what counts: the difference goes in with `fillDailyKey`, and above 121 the answer is `sound_long` without the text. So a lying file works at most once in a day, plus what is in flight beside it.
- **Usage** (`ctx.usage`): `voice_requests` 1 per call that reached the adapter; `voice_in_seconds` and `voice_seconds` when it answered. In voice/limits.ts `defineQuota({ key: 'voice.seconds_month', metric: 'voice_seconds', period: 'month' })`, the key with `voice.transcribe` in `QUOTA_SITES`; no value means no quota. Text `limits:quota.voice.seconds_month` in en.json; ar-XB.json by `pnpm i18n:test-language`.
- **The feature's description** is part of the client's first load (every description is): one short sentence. `pnpm bundle:report` before and after: `shellBytesGzip` at most 320,011 (319,711 on 23 December 2026).

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S03b: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/voice packages/server/test/limits packages/api-contract`, then `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts`.
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S03b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S03b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S03b.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `transcribe.test.ts`, through `testApp`: 2,000,000 characters of sound are taken, 1,500,001 bytes and 122 s are `sound_long`, every other code of `readSound` by one file; feature off `NOT_FOUND`, support session and preview `FORBIDDEN`; languages and phrases as above; the adapter (`setSpeechForTests`) is not called in any refusal
- the allowance: spent, `voice_day`; two people and two tenants have their own; a provider that measured 47.2 s more adds 48; when only 10 s are left it adds those 10 and the next call is refused; quota refused in `enforce`, only counted in `observe`; whole numbers in usage after success, after a failure and after a cancelled request, whose abort the adapter saw
- hosted without a key: `AI_UNAVAILABLE` with `config`, and the rest of the app answers
- `nothing-kept.test.ts`: every form of `formsOf` of a marker in the sound (which travels as base64), in the text heard and in the provider's error is in no table of any schema, no console, stdout or stderr output, no error report payload and no error answer; each sink is first shown to be live, with a base64 body too
- `latency.test.ts`: one call without a claim about time; with `ERP_KAS13=1` 200 calls with the stand-in and a WAV of 480 KB made in the test, prints `KAS13 own share p95=<ms> n=200`, at most 200 ms (the pattern: packages/server/test/workflows/latency.test.ts)
- `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts packages/server/test/limits packages/api-contract` passes; `pnpm check:contract`, `node tools/checks/quota-sites.mjs` and the size of the first load hold
- the report has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. Follow one request from the body to the answer: is anything sent or paid before every refusal was possible, does a failure or a cancel leave the counters right, and could any sink hold the sound in base64? Are the live-sink proofs real?
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S03b` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- Speaking (TAS3S04), keeping (TAS3S05), the switch for all tenants (TAS1), the assistant's rule rows (TAS3S05 writes them down for TAS8)
