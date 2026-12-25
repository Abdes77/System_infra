No changes needed.

No product code, test or document was changed, so the full `pnpm verify` was not run again (brief, "For the reviewer"); the builder's log ends with `VERIFY-END exit 0 in 2277 s`. No frozen contract file was changed by the step, and no file was copied from elsewhere.

## Headers

- Only `apps/client/vercel.json` changed: `microphone=(self)` and `media-src 'self' blob:`, nothing else in either value. The admin's and the portal's files have no diff.
- The header test keeps its old titles, holds the admin to the old values and has the new portal case.
- `deploy-config`, run on scratch copies with one fault each, refused all seven: portal `microphone=(self)`, client `microphone=*`, client `camera=(self)`, admin with `media-src`, client without `media-src`, client `media-src` with `data:` added, and a second rule that opens the microphone on one path of the admin. The clean copy passed.
- Fixtures: no older `expect.txt` changed and none was removed. Compared with the real files, each of the ten differs only by its own violation (and line breaks), and prints only its own reason; `main-deploys-itself` has it in client and admin.

## Recorder

- Read for the races of the brief: stop during start (no handle exists before the start is done), leaving during the question, two stops, a track that ends by itself, `cancel` while the last part is awaited or read, an error after the end, a new start while an old answer is still open. In each the tracks are stopped in the same call and the first outcome stays.
- Run by a scratch script (not kept) in the real Chromium with its fake microphone and the client's headers. The track was `ended` in every case:
  - stop at once: `empty`, the same for a second stop and for `ended`
  - two stops: the second gave 4,396 bytes of `audio/webm`, 1.5 s
  - cancel: `ended` null, `stop()` after it `empty`
  - a track that ends by itself: the sound until then
  - the page left during the question: `failed`, the late track stopped, the next start free; a second start during the question `busy`
- It fits the server's `readSound`: the types `audio/webm` and `audio/mp4`, 1,400,000 below 1,500,000 bytes, 120 s with the server's 1 s of grace.
- No second implementation exists: nothing else in the repository uses `getUserMedia` or `MediaRecorder`.
- Not tried by me either: Safari and Firefox.

## Known, left as it is

- Minor: the rule "sent by one rule only" of `deploy-config` works (tried above) but has no fixture of its own. The brief names two fixtures and asks to keep them few for the 60 s limit.

## Commands

- `pnpm test packages/runtime/test/assistant packages/server/test/security/F-07-headers.test.ts`: 38 passed
- `pnpm test packages/runtime`: 54 files, 955 tests passed
- `node tools/checks/deploy-config.mjs`: exit 0
- `pnpm check:selftest`: `selftest ok: 193 fixtures of 37 checks`, 49.9 s (limit 60 s)
- `node autobuild/steps/tas3-checks.mjs shell 500`: `first load: main 9ea694e61 321483, now 321508, 25 more (allowed 500)`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (0.8 s, 7.1 s, 106.8 s)
