# Camera for apps/client: security reading for TIP10 (Q48.1004)

Read on 24 December 2026, tree at b069e2035. No test, server or browser was run and no repository file was changed.
Marks: **[code]** read in the code. **[spec]** read in the source of the W3C specifications or of MDN's compatibility data on GitHub. **[test]** to be proven by a test, which is described. Nothing below is called a fault; where a text and the code differ, both are given.

## 0. Short answer

- One value changes: `apps/client/vercel.json:49`, `camera=()` to `camera=(self)`. Admin and portal stay. CSP needs no change for the camera.
- The shipped apps contain no frame at all, and the client's CSP allows no frame of another origin. So nothing gets the camera today that is not our own page. **What would get it later: a same-origin frame, and a `srcdoc` frame without `sandbox`. A `sandbox` frame without `allow-same-origin` does not, even with `allow="camera"`.**
- `camera=(self)` reaches the whole client origin, not one page: this is one page app, so no per-path rule can narrow it.
- The header is enforced by Chromium browsers only. Safari and Firefox do not implement it [spec]. There, only the component's own behaviour, the CSP and the browser's question protect the person.
- Track TAS3 changes the same line, the same test and the same check on an unmerged branch, and its check demands `camera=()` in all three apps.

## 1. Where the two headers are set, and what pins them

### Set

| Place | What | Note |
| --- | --- | --- |
| `apps/client/vercel.json:25-50` | `/(.*)`: CSP line 29, Permissions-Policy line 49 | the one line to change |
| `apps/admin/vercel.json:29,49` | same two values as the client | stays |
| `apps/portal/vercel.json:29,49` | same two values; `Referrer-Policy: no-referrer`, `X-Robots-Tag` | stays |
| `apps/worker` | no `vercel.json`, serves no page | nothing |
| `packages/server/src/middleware/common.ts:36-53`, used in `server/src/app.ts:218`, `server/src/portal/app.ts:92,136` | API answers: nosniff, DENY, no-referrer. No CSP, no Permissions-Policy | on the host, `/(.*)` also covers `/api/*` by its pattern |
| `packages/server-admin/src/app.ts:204-206,272` | the same for the staff API | nothing to do |
| `packages/print/src/html/build.ts:45` | CSP `<meta>` inside printed documents: `default-src 'none'` | no script; pinned by `packages/print/test/html.test.ts:24,91` and the snapshot |
| `tools/kpi/sites/lib.mjs:238` | headers of the measuring server for tenant websites | not an app |
| `tools/dev/vite-app.mjs:13-21` (dev and e2e), `tools/build/preview-client.mjs:24-33` (preview and pwa suite) | **neither header is sent** | the spec's "the local servers have headers of their own" does not match the code |

[code] for all rows. `tools/build/functions.mjs:15` leaves headers to `vercel.json` alone.

Consequence [code]: no browser suite runs under the hosted headers. The camera would work locally with either value, so a green `pnpm test:e2e` says nothing about the header. A test must take the real values from `apps/client/vercel.json` and put them on the document itself.

### Pinned or checked

| Place | Pins | Change |
| --- | --- | --- |
| `packages/server/test/security/F-07-headers.test.ts:10-19,26-36` | exact six values, one shared table for client **and** admin; the portal is not in it | split per app; admin's old values unchanged; add the portal |
| `tools/checks/deploy-config.mjs` | on main it looks at **neither** header | extend |
| `tools/checks/fixtures/deploy-config/*` | client copies with line `camera=()`: `admin-no-cron:46`, `portal-no-robots:49`, `portal-with-cron:49` | bring to the new value, so that each still fails for its own reason only; `selftest.mjs:42-49` only wants the expected text among the output |
| `tools/build/test/functions.test.ts` ("applies every headers entry ... exactly once") | reads the real file; no literal | passes unchanged, to be confirmed by running it |
| `tools/test/count-baseline.json:90260-90272` | titles of the F-07 cases | keep the titles: a renamed test counts as lost |
| `docs/security/findings.json:74-75` | text of F-07 names `camera=()` "with exactly the values above" | see below |
| `docs/security/findings.lock.json:42` | the same `fix`; `findings.mjs:3-4` wants both equal | do not edit one alone |
| `docs/THREAT_MODEL.md:117` | row "Headers", proof F-07, F-08 | add a row for the camera, with a test path as proof |
| `docs/ARCHITECTURE.md:3760-3767` | hosting paragraph, no header values | one sentence |

**Frozen contracts:** none is touched [code]. `tools/checks/frozen.mjs` freezes `packages/*/test/contract/**` and `docs/contracts/*.md`; no file there names these headers or `vercel.json`. So no `pnpm contract:record`.
**Record line:** an ordinary line in `docs/DECISIONS.md`: the expected value of a security test changed, why, client only. F-07 in the findings files is a closed historical text; TAS3 left it and wrote a decision line. Do the same.
**Review:** the spec's own step table asks for a review "as a change of security headers"; the reviewer must not have seen the work.

### Collision with TAS3 (origin/claude/final-build-tas3, taken over on -tas3-e on 24 December) [code, on that branch]

- Same line becomes `camera=(), microphone=(self), geolocation=()`; the client's CSP gains `media-src 'self' blob:`.
- Its `deploy-config.mjs` has `checkDevices` with `allowed = { camera: '()', ... }` for all three apps, and wants each of the two headers sent by one rule only.
- F-07 is already split per app there, with a portal case. Eight client fixtures change and two new ones are added (`client-microphone-shut`, `admin-microphone-open`).
- Whoever lands second must end with `camera=(self), microphone=(self), geolocation=()`. "Microphone stays as it is" in Q48.1004 means: as `main` has it at that moment. A merge that takes one side whole closes the other's device.
- Least work: build S04 in TAS3's shape (a table device by app, a rule "sent by one rule only"), or do S04 after TAS3 has landed.

### What the extended check must refuse (one fault each; two or three as fixtures, the rest tried on scratch copies)

client `camera=()`; client `camera=*`; client `camera=(self "https://x.example")`; admin or portal `camera=(self)`; the `camera` part missing; `camera` named twice; a second header rule for another path; geolocation opened. `*` and a second origin matter: they are what would let a foreign frame have the camera.

## 2. Frames and code that is not ours

### What exists [code]

Searched `apps/*/src`, `apps/*/server`, `packages/*/src`, `templates` for iframe, srcdoc, object, embed, innerHTML, dangerouslySetInnerHTML, script elements, window.open.

| Place | Finding | Camera? |
| --- | --- | --- |
| `apps/client`, `packages/runtime`, `blocks`, `ui` | no frame, no raw HTML, no foreign script | nothing to give |
| `packages/builder/src/puck/PuckEditor.tsx:134` | the visual editor's frame is switched **off** | if somebody turns it on, it is a same-origin frame and gets the camera |
| `packages/script-sandbox` | tenants' scripts run on Cloudflare or in a Node process, on the server | never in a browser |
| `packages/inbox-widget-client` | code without a look for a customer's own site; no frame of our app | outside our origin |
| `packages/site` | tenants' websites; own policy in design 45 (`docs/design/part-45.md:167`), refuses `srcdoc` and frames | not `apps/client` |
| `packages/runtime/src/print/printPage.ts:205-214`, `blocks/list/CsvTools.tsx:16` | `blob:` addresses, downloads only | not a document of the page |
| `packages/blocks/src/fields/FieldValue.tsx:72` | link in a new tab, `noopener noreferrer`, http(s) only | another top page with its own policy |
| `packages/server/src/routes/files.ts:17-43`, `files-local.ts:102-118` | files served from our origin with nosniff | a file opened as a page is under the header; the CSP goes with it on the host |

### Planned

- Previews of printed documents and e-mails: `<iframe sandbox="" srcdoc>` (`docs/design/part-10.md:134,634-636`; `autobuild/UI_DEFERRED.md:70`). Not built. As written it gets nothing.
- Previews from the outside file store (`docs/HUMAN_TODO.md` 9.T03-2) add a host to `connect-src` and `img-src`, not to frames.

### Rules of the browser [spec: permissions-policy index.bs, "Define an inherited policy for feature in container at origin"; mediacapture: default allowlist of camera is "self"]

| Frame inside the client page, header `camera=(self)` | Camera |
| --- | --- |
| other origin, no `allow` | no |
| other origin, `allow="camera"` or `allow="camera *"` | **no**: the page's own list is asked first. With no header at all it would be yes, so `(self)` is stricter than leaving the header away |
| another workspace's host or `app.<domain>` | no: another origin, though the same site |
| same origin, no `sandbox` | **yes**, unless that document's own header says `camera=()` |
| `srcdoc`, no `sandbox` | **yes**: it has the page's origin |
| `srcdoc` or same origin with `sandbox="allow-scripts allow-same-origin"` | **yes** |
| `sandbox=""` or `sandbox="allow-scripts"`, also with `allow="camera"` | no: opaque origin |

The CSP adds [code]: no `frame-src`, so `default-src 'self'` decides; a frame of another origin, `blob:` or `data:` is refused. Our own pages cannot be framed either (`frame-ancestors 'none'`, DENY). Whether `srcdoc` passes the CSP: see T1; the CSP text itself warns that an injected `srcdoc` runs with the page's origin. It inherits the page's CSP, so an inline script in it is refused by `script-src 'self'`.

What remains: script injected into the client origin could open the camera without a question when the person has allowed it before. Before the change Chromium refused. Guard: `script-src 'self'` without `unsafe-inline`, no raw HTML in the apps. Accept it and write it as a row of the threat model.

### Tests

- **T1 [test] frames, Chromium.** Page fulfilled by `page.route` with the Permissions-Policy value read from `apps/client/vercel.json`, started with a fake camera and the permission granted for **every** origin used (else a refusal proves only a missing permission). In each kind of frame of the table a script calls `getUserMedia({ video: true })`. Expected: top page and same-origin frame get a stream; both other-origin frames, `sandbox="allow-scripts"` and the same with `allow="camera"` get `NotAllowedError`. Positive controls: with `camera=*` the other origin with `allow="camera"` does get it; with `camera=()` the top page does not. Send only this header first, else the CSP stops the frames and the test proves nothing about the policy. Then once with the real CSP: the foreign frame is not loaded.
- **T2 [test] no frame slips in.** A check over `apps/client/src`, `packages/{ui,runtime,blocks,builder}/src`: each `<iframe`, `srcDoc`, `createElement('iframe')`, `allow=` is refused unless it is `sandbox` without `allow-same-origin`. Cheap, and it catches the only real way the camera could reach foreign content. Optional for S04; if left out, the rule goes into `docs/HOWTO.md`.
- **T3 [test] hosted.** After the deploy: the header on `/`, on a deep path and on `/api/health` of the client; admin unchanged. The repository can prove the file, not the host's answer.

## 3. Workers, blob:, dynamic chunks

CSP of the client [code, line 29]: `default-src 'self'; script-src 'self'; ... img-src 'self' data: blob:; ... connect-src 'self'; worker-src 'self'; ... object-src 'none'`.

| A reader may need | Allowed? |
| --- | --- |
| chunk by `import('...')` | yes: files under `/assets/`, own origin. `no-eval` wants a literal name |
| worker as a file: `new Worker(new URL('./x.ts', import.meta.url))` | yes, `worker-src 'self'` |
| worker from `blob:` or `data:` (many packages, and Vite's `?worker&inline`) | **no** |
| `eval`, `new Function` | no. `tools/checks/no-eval.mjs` reads `apps` and `packages` only, **not** the packages of `node_modules` that end up in the build |
| WebAssembly | no: needs `'wasm-unsafe-eval'`, which the spec does not want |
| `.wasm` or script from a CDN (default of some packages) | no: `connect-src` and `script-src 'self'` |
| `video.srcObject = stream`, canvas, `createImageBitmap(file)` | no address is loaded, so no directive applies. `media-src` is not needed |
| picture from the files as `blob:` in `<img>` | yes, `img-src blob:` |
| sound as `data:` or `blob:` (Vite inlines small files as `data:`) | no on main; `blob:` after TAS3. Use Web Audio or a real file |

- **BarcodeDetector is rare** [spec, MDN data]: Chrome on Android, macOS and ChromeOS; in Safari only behind a switch; not in Firefox, nor in Chrome on Windows or Linux. So the package carries every iPhone, and the build machine's Chromium cannot be expected to have the detector: tests of that way need a fake.
- **Service worker** [code]: `apps/client/vite.config.ts:98-121` writes every file of the build, lazy chunks included, into the list, and `sw.ts:59-71` fetches them all at install. The chunk adds nothing to the start of the app, but every installed browser loads it in the background. KIP10's "0 bytes added to the start" holds only in the first sense; state it.
- **Old pages** [code]: the header belongs to the document. A tab that was open before the deploy, or a shell the service worker answers from an old cache (offline, or after 4 s, `sw-navigate.ts:10`), still has `camera=()`. The camera then fails with `NotAllowedError` though nobody refused. The sentence must not claim that the person said no; reloading is one of the ways out.
- **A chunk that cannot be loaded** [code]: an unhandled failed import raises the refresh prompt (`apps/client/src/pwa/chunk-errors.ts`, `api.ts:213`). The reader catches it itself and keeps the field to type in.
- **T4 [test]** Load the built reader chunk in Chromium under the exact CSP and Permissions-Policy of the client, decode one picture of each format, and expect no `securitypolicyviolation` event. A second case with a `blob:` worker must raise one, so that the listener is known to work.
- **T5 [test]** Search the built chunk for `WebAssembly`, `eval(`, `new Function`, `blob:` workers and `https://` addresses of code.

## 4. The portal

No page exists [code]: `apps/portal` holds `server/hosted.ts` and `server/index.ts` only, no `src`, `index.html` or `vite.config.ts`. **It stays `camera=()`.** S04's "both apps" in the spec's table therefore means one change and one test that the other did not change. TPREP4 plans a page `/a` there with photos; `<input type="file" capture>` opens the phone's own camera program and is no `getUserMedia`, so it is not known to need the header. If that page ever uses `CodeReader`, that track opens the header with its own review.

## 5. The component

### The text of a code is foreign data

| Point | Must hold | Why |
| --- | --- | --- |
| length | at most 2,000 characters; a longer one is **refused with a sentence, not cut**. The same for typing: no silent `maxLength` | a cut code is a wrong code; a QR code can hold more than 2,000 |
| characters the database cannot hold | NUL and half surrogates refused | both have caused a 500 here: findings F-29, F-30 |
| other control characters | the caller gets the text **unchanged**; only what is shown and spoken is made safe. U+001D separates fields in GS1 codes, so removing controls changes the meaning | rule belongs into the type's comment |
| direction and invisible characters | shown isolated (`<bdi dir="ltr">`); `\p{Cc}`, `\p{Cf}`, `\p{Bidi_Control}`, U+2028, U+2029 made visible or replaced in the shown text | else `ABC` + U+202E + `321` shows another number than is stored. Patterns to follow: `packages/automations/src/text.ts:25-28`, `packages/knowledge/src/playbooks/document.ts:212` |
| HTML, addresses | text node only; never `href`, `src`, `window.open`, router; no "open" button | Q48.1005 |
| translation | the code goes in as a variable, never as part of a key. `init.ts:71` sets `escapeValue: false`; i18next 27.2.11 has `skipOnVariables: true` by default, so `$t(...)` in a value should stay text | **[test]** with a code `$t(common:save) {{lng}} <b>x</b>` |
| screen reader | one polite `role="status"`, "Code found" and at most about 80 characters of the safe text; the same code in view for seconds is one announcement and one `onCode` | 2,000 characters read aloud lock a person in |
| hand scanner | keys are read in the reader's own field only, never by a listener on the page; Enter there does not submit the form around it | a page-wide listener would also read passwords |
| picture from files | raster types only, limit on bytes and on pixels before decoding; never sent; `blob:` address revoked | very large pictures; "no picture leaves the device" |

**Logs and reports [code].** The browser sends nothing to Sentry: `packages/server/src/middleware/report.ts` runs on the server only. The browser console is written by `blocks/src/Boundary.tsx:151`, `runtime/src/actions.ts:76` (prints the whole action) and `BlockTree.tsx:37`. An error message that reaches the server's reporter is sent as text; `stack.ts:22-59` removes secrets, queries and stack lines, not a code. So: the reader logs nothing, its errors carry a fixed code word and never the text, the name of a camera or the browser's own message (as `RecorderError` of TAS3 does), and an exception thrown by `onCode` is the caller's, after the camera is off. Callers should not put a code into an address: that is for TIP6, TRNT4, TRNT7 and TPREP1.

### What ends the camera

One function `letGo()` stops everything in the same call, before anything is awaited: every track stopped, `srcObject = null`, frame loop, timer and worker ended, listeners removed. Safe to call twice.

| Case | Needed |
| --- | --- |
| close, Escape, unmount, sign-out, page change | effect cleanup calls `letGo` |
| code found (not `continuous`) | `letGo` first, `onCode` after |
| hidden page | `visibilitychange` to hidden **and** `pagehide` (the page may be kept alive in the back cache). No start by itself on return: the button again |
| 60 s | timer **and** a clock comparison in the frame loop: timers of sleeping devices are late. With `continuous` the plan must say from when the 60 s count; proposal: from the last code found, else from opening |
| permission removed, camera unplugged | `ended` on the track; `permissions.query({ name: 'camera' })` only as an extra, inside `try`, as not every browser knows the name |
| **`getUserMedia` answers after closing** | each start has its own token; when the answer comes and the token is no longer the current one, stop its tracks at once and change no state. The same after a hidden page, after 60 s of an open question, and for a refusal that comes late |
| change of camera | old tracks stopped before the new request; two quick presses: last one wins, the other's stream is stopped |
| `video.play()` refused, detector or chunk fails | `letGo`, sentence, field |
| React StrictMode (`apps/client/src/main.tsx`) | mounts twice in development: no stream may be left over |

Also: `{ video: ..., audio: false }`, never sound; no `MediaRecorder`; no list of cameras before permission; the chosen camera is not stored. `navigator.mediaDevices` is missing without https: same sentence as "no camera".
Errors: `NotAllowedError` and `SecurityError`: not allowed (person **or** policy); `NotFoundError`, `OverconstrainedError`: none; `NotReadableError`: used by another program; else: failed. The recorder of TAS3 (`packages/runtime/src/assistant/recorder.ts` on its branch) already solves the late answer, `pagehide` and the late timer; same shape, written in `@erp/ui`, which must not import the runtime.

### Tests

- **T6 [test], component, fake `getUserMedia` with tracks that count `stop`:** one case per row above; in each, tracks stopped in the same call, no listener or timer left, no second `onCode`. The late answer: hold the promise, close, resolve, expect `stop` on every track. Remove each guard once and see its case fail.
- **T7 [test], component:** 2,000 accepted, 2,001 refused; NUL and a half surrogate refused; U+001D given on unchanged; U+202E isolated and visible in the shown text; `javascript:`, `https://` and `<img onerror>` give no link and no element; one announcement for the same code in ten frames; a console spy and the thrown errors never hold a marker text.
- **T8 [test], browser, inside the 15 s:** fake camera, read a code, close, and the page's track is `ended`; hide the page: the same.
- **T9 [test], by hand (12.TIP-4):** one iPhone, one Android phone: the light of the camera goes out on close, on switching the program, on locking the screen. The header has no effect on the iPhone, so this is the only proof there.

## 6. What was not done

- Nothing was run; every [test] point is open. The rows of the frame table come from the specification, not from a browser.
- www.w3.org and developer.mozilla.org are not reachable from this machine; their sources on GitHub were read.
- Whether Chromium loads `srcdoc` under `default-src 'self'` and what a hosted answer really carries were not established (T1, T3).
