# TAS3S08 · Harden: hostile sound, hostile text, someone else's recording (before its gate: SPEC, Fable usage)

## Outcome

You built none of this. Read the whole track as someone who wants to break it, hear what others said, run up the bill or stop the server, prove each attack with a test, and repair what gives way. At the end nothing found is open at high.

## Read

- autobuild/SPEC.md whole; the Deviations and `For the chain session:` lines of autobuild/reports/TAS3S0*.md
- the track's code: packages/server/src/adapters/speech.ts, speech-fixtures.ts, vendor-http.ts; packages/server/src/voice/*.ts; packages/server/src/procedures/voice.ts; packages/server/src/jobs/voice-recordings-sweep.ts; packages/server-admin/src/restore/voice.ts and the exception in procedures/export.ts; packages/server/src/ai-limit.ts; packages/api-contract/src/contract/voice.ts; packages/runtime/src/assistant/recorder.ts; packages/db/migrations/tenant/4620_voice_recordings.sql; the page: apps/client/src/views/settings/voice.tsx (or its file in apps/client/src/screens/), its texts `assistant:voice.page`, e2e/a11y/voice.spec.ts
- its tests in packages/server/test/voice, apps/client/test/voice-settings.test.tsx; docs/HOWTO.md "Close a security finding"

## Owns

- packages/server/test/voice/harden-{sound,bill,markup,provider,recordings,traces,timing}.test.ts, packages/runtime/test/assistant/recorder-harden.test.ts, apps/client/test/voice-settings-harden.test.tsx; `ERP_VOICE_FUZZ=` in .env.example; packages/server/src/procedures/settings.ts for the one refusal named under "The page"; repairs in the track's own files. A mistake outside them goes into the report, line `For the chain session:`; docs/security/findings.json only for a finding of this track (next free number)

## The attacks to try, at least (one file per group, in this order)

- **Sound as a weapon:** every fixture cut at 50 places and with 500 random bytes changed (a fixed seed; a handful of rounds normally, hundreds with `ERP_VOICE_FUZZ=1`), deep or endless element sizes in WebM and MP4, an MP3 with a huge tag, a WAV whose header says 4 GB, a length that lies in both directions, two sound tracks, sound with a hidden picture, a file that is two kinds at once. Each ends in under 1 s with one of the named codes, without an unhandled rejection; no reading of the whole
  `Uint8Array` twenty times over; memory stays bounded.
- **The bill:** calls at once from one person and from many persons of one tenant, a lying length again and again, failed calls again and again, the end of a UTC day and month, a limit set to 0 or to nonsense, `observe` mode. The bound that must hold: in a day a person gets no more sound transcribed than the allowance **plus the recordings in flight at once**; prove it with ten lying calls at once, and that the next call is refused.
- **Text to markup:** new texts of your own beside the 30 of ssml-hostile.test.ts; `lang` as a path, a tag, 35 characters of nonsense, `__proto__`; record type names with quotes, markup and line ends as phrases in the form's JSON.
- **The provider as an enemy:** a redirect to 169.254.169.254, a slow answer, wrong JSON, a text of 1 MB, a sound that is HTML; the key in none of the errors. The region variable as `evil.example/` or `swedencentral.evil`.
- **Other people's sound:** ids of B and of a colleague in list, remove, cursor (a changed cursor too); support session, preview as another role, API key door `/api/v1` (not open to `voice.*`), portal visitor, a member removed while the call runs; the sweep's payload naming another tenant.
- **Traces:** the marker looked for again, in every form of `formsOf` (packages/server/test/connectors/needles.ts), in tables, audit, outbox, events, usage, logs, error reports, answers with 5xx, with keeping on (then only in the object store) and off.
- **Timing:** nothing of the provider's call inside a database transaction; a cancelled request stops the provider call and leaves the counters right; twenty people speaking at once hold no database place and no open transaction while the provider works (`tenantWorkInUse`). **Measure and report only:** the front door (packages/server/src/limits/front-door.ts) counts whole requests, `db.concurrent` 4 at once, so four people whose calls take 20 s make the workspace's other requests in that process wait 2 s and then get `TENANT_BUSY`. Write the figure under `For the chain session:`; front-door.ts is not changed.
- **The recorder:** every way to leave without the microphone being released.
- **What administrators see since main was merged:** `audit.list` and the audit export (main's) show workspace administrators the rows `voice.recording.*`. Default: the rows stay (who, when, kept or removed: accountability), but their seconds and language go (new rows are written without them); a decision line, the tests that pin the row's content follow, and the setting's help text, the page and ARCHITECTURE say that administrators see that somebody was recorded, never the sound. No change to main's audit code.
- **No promise of immediate erasure:** the planned bucket keeps old versions for 30 days (decision line of TAS3S05's review): no text of the setting, the page or a document may say otherwise.
- **Memory:** a WAV with 800 small compressed tags took about 270 MB for 2 s in `readSound` (review of TAS3S03a): bound it, with a test.
- **The page** (`voice-settings-harden.test.tsx`; what the server must refuse goes into `harden-recordings.test.ts`): the switch set through the API by a member without `customize`, for another workspace, with an old version, and **by staff in a support session**. Q46.77 says that only the workspace itself sets it, and TAS3S02 closed the staff's presets, yet `settings.module.set` asks nothing about a support session:
  when it passes, refuse `set` and `reset` of `assistant` / `voice.keep_recordings` there with `FORBIDDEN`, for this one key and nothing else, with a decision line. Then in the browser: two people one after another in the same tab (does the second see one row of the first, also when his list fails to load?); answers that arrive after leaving the page or signing out; recordings in the device copy (IndexedDB), the address, the title or the console;
  an answer with a hostile or senseless `lang`, date or id; the same recording removed in two tabs; the switch pressed ten times fast; the feature or the right taken away while the page is open (the next call is refused: said in words, no loop of requests).

## Interfaces

- No change of a name, a code or a limit of the earlier steps unless an attack needs it; then say so in the report, because TAS3S10 documents them and TAS7 calls them.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S08: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/voice packages/runtime/test/assistant packages/server/test/adapters`, the same voice folder once with `ERP_VOICE_FUZZ=1`, `node autobuild/steps/tas3-checks.mjs browser` when you changed the page, and once `pnpm kpi:k1 --gate` to its end (about 6 minutes since main was merged, in the background, with its seconds).
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S08 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S08.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S08.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- the report has a table: attack, what happened before, what was changed, the test that holds it now; every group above has rows, the ones that held too
- `pnpm test packages/server/test/voice` passes with the seven named files, also with `ERP_VOICE_FUZZ=1`; no existing test was loosened
- `apps/client/test/voice-settings-harden.test.tsx` passes; a support session cannot switch keeping on
- `pnpm kpi:k1 --gate` exits 0 with 0 leaks and everything covered; the report has the line `K1: 0 leaks in <n> s (240 s: met | not met)`. Over 240 s it does not stop the step; a leak, a failed case or something uncovered does; `node tools/checks/findings.mjs --closed TAS3S08` and `--schema` exit 0
- the whole folder packages/server/test/voice takes at most 20 seconds from its first test to its last in the normal suite (it is part of every `pnpm verify`): share one seeded workspace per file, put long rounds behind `ERP_VOICE_FUZZ`, repair what is slow, whichever step wrote it
- the report has the line `Verify: exit 0 in <n> s`

The track session follows `autobuild/SPEC.md`, "Independent review", before it runs this step's gate.

## For the reviewer

You are the one independent review of what this track changes about who may see and hear what (`autobuild/COORDINATION.md` section 13, point 1). You saw none of the work. Read the whole track, not only this step's diff: migration 4620 and its grants, `voice/recordings.ts`, `voice/transcribe.ts`,
the four procedures, the sweep, the restore hook, the exception in the staff export, and the amount in `ai-limit.ts`, which uses the counters of the sign-in. The questions: can anybody but the speaker, with any input, learn that a recording exists, hear it or keep it alive; does the statement on the shared counters let one caller
read, block or raise a counter that is not its own (lock, key, other tenant, sign-in codes); does anything heard or said stay where the setting is off; can anybody but the workspace itself switch keeping on, and does the page promise only what the server holds. Repair with a test for each finding and name its severity.
If `autobuild/plan.json` names `opus` as the reviewer of TAS3S08, add this row at the end of `autobuild/FABLE_OWED.md`, with the commits (this brief allows that file):
`| TAS3 | TAS3S08 (review) | independent review of the new tenant table, the speaker-only rule and the amount on the shared sign-in counters (tenant isolation, permissions), done on Opus at high | <commits> |`
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed product code**, with `bash .tmp/tas3/verify.sh TAS3S08` as under "Commands" (about 30 minutes); the gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4.
A second implementation of something the repository has is a MUST.

## Out of scope

- New features; the assistant's own walls (TAS1, TAS8); documents (TAS3S10)
