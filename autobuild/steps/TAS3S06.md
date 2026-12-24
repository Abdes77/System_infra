# TAS3S06 · The browser may listen and play, and the recorder without a look

## Outcome

The client app's own pages may ask for the microphone and play a sound made in the page; the admin app and the portal still may not. A small file without any look records at most two minutes and lets go of the microphone at
once when it ends. It is loaded only when used, so the start of the app stays as small as it is. Nothing shows a microphone yet (TAS7).

## Read

- autobuild/SPEC.md: Q46.78
- apps/client/vercel.json, apps/admin/vercel.json, apps/portal/vercel.json (headers); packages/server/test/security/F-07-headers.test.ts
- tools/checks/deploy-config.mjs, tools/checks/fixtures/deploy-config/*/ (each holds copies of the three files and an `expect.txt`), tools/checks/selftest.mjs
- packages/runtime/src/index.ts, packages/runtime/package.json; packages/runtime/test/device/boot.test.tsx (test style)

## Owns

- the two header values of apps/client/vercel.json; the header test; deploy-config.mjs and its fixtures
- packages/runtime/src/assistant/recorder.ts, one export in packages/runtime/src/index.ts, packages/runtime/test/assistant/recorder.test.ts

## Interfaces

- **Headers of the client only:** `Permissions-Policy: camera=(), microphone=(self), geolocation=()`; in the Content-Security-Policy add `media-src 'self' blob:` and change nothing else.
- **Header test:** the expected values become per app; the client's are the new ones, the admin's stay byte for byte. Keep the titles of the existing cases; add one that the portal still has `microphone=()` and no `media-src`.
- **deploy-config:** add the rule: client `microphone=(self)` and exactly `media-src 'self' blob:`; admin and portal `microphone=()` and no `media-src`; the camera closed everywhere. Bring the client copies in the existing fixtures up to date, so that each still fails for its own reason only, and add
  the fixtures `client-microphone-shut` and `admin-microphone-open` with their `expect.txt`. No rule or fixture is removed or loosened.
- **recorder.ts**, plain browser code, no React, no text for people:
  `startRecording(): Promise<Recording>`; `Recording = { stop(): Promise<Recorded>; cancel(): void; ended: Promise<Recorded | null> }`; `Recorded = { bytes: Uint8Array; contentType: string; seconds: number }`; `RecorderError` with `code` `unsupported`, `denied`, `no_microphone`, `busy`, `empty` or `failed`.
  - `getUserMedia({ audio: true })`; type `audio/webm;codecs=opus`, else `audio/mp4`, by `MediaRecorder.isTypeSupported`, else `unsupported`; `audioBitsPerSecond: 32000`; data every second.
  - It ends by itself at 120 seconds, and when the parts reach 1,400,000 bytes (a browser that ignores the bit rate would pass the server's limit of 1,500,000). `ended` gives the result then too; `stop()` afterwards gives the same.
  - Every end (stop, cancel, the limits, an error, `pagehide`, a track that ends by itself) stops all tracks and removes the listeners before anything else is awaited. `pagehide` and `cancel` drop the sound: `ended` is null. Leaving while the permission question is open stops the tracks that arrive later.
  - A second start while one runs is `busy`. `contentType` is the recorder's own without its parameters.
- **Loading:** `export const loadRecorder = () => import('./assistant/recorder.ts')` and the types in packages/runtime/src/index.ts; nothing else there imports it. Tracks TAS1 and TAS9 add files to the same folder: make no index file in it.
- Builder rule 14: look first for a kept, small package that already does this (one short search, line `Rule 14:` in the report); a wrapper of these few browser calls that brings a look, a worker or an encoder does not fit.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S06: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/runtime/test/assistant packages/server/test/security/F-07-headers.test.ts`, `pnpm test packages/runtime`, `pnpm check:selftest` (the acceptance stops it at 60 s, 49 s today: keep the two new fixtures small), `node autobuild/steps/tas3-checks.mjs shell 500` (builds main's client at the merge base and yours, prints both).
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S06 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S06.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S06.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `pnpm test packages/runtime` passes; `recorder.test.ts` with a fake `MediaRecorder`, fake media devices and fake timers proves each line above: both types, each error code, 120 s, the byte limit, and `track.stop()` called for every way it can end
- `pnpm test packages/server/test/security/F-07-headers.test.ts` passes with the client's new values and the admin's old ones
- `node tools/checks/deploy-config.mjs` exits 0; `pnpm check:selftest` exits 0 in under 60 s; its seconds stand in the report
- `node autobuild/steps/tas3-checks.mjs shell 500` exits 0: the whole track adds at most 500 bytes to main's first load at the merge base (14 before this step; the page of TAS3S06b needs about 250 of them, so stay under 150 here); run it before you start and at the end and give both lines; `recorder` in a file of its own or in none
- one decision line says why the header test's expected values changed; the report has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. Two things: the headers (only the client changed, the check would catch a wrong app, no fixture was loosened) and the races of the recorder: stop during start, leaving during the permission question, two stops, a track that ends by itself. The microphone must be free after each.
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S06` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- A button, a hook, a text, sending the sound to the server or playing the answer (TAS7); the camera (photos come from a file picker)
