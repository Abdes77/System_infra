# TAS3S08 review: the independent review of track TAS3

Reviewed on Fable at high, as `autobuild/plan.json` names it, so no row was added to `autobuild/FABLE_OWED.md`. I saw none of the work. I read the whole track, not only this step's diff.

Three problems found and repaired, each with a test that fails without the repair. Nothing found is open at high.

Verify: exit 0 in 2182 s
K1: 0 leaks in 286 s (240 s: not met)

## Problems found

| # | Severity | Problem | Repair | Test |
| --- | --- | --- | --- | --- |
| 1 | medium (F-TAS3-4) | **Memory was not bounded.** The parser reads up to 200 ID3 tags at the start of a file of any kind (WebM, OGG, MP4, MP3, WAV) and unpacks each with an allowance of its own. A file of 90 KB with 60 tags held about 150 MB for 0.84 s in `readSound`. The repair of F-TAS3-3 hid only the tags inside a WAV. The builder's case "MP3: 800 tags" proved nothing: above 200 tags `file-type` names no kind, so the parser never read that file. A refused sound costs the caller nothing, so the call can be repeated. | `packages/server/src/voice/sound.ts`: `TurnBlob` counts the heads of ID3 tags the parser reads and ends the file at the third (`sound_kind`). One tag or two are read as before. | `harden-sound.test.ts`, "60 packed tags before a sound of any kind" (all six recorded sounds, and with room between the tags) and "a file that starts with one tag or two". Without the repair: 60 tags unpacked. |
| 2 | medium (F-TAS3-5) | **A WAV with two format chunks counted as one second.** Its length was counted at the rate of the last `fmt ` chunk the parser met, while a player takes the one before the sound. Honest format, lying `fact`, 1.4 MB of sound, then a second format of 192 kHz, eight channels, 32 bits: 175 seconds counted as 1. `unmeasuredSeconds` trusts a WAV's count, so for a call cancelled before the answer this reopened F-TAS3-2 for WAV. | `sound.ts`: a WAV whose parser meets a second `fmt ` chunk is `sound_kind`, before anything is counted or sent. | `harden-sound.test.ts`, "a WAV with a second format is refused" (four orders). Without the repair: `audio/wav 1`. |
| 3 | low | **A call given up after the provider answered was still kept.** The builder's case covered a call given up while the provider answers. Given up a moment later, while the sound is stored, the recording was stored whole and listed, though nobody was told `kept`. Only the speaker could see it. | `recordings.ts`, `transcribe.ts`: `keepRecording` gets the request's signal and asks it before each commit and around the write. The code in the log line is `given_up`. A row written before that stays `uploading`, is in nobody's list and goes with the sweep. | `harden-timing.test.ts`, "given up after the provider answered, while the sound is stored". Without the repair the answer says `kept: true`. |

Also changed:

- `docs/security/findings.json` and `findings.lock.json`: F-TAS3-4 and F-TAS3-5, closed by TAS3S08; `docs/BUILD_REPORT.md` rewritten by `findings.mjs --report --write` (47 findings, 39 closed by a test).
- `docs/DECISIONS.md`: three lines `- TAS3S08 (review): …` at the end.

Not changed: no frozen contract file, no file copied from elsewhere, nothing outside the track's files but those documents.

## The reviewer's questions

- **Can anybody but the speaker learn that a recording exists, hear it or keep it alive?** No way found.
  - `voice.recordingList` and `recordingRemove` name `tenant_id` and the caller's `user_id` in every statement; a colleague's id, another tenant's id and a file id all answer `NOT_FOUND`.
  - No procedure reads the bytes. Every other reader of `tenant.file_objects` or of the object store names its own kind (`attachment`, `logo`, `print_output`, `intake_file`) or needs the id in the caller's own pending list (website chat). None reaches kind `voice_recording`.
  - Support session and preview are refused before the input is read; the public API and the portal have no path.
  - Nothing updates `expires_at`. The device copy in IndexedDB stores record queries only.
  - Administrators see the audit rows (who, when, kept or removed; the detail is the id alone), by the brief's decision.
- **The shared counters.** The key is `voice-seconds:<tenant id>:<user id>:<UTC day>`, built on the server from the session; no input reaches it. Sign-in keys carry `|<path>`, `otp-email:` or `password-email:`, so none can equal it. The lock is taken on the hash of the caller's own key and ends with the statement. The read inside the statement answers that one row. A refused call adds nothing (ten at once fill the day to the second).
- **Does anything heard or said stay where the setting is off?** No. The setting is read after the provider answered, in a reader made for that request. `harden-traces` and `nothing-kept` search tables, audit, events, usage, output and error reports.
- **Can anybody but the workspace switch keeping on?** `settings.module.set` and `reset` are the only writers of `tenant.module_settings` besides the restore hook, which sets it off. The lookup of module and key is exact, so no other spelling passes the new refusal. Staff presets are closed by the setting's scope.
- **Does the page promise only what the server holds?** Yes, with one gap in what it leaves unsaid: see the second line below.

## Checks run

- Step tests: `pnpm test packages/server/test/voice packages/runtime/test/assistant packages/server/test/adapters` passed; with `ERP_VOICE_FUZZ=1` and `packages/server-admin/test/export-delete`: 47 files, 1,044 passed, 1 skipped.
- `apps/client/test/voice-settings.test.tsx` and `voice-settings-harden.test.tsx` passed.
- The voice folder took 18.3, 18.2 and 18.4 s in three runs of the final code (limit 20 s). **The margin stays thin.** The new cases cost about 0.3 s.
- `node tools/checks/findings.mjs --closed TAS3S08`, `--schema`, `--report`: exit 0.
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: exit 0.
- `pnpm kpi:k1 --gate`: exit 0, 3,035 cases, 0 failed, 107 of 107 tables, 254 of 254 procedures, 55 of 55 jobs.
- Full `pnpm verify`, twice, because product code changed. The first run failed after 2,379 s on one case that has nothing to do with the track (below). The second passed: 1,922 files, 78,112 tests, exit 0 in 2,182 s. Its log is `.tmp/tas3/verify-TAS3S08.log`; nothing was edited after it.

## For the chain session

- **A test of another track is near its limit.** `packages/server/test/csv/legal-entity.test.ts`, "reads the cells as the import in the request does" (T14FS04), timed out at 5,000 ms in the first full verify. Alone it takes 3.0 s and passes; it passed in the second full run. Not changed here.
- Platform staff also see the rows `voice.recording.*` (their own `audit.list`, and a support session with the right), while the page and the help text name administrators only. The builder reported the same. Main's audit code was not to be changed.
- For TAS3S10 and TAS7: no name or code was added. New reasons for `sound_kind`: a file that starts with more than two ID3 tags, and a WAV with a second format chunk. New code in the log line `voice.keep_failed`: `given_up`.
- Still possible, by the builder's choice: compressed sound packed tighter than 32 kbit/s passes by about five times its counted seconds when every call is cancelled.
- A person cannot remove their own recordings while the feature `assistant.voice` is off; they end with the sweep after 30 days (SPEC, "Screens").
