STATUS: DONE

Verify: exit 0 in 2277 s

## Done when

1. **`pnpm test packages/runtime` passes, `recorder.test.ts` proves each line.** `Test Files 54 passed (54)`, `Tests 955 passed (955)`. `packages/runtime/test/assistant/recorder.test.ts` alone: 34 passed. It covers WebM and MP4, each of the six error codes, 120 s (not at 119.999 s), 1,400,000 bytes (not at 1,399,999), two stops, and `track.stop()` with no listener left, checked in the same call before anything is awaited, for: stop, cancel, 120 s, bytes, an error of the recorder, `pagehide`, a track that ends by itself (before and after the recorder), a recorder that stops by itself, a `stop()` of the recorder that throws, a start that fails, and tracks that arrive after the page was left. To see whether the tests notice faults, 15 lines of `recorder.ts` were removed or broken one at a time; the tests failed for all 15.
2. **`pnpm test packages/server/test/security/F-07-headers.test.ts` passes.** 4 passed: the client's new values, the admin's old ones, the new portal case, the API case unchanged. The admin's and the portal's `vercel.json` are not changed.
3. **`node tools/checks/deploy-config.mjs`**: exit 0, `deploy-config ok: the three vercel.json files and their builds are complete`. **`pnpm check:selftest`**: exit 0 in 40.7 s, `selftest ok: 193 fixtures of 37 checks`.
4. **`node autobuild/steps/tas3-checks.mjs shell 500`**, exit 0 both times. This step adds nothing (1 byte less).
   - before: `first load: main 9ea694e61 321483, now 321507, 24 more (allowed 500)` (the brief says 14)
   - at the end: `first load: main 9ea694e61 321483, now 321506, 23 more (allowed 500)`
   - `getUserMedia` is in no file of the client's build: nothing calls `loadRecorder` yet, so the recorder is in none.
5. **Decision line**: first line `- TAS3S06:` in `docs/DECISIONS.md`. The verify line is above.

`node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each (37.9 s, 5.6 s, 102.1 s).

Also tried once, by a scratch script that is not kept: `recorder.ts` in the real Chromium with its fake microphone, on a page of 127.0.0.1 with the client's headers from `vercel.json`. 2.3 s gave 7,610 bytes of `audio/webm`, the track was `ended` right after the call of `stop()`, the sound played from a `blob:` address under the new policy, and `pagehide` gave null with the track ended. Safari and Firefox were not tried.

Rule 14: npm registry searched for "microphone recorder" and "MediaRecorder wrapper". Nothing used: the hits are for one framework (`react-media-recorder`, `ngx-mic-recorder`, `@molecule/app-audio-recorder-*`), bring an encoder or worker (`mp3-mediarecorder`, `opus-media-recorder`, `extendable-media-recorder`), or come with a playback hook and waveforms (`@antiphony/capture-kit`). Judged by their names and descriptions, not by their code.

Deviations:

- **Older fixtures of `deploy-config`:** the brief names the client copies only. The six older fixtures had no portal, and most lacked the headers or the `git` setting, so they failed for two to four reasons. All three files in them are now the real ones plus the one violation, and each fixture fails for its own reason alone (`main-deploys-itself` has it in client and admin, as before). No `expect.txt`, rule or fixture was removed or loosened.
- **One rule more in `deploy-config`:** both policy headers must be sent by one rule only, the one for `/(.*)`. A second rule could open the microphone on some paths unseen.
- **One limit more in the recorder:** when the browser does not hand over the last part within 5 s of the end, the result is `failed`, so `stop()` never waits for ever. The microphone is free before that.
- **Where the brief was open** (lines in `docs/DECISIONS.md`): a start whose page is left during the question is refused with `failed`; `stop()` after `cancel` or `pagehide` is `empty`; a microphone held by another program is `failed`; a track that ends by itself keeps the sound.

Skipped: none.
