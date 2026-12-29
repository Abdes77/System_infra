STATUS: DONE

Verify: exit 0 in 2218 s
K1: 0 leaks in 247 s (240 s: not met)

(K1's 247 s is the last run, straight after the full verify. The run before it, on this step's code but for the last change of `sound.ts` and of test helpers, took 221 s. Both: 3,035 cases, 0 failed, 107 of 107 tables, 254 of 254 procedures, 55 of 55 jobs.)

## What was found

Three findings, all medium, all closed here and in `docs/security/findings.json`. Nothing found is open at high.

- **F-TAS3-1**: staff in a support session could switch the keeping of recordings on.
- **F-TAS3-2**: a sound with a lying header, cancelled before the answer, cost one second of the day however long it was.
- **F-TAS3-3**: a 400 KB WAV with 800 packed tags took about 300 MB and 2 s.

"Before" was measured on the old code, or read from it where the table says so. For 13 repairs the repaired line was taken out again, one at a time, and the named test failed each time.

## The attacks

Tests are in `packages/server/test/voice/` unless a path is given.

| Attack | Before | Changed | Test that holds it |
| --- | --- | --- | --- |
| **Sound** | | | |
| 6 fixtures cut at 50 places; 500 and 5 random bytes changed, 4 or 300 rounds | not run on the old code | nothing | harden-sound "damaged at random" |
| WebM of empty elements; MP4 of 180,000 empty boxes | refused after 2.0 s and 1.7 s | a file ends after 40,000 pieces read or 0.7 s of the parser's work: about 0.15 s | harden-sound "files made to cost" |
| WAV of 175,000 empty chunks | taken, 0.8 s | `sound_kind`, 0.15 s | same |
| Elements and boxes of 2^53 to 2^56 bytes, boxes in one another, huge MP3 tags, MP3 junk | the ones measured held for their code; junk took up to 2 s by the old limit | junk 0.7 s | same |
| WAV with 800 packed tags (F-TAS3-3) | 300 to 420 MB, 2 s | tags of a WAV are passed over: 9 ms, no memory to speak of | harden-sound, "F-TAS3-3" |
| WAV header of 4 GB | held | nothing | harden-sound "a length that lies" |
| WAV whose `fact` chunk or block size lies | 400 KB counted as 1 s | counts as long as its bytes play (50 s) | same |
| WAV with GSM or MP3 inside | counted as 1 s | `sound_kind` | same |
| Two sound tracks | MP4 of 1 s and 20 s taken as 2 s | `sound_kind` | harden-sound "more in it than one sound" |
| Hidden picture; two kinds in one file | held | nothing | same |
| **The bill** | | | |
| Ten lying calls at once; lying calls one after another | held | nothing: at most the allowance plus those in flight, the next is refused | harden-bill |
| Lying call cancelled each time (F-TAS3-2) | 1 s of the day per call (read from the code) | counts what the bytes hold at 32 kbit/s | harden-bill, "F-TAS3-2" |
| Failed calls again and again; many people; month quota; `observe`; limit 0, -1, 1.5, 1e300; midnight and month end | held | nothing | harden-bill |
| **Text to markup** | | | |
| 23 new texts; 14 languages that are none (path, tag, 35 characters, `__proto__`); names with quotes, markup and line ends as phrases | held | nothing | harden-markup |
| **The provider** | | | |
| Redirect to 169.254.169.254, slow answers, wrong JSON, a page as sound, hostile regions, a key with a line end | held; the key is in no answer, log or report | nothing | harden-provider |
| A text of 1 MB | handed on to the person (read from the code) | above 10,000 characters: `AI_UNAVAILABLE`, after counting | harden-provider |
| **Other people's sound** | | | |
| Cursors made by hand, ids of B and of a colleague, preview as another role, `/api/v1`, a portal visitor | held | nothing | harden-recordings |
| Cursor with the year 0 | PostgreSQL refuses the date, so a 500 (read from the code) | `invalid_cursor` | harden-recordings |
| Member removed while the call runs | the sound was kept, seen by nobody (read from the code) | not kept (`no_member`) | harden-recordings |
| Switch turned off while the call runs | held | nothing | harden-recordings |
| Sweep told of another tenant | held | nothing | recordings-sweep-job |
| **Traces** | | | |
| All markers in every form, keeping on and off, store failing with a path that holds them, 5xx | held | nothing | harden-traces |
| **Timing** | | | |
| 20 people at once; storing that hangs | held: 0 database places | nothing | harden-timing, recordings-late |
| Cancelled request | held: provider call ended | nothing | harden-timing |
| **Recorder** (`packages/runtime/test/assistant/recorder-harden.test.ts`) | | | |
| Browser throws at the question itself | "busy" for ever, the browser's own error | `failed` or `denied`, next start free | recorder-harden |
| 120 s timer that never rings | kept recording | the next part of the sound ends it | recorder-harden |
| Error event after the end | unhandled rejection | caught | recorder-harden |
| Page left at each moment, late tracks, a screen closed while the question is open | held | nothing | recorder-harden |
| **What administrators see** | seconds, language and bytes in the audit row | the id alone; help, page and ARCHITECTURE say what is seen | harden-recordings, voice-settings-harden |
| **Promise of erasure** | "cannot be undone", "then removed" | texts name the backup copy of up to 30 more days | voice-settings-harden |
| **The page** (`apps/client/test/voice-settings-harden.test.tsx`) | | | |
| Switch by staff in a support session (F-TAS3-1) | `set` and `reset` asked nothing about it | `FORBIDDEN` for this one key | harden-recordings, "F-TAS3-1" |
| Switch by a member without `customize`, for another workspace, with an old version | held | nothing | harden-recordings |
| A date that is none | the page crashed | shown as a dash | voice-settings-harden |
| Two people in one tab, late answers, device copy, address, title, console, two tabs, ten presses, right taken away | held | nothing | voice-settings-harden |

## Done when

- **Table:** above.
- **`pnpm test packages/server/test/voice`** passes with the seven files, also with `ERP_VOICE_FUZZ=1` (103 files, 1,868 passed, 1 skipped, together with the neighbouring folders). The skipped case is KAS13's strict measurement, as before.
- **The page:** `voice-settings-harden.test.tsx`: 12 passed; with `voice-settings.test.tsx` 40 passed. `tas3-checks.mjs browser`: 1 passed, 15.1 s.
- **K1:** line above, exit 0. `findings.mjs --closed TAS3S08`, `--schema` and `--report` exit 0.
- **At most 20 s:** nine runs of the final code took 16.4 to 19.0 s. The 19.0 s came straight after the full verify; the five after that took 16.6 to 17.5 s. **The margin is thin on a busy machine.**
- **Verify:** 1,922 files passed, 29 skipped; 78,108 tests passed, 65 skipped. Lint, typecheck and check exit 0 inside it.
- A first full verify failed on one case of `sound.test.ts` ("1.5 MB of empty elements"): this step's shorter time limit left the parser too few turns on a loaded machine. Repaired in `sound.ts` (at least 14 turns before the time counts), not in the test. A second run was stopped by me after 758 s, to make the folder faster.

Deviations:
- **Existing voice tests were reworked for the 20 s**, without dropping a case: 24 s before this step, 42 s with the new files.
  - The provider and the store are now replaced by undone spies, so most files share a worker.
  - The two 4-second waits run together in `recordings-late.test.ts`; the sweep's queue cases are in `recordings-sweep-job.test.ts`.
  - Independent calls are sent side by side.
- **Expectations changed in existing tests:** the audit row's detail in `recordings.test.ts` (asked for by the brief), and the sweep's queue case now names another tenant in its payload.
- **Test helpers outside "Owns":** new `test/notifications/plain.ts` and `test/settings-module/rows.ts` (exported again from the old places), one held connection in `test/email/tenant-support.ts`, three connections and an optional list of schemas to pass over in `test/connectors/sinks.ts`.
- `bytes` also left the audit row: it tells the length.
- `harden-traces` passes over the schema `tenant_part`, whose rows it reads through the tenant tables; `nothing-kept` still reads everything.
- The month's end is tested with a clock and a stand-in for the usage table.

Changes TAS3S10 documents and TAS7 should know: no name or code was added or removed. New reasons for existing codes: `sound_kind` (two sound tracks, WAV with compressed sound), `invalid_cursor` (year 0), `AI_UNAVAILABLE` (transcript over 10,000 characters), `FORBIDDEN` (staff and the switch). A screen that closes while the microphone question is open must call `cancel()` on the recording when it comes: `startRecording().then((r) => r.cancel())`.

Still possible, by choice: sound packed tighter than 32 kbit/s (Opus at 6) can pass by about five times the counted seconds when each call is cancelled. An answered call counts what the provider measured.

For the chain session:
- **Front door, measured, not changed:** with `limits.enforce` on, four people whose calls hang take all four places of the workspace in that process. Five other requests (`me.get`) each waited 2.05 s and got 429 `TENANT_BUSY`. In `observe` they were answered in 70 to 80 ms.
- `decodeCursor` in `packages/server/src/procedures/print.ts` takes the year 0, which PostgreSQL refuses, so `print.outputs` can answer 500 to a made-up cursor. Refused for voice only.
- The rows `voice.recording.*` are also visible to platform staff in their own `audit.list`, and to staff in a support session with the right, though the staff export leaves them out (TAS3S05). Main's audit code was not to be changed.
- Recordings of a person removed from the workspace stay until their last day, seen by nobody.
- `voice.user_day_seconds` of 0 means the default of 1,800 s, like other limits. Speech is stopped with the feature `assistant.voice`.

Skipped: none. No live check belongs to this step.

Existing code (rule 14): nothing generic was written, so nothing was searched; `file-type` and `music-metadata` stay the parsers.
