# TIP10: hardening list for the camera, the detectors, the worker and pictures

Written 25 December 2026 at HEAD `bcfbcbd22`. Read-only: nothing in the repository was changed or run; the unfinished files of S02 were not read.

**How to read it.** Each case has: *Happens* (the sequence), *Must hold*, *Brief* (who demands it already), *Test* (fails without the guard), *Browsers*, *Step*.
`S02:65` means line 65 of `autobuild/steps/TIP10S02.md`; `S01` and `SPEC` likewise in `autobuild/`; `S03`, `S05`, `S07`, `S08` are the versions in `plan-r2/steps/`
(the copies of S03 and S05 in the repository are older and their lines differ); `types.ts` is HEAD's.
**DEMANDED** = a brief asks for it. **PARTLY** = the case is named, the hole described here is not. **NOT DEMANDED** = no brief has it.
All numbers of seconds and pixels marked *(proposal)* are mine, not a measurement.

**Where a repair can still go.** `camera.ts`, `open-detector.ts`, `native-detector.ts`, `confirm.ts`, `sound.ts` belong to S02 (S02:25-26). S05 may touch only `CodeReader.tsx`, `ScanDialog.tsx`,
`index.ts` and the list `WAYS` (S05:25-26), and `package/**` and `picture.ts` are closed to it (S05:31). S07 may repair `camera.ts` and `open-detector.ts` only for a fault its browser test finds (S07:28).
So a hole in S02's or S03's files is cheapest closed in that step or as its repair, not later.

**Stand-ins must behave like the browser, or the tests below prove nothing:**

- `track.stop()` sets `readyState` to `ended` and fires **no** `ended` event [mediacapture, "stop"; MDN `ended`].
- `video.play()` gives a promise that stays pending; a new `srcObject`, or `null`, rejects it with `AbortError` [HTML, media element load algorithm]. jsdom has no real `play`.
- A closed or transferred `ImageBitmap` is detached: `createImageBitmap` of it rejects, `drawImage` throws `InvalidStateError` [HTML].
- `createImageBitmap(video)` rejects with `InvalidStateError` while `readyState` is `HAVE_NOTHING` or `HAVE_METADATA` [HTML, "check the usability"].
- Two clocks: `Date.now()` and `performance.now()` can be moved apart (case 26).

---

## A. The camera

### 1. The camera is left on
- *Happens:* any end (close, Escape, unmount, page change, code found, 60 s, failure) misses a track, or awaits something before stopping.
- *Must hold:* every track of every stream ever received is `ended` in the same call that ends the session; `srcObject` is null; no timer or listener left.
- *Brief:* DEMANDED, S02:55-56, table S02:60-69, tests S02:92-95. After a real browser: S07 test 1.
- *Test:* a list of all streams given out by the stand-in; after each way of ending, in the same turn (no `await`), all are `ended`. Take `letGo` out of one way: red.
- *Browsers:* all. The phone's own light is only provable by hand (S08:83-85).

### 2. `getUserMedia` answers late
- *Happens:* press, the question stays open, the dialog is closed (or the page hidden, or 60 s pass), then the person presses *Allow*. The specification lets the promise stay open for ever: "If the user never responds, this algorithm stalls on this step".
- *Must hold:* the stream that comes is stopped at once, no state changes; a late refusal changes nothing; the 60 s run from the press, not from the answer.
- *Brief:* DEMANDED, S02:65 and S02:94.
- *Test:* hold the promise; close / hide / advance 60 s (three cases); resolve; `stop` counted on every track, state unchanged. The same with a rejection.
- *Browsers:* all. The specification also waits for the window to have system focus before it resolves, so the delay can be long.

### 3. Open, close, open quickly
- *Happens:* question 1 open, dialog closed, dialog opened: question 2 open. The answers come in the order 1, 2 or 2, 1.
- *Must hold:* only stream 2 is used; stream 1 is stopped **and only stream 1**; answer 1 coming after 2 does not touch `srcObject`, state, 60 s timer or detector of session 2. Session 2 has its own `attempt` from 0 (types.ts:33) and its own memory of last readings, else a bar code read once in session 1 counts at the first reading in session 2.
- *Brief:* PARTLY. The token is S02:65; the two orders and the fresh `confirm.ts` state are nowhere.
- *Test:* both orders with held promises; plus: one reading of a bar code, close, open, one reading within 1.5 s: no `onCode`.
- *Browsers:* on iPhone a second capture used to kill the first (WebKit bug 179363, closed as "configuration changed"); whether it still does was not established. One more reason to stop 1 before 2 is asked.
- *Step:* S02.

### 4. Change of camera while one is starting
- *Happens:* *Change camera* pressed while the first or the previous change is still waiting.
- *Must hold:* last press wins, the others' streams are stopped, never two cameras on.
- *Brief:* DEMANDED, S02:66.
- *Test:* three presses with held promises, resolved in reverse order: one live track, of the third device; the greatest number of live tracks at any time is 1.
- *Browsers:* all.

### 5. `video.play()` is rejected because we ended or changed the camera ourselves
- *Happens:* `play()` pending; the user changes the camera (or closes, or the page is hidden): `srcObject` is replaced, the browser rejects the **old** `play()` with `AbortError`. S02:68 says "play() refused → letGo, the sentence". Written plainly, the old rejection turns the new camera off, or turns `hidden`/`ended` into `failed`.
- *Must hold:* a rejection of `play()` counts only if its token is still the current one; and it is always caught (S05:91: nothing on the console, no unhandled rejection).
- *Brief:* **NOT DEMANDED.** S02:65 gives the token to the answer of `getUserMedia` only; S02:68 pulls the wrong way.
- *Test:* `play()` pending, change camera, reject the old one with `AbortError`: state `on`, the new track live. Hide the page, reject: state stays `hidden`. No `unhandledrejection`.
- *Browsers:* all [HTML]. On iPhone a video that becomes invisible may be paused by the browser, which rejects a pending `play()` the same way.
- *Step:* S02.

### 6. A caller that draws again restarts the camera
- *Happens:* `<CodeReader formats={['qr']} onCode={(t) => add(t)} continuous />`: both props are new objects at each drawing. In `continuous` the caller stores each code in its state, draws again, and an effect that depends on `formats` or `onCode` runs its cleanup: camera off, on again after **every** code; on iPhone possibly with a new question.
- *Must hold:* drawing again with equal formats never calls `getUserMedia` nor opens a detector again; the newest `onCode` is the one called, not the one from the opening. A real change of the list of formats opens the detector anew without touching the camera.
- *Brief:* **NOT DEMANDED.**
- *Test:* camera on, `rerender` ten times with a new array of the same formats and a new `onCode`: `getUserMedia` called once, `openDetector` once, no `stop`; then a code: the last `onCode` gets it, the first does not.
- *Browsers:* all.
- *Step:* S02 (S05 repeats it with the whole component).

### 7. The page is hidden during the question, or is already hidden when a start runs
- *Happens:* (a) question open, the person changes the program; the answer comes later. (b) A start runs while the page is already hidden: no `visibilitychange` will come. The specification holds the request until the page is in view and then opens the camera, perhaps minutes later. (c) The question itself makes the page hidden.
- *Must hold:* (a) stream stopped, state `hidden`. (b) `document.visibilityState` is read at the start **and** when the stream arrives; hidden means `hidden`, no camera. (c) *Turn the camera on again* then works; it must not loop.
- *Brief:* (a) DEMANDED, S02:62 and 65. (b) **NOT DEMANDED**: S02:62 names events only. (c) not named.
- *Test:* (b) stand-in document already `hidden`, press: `getUserMedia` not called; becomes hidden without an event before the answer: tracks stopped.
- *Browsers:* waiting until in view is the specification and is what WebKit does ("pregranted" requests, `UserMediaPermissionRequestManagerProxy.cpp`). Whether the question hides the page on an Android or iPhone is **not established**: add to 12.TIP-4 (S08:83).
- *Step:* S02.

### 8. Back-forward cache
- *Happens:* camera on, Back pressed; the page is frozen and later shown again with its state as it was.
- *Must hold:* `pagehide` ends the camera, whatever `persisted` says; after `pageshow` the dialog says `hidden` with *again*, no camera runs, the loop does not go on; an answer that was frozen with the page meets an old token. A page that comes back must not lie in the state `opening` or `on`.
- *Brief:* PARTLY. `pagehide` and "coming back does not start it" are S02:62. That the page can come back, and in which state, is not tested.
- *Test:* `pagehide` with `persisted: true`, then `pageshow` with `persisted: true`, then resolve a held `getUserMedia`, then fire `ended` on the old track: state `hidden` all the time, all tracks `ended`, `detect` not called again.
- *Browsers:* Chromium refuses the cache to a page with a live track or that has asked for the camera (`web_scheduler_tracked_feature.cc`, a sticky feature), so there the page is simply gone. **iPhone and Safari** do keep the page: WebKit stops the track and delivers `ended` **after** the return (`MediaStreamTrack::suspend`). With the listeners removed at `pagehide` that event is harmless; if they are left, `hidden` becomes `stopped`. Safari before 14.1 (iPhone 14.5) fires no `visibilitychange` on leaving, only `pagehide` [MDN data]. Never use `unload`.
- *Step:* S02.

### 9. The phone is locked
- *Happens:* the lock screen covers the page; the page is frozen soon after; hours later it is unlocked.
- *Must hold:* camera off at the lock; on waking, the first thing the loop does is to compare the clock, before it reads a frame or gives a code.
- *Brief:* PARTLY. Hidden is S02:62, the clock is S02:63. Not said: the comparison comes **before** `detect` and again **after** its answer.
- *Test:* a frame in `detect`; the clock jumps by 2 hours without timer or event; `detect` answers with a QR code: no `onCode`, state `ended`.
- *Browsers:* the lock screen is one of the specification's examples of `hidden`. **But** the same text allows a browser to say `visible` while a screen reader is attached; then only `mute` (case 10), `pagehide` and the clock remain. `freeze`/`resume` are Chromium only.
- *Step:* S02.

### 10. The track is muted: a call, another app, the browser's own pause button
- *Happens:* the source gives no more pictures for a time: `mute` fires, not `ended`. The `video` shows its last picture or black. Today's briefs know `ended` only, so the person looks at a still picture with *Hold the code inside the frame* until 60 s are over; and the loop reads the **same** last picture again and again, which defeats the rule of two equal readings (S02:77-79).
- *Must hold:* nothing is read while `track.muted`; if it is not over after 2 s *(proposal)*: `letGo`, state `stopped` with *again* (its sentence fits best among the 27 fixed texts). `unmute` before that: goes on, and the readings before the pause do not count. Hidden wins over muted. A stream that **arrives** muted gets the same 2 s, not a failure at once.
- *Brief:* **NOT DEMANDED.**
- *Test:* `muted = true`, event `mute`: no further `detect`; at 1.9 s `unmute`: goes on; again and 2.1 s: tracks `ended`, state `stopped`. And: hidden and mute together: state `hidden`.
- *Browsers:* all have the events (Firefox from 59). **iPhone:** WebKit mutes the camera whenever the page is hidden (`InterruptVideoOnPageVisibilityChangeEnabled`, on for iOS), when the system stops the session, and mutes it with an interrupted microphone; it ends the track only if no picture comes while it thinks it runs. What Chrome on Android fires when another app takes the camera (`mute` or `ended`) was **not established**; both must work. By hand in 12.TIP-4: a call while the camera is on.
- *Step:* S02.

### 11. The track ended before anybody listened
- *Happens:* the stream arrives; the code first awaits `play()`, the detector or the list of cameras and only then adds the `ended` listener. Unplugged or refused in between: the event is gone.
- *Must hold:* listeners for `ended` and `mute` are added in the same turn in which the stream arrives, and `readyState` is looked at then; also after `play()`.
- *Brief:* PARTLY. S02:64 names `ended`, not the gap.
- *Test:* a stream whose track is already `ended` when it arrives: state `stopped`, not a black picture for 60 s. Then `ended` fired while `play()` is pending: the same.
- *Browsers:* all.
- *Step:* S02.

### 12. Permission taken away, camera unplugged
- *Must hold:* state `stopped`, `letGo`, field usable.
- *Brief:* DEMANDED, S02:64, S05:57; S07 test 3.
- *Test:* `ended` on the track without `stop`: state, no further `detect`.
- *Browsers:* `permissions.query('camera')`: Chromium 64, Firefox 132, Safari 16; in Safari its `change` event never fires (WebKit bug 259432). So it can only ever be an extra, as S02:64 says. Removal of a permission may be seen as `ended`; the reasons are "implementation-defined".

### 13. The list of cameras answers late, or the chosen camera refuses
- *Happens:* (a) `enumerateDevices` is pending when the dialog closes or the camera is changed; its answer draws a button for an old session. (b) *Change camera* takes the next device, which is gone or in use: the old camera is already off, and *again* would ask for the same bad device for ever.
- *Must hold:* (a) the answer has a token too, and the camera does not wait for the list. (b) after a refusal *again* asks as at the first opening (`facingMode: ideal`).
- *Brief:* **NOT DEMANDED** (S02:51-52 and 66 speak of order and of the button only).
- *Test:* (a) hold the list for ever: codes are still read; resolve after closing: nothing changes. (b) second device rejects with `OverconstrainedError`; press *again*: constraints without `deviceId`.
- *Browsers:* in Firefox the promise resolves only while the page has the focus [MDN data].
- *Step:* S02.

### 14. The light says it is on and is not
- *Happens:* `applyConstraints({ advanced: [{ torch: true }] })`. An `advanced` set that cannot be met is **skipped, and the promise resolves**. S02:67 expects a refusal.
- *Must hold:* after the promise the button shows what `track.getSettings().torch` says; an answer that belongs to the old track after a change of camera is ignored; the button is not usable twice while one request waits.
- *Brief:* PARTLY, S02:67 (absent, on, off, refused, after a change).
- *Test:* `applyConstraints` resolves but `getSettings().torch` stays false: `aria-pressed` false. Held promise, change of camera, resolve: false.
- *Browsers:* `torch` stands in the Image Capture extension; MDN's data has no table for it. The interface files of Chromium and WebKit on `main` both have `getCapabilities().torch` as **one boolean**, as S02:67 expects; the specification's draft has a **list** (`[false, true]`), so take a list that holds `true` as well. WebKit's source says that reconfiguring the camera may switch the light off (it turns it on again by itself).
- *Step:* S02.

### 15. Two readers at once
- *Happens:* two `CodeReader`s on one page, or the app open in two windows.
- *Must hold:* one reader's `letGo`, hide, or closing never stops the other's camera, worker or timer; no shared state at module level; each says its own code once. In a second window: `busy`, or both run.
- *Brief:* **NOT DEMANDED.** (`ui-side-effects.test.ts` refuses effects at module level, not a `let`.)
- *Test:* two components, both opened by the stand-in; close A: B's track live, B's detector answers, B's `onCode` called once, A's never. Two `createCamera` in `camera.ts` alike.
- *Browsers:* two live streams of one camera are allowed by the specification; in another program or window Windows and Firefox may answer `NotReadableError` (`busy`). iPhone: see case 3.
- *Step:* S02 for `camera.ts`; S05 for the component.

### 16. React mounts twice
- *Must hold:* no stream left over. *Brief:* DEMANDED, S02:69. *Test:* within `StrictMode`, count of live tracks 1, after unmounting 0. *Browsers:* all; development only.

---

## B. Reading: detectors and the loop

### 17. Closing wakes up the next way
- *Happens:* a frame is in `detect`; the dialog closes; `close()` makes the open promise reject (S03:55 and S03:131 want exactly that). The falling over of S02:43-45 sees a rejection, "closes that way, opens the next one": a worker with the package starts **after** the dialog is gone, and nobody closes it. The same with 60 s, hidden, and a found code. Likewise `openDetector` that resolves after closing: a detector that nobody owns.
- *Must hold:* once `close()` was called, a rejection opens nothing and is swallowed; a way that opens after `close()` is closed at once.
- *Brief:* **NOT DEMANDED.** Neither row S02:65 (camera only) nor S02:99-100 covers it; the briefs together produce it.
- *Test:* two stand-in ways; way 1 rejects its pending `detect` on `close()`. Close while reading: way 2 opened 0 times. Hold the opening of way 1, close, resolve: its `close` called once.
- *Browsers:* all.
- *Step:* S02 (`open-detector.ts`); S05 again with the real second way.

### 18. Unmount or a found code during `detect`
- *Happens:* `detect` answers after `letGo`, with a code; or two answers come in one turn.
- *Must hold:* no `onCode`, no state, no announcement; the frame is closed.
- *Brief:* PARTLY. S02:92-93 "no second `onCode`" and S02:55; the case of an answer after closing is not written.
- *Test:* hold `detect`, unmount, resolve with a QR code: `onCode` 0 times; frame closed; no console warning.
- *Browsers:* all.
- *Step:* S02.

### 19. A way of reading never answers
- *Happens:* `detect`, or the opening, stays pending: a try that hangs inside the package (S03:53 looks at the clock only **between** two tries), a worker that the system killed for memory, a worker file that a bad network never finishes, a system service that does not come back. S02:52 allows one `detect` at a time, so **the loop stands still without a word until 60 s**; for a picture from a file nothing ever ends: *Reading the picture…* for ever.
- *Must hold:* every wait has a limit on the page's side: a camera frame 3 s, a picture 10 s, the opening of a way 20 s *(proposals; above S03's 400 ms and 3 s)*. After it the way counts as failed: closed, the worker ended with `terminate()`, the next way opened with a **new** frame (see case 21), or `readerFailed`.
- *Brief:* **NOT DEMANDED.** S03:53 watches inside the worker; S03:55 covers a worker that does not load or dies.
- *Test:* a stand-in worker that takes the message and stays silent: after the limit `detect` rejects, `terminate` called once, the next `detect` is not blocked. In `open-detector`: way 1 pending for ever, way 2 reads. A picture: ends in a sentence.
- *Browsers:* all. No event is specified for a worker the browser ends by itself ("User agents may invoke the terminate a worker algorithm"), so only a limit sees it. `terminate()` ends it "at once", also in the middle of a try.
- *Step:* S02 for the limit around any way; S03 for ending the worker.

### 20. The worker crashes, or fails without `error`
- *Happens:* (a) the file does not load: `error` on the `Worker`. (b) An exception in the listener: `error` on the `Worker`, which **lives on**. (c) The listener is `async` or calls a promise that rejects: `unhandledrejection` inside the worker, and **nothing** reaches the page. (d) `postMessage` throws on the page because the frame is detached.
- *Must hold:* (a, b) all open promises reject, the worker is ended, the next `detect` starts afresh or fails quickly, not half-dead. (c) the worker catches everything and answers `{ id, failed }`. (d) `detect` rejects, never throws. The `error` event is cancelled (`preventDefault`), else the browser reports it on the page as well, against S05:91; its message goes nowhere (S02:73).
- *Brief:* (a, b) DEMANDED, S03:55 and 131, S05:67. (c), (d), the cancelling: **NOT DEMANDED.**
- *Test:* (c) `decodePixels` made to throw inside the function that the listener calls: an answer with the same id comes. (d) a stand-in `postMessage` that throws `DataCloneError`: a rejection. Cancelling: `event.defaultPrevented`.
- *Browsers:* `error` on load is HTML. Chromium has no `messageerror` on `Worker` [MDN data]: do not rely on it. `OffscreenCanvas` is missing in Safari before 16.4, module workers in Firefox before 114: that is null ("not there"), not a crash at every frame.
- *Step:* S03.

### 21. The frame that was sent to the worker is gone
- *Happens:* S03:56 **transfers** the frame. If the worker then dies, is stopped or answers with a failure, the page's frame is detached. types.ts:36 (frozen) promises: "when it rejects, the caller still has it", and S02:44 hands "the **same frame**" to the next way, which then rejects at once and looks broken too.
- *Must hold:* either the package's detector sends a copy (`createImageBitmap(frame)`) and closes the original when it answers; or a detached frame (`width === 0`) is never handed on: the next way gets the next frame. While the package is the last of `WAYS` (S05:38) nobody notices; the order of the list must not be a hidden condition. After the limit of case 19 the slow way may still **close** the frame when it answers at last, so a frame given to a second way after a time-out must be another one.
- *Brief:* **NOT DEMANDED**; S03:56 and types.ts:36 disagree.
- *Test:* package first, stand-in second; the worker dies while reading: the second way gets a frame with `width > 0` and reads it.
- *Browsers:* all [HTML, transfer steps of `ImageBitmap`].
- *Step:* S03, with one line in `docs/DECISIONS.md`.

### 22. An answer for an earlier frame
- *Happens:* two questions are out (a camera frame and a picture, or an old one after a time-out), the answers come in another order.
- *Must hold:* each message has an id, never used twice in the life of a detector; an answer with an unknown id is dropped (and its frame closed).
- *Brief:* PARTLY. S03:131 tests "two calls at once"; the late or unknown answer is not named.
- *Test:* two calls answered in reverse order: each gets its own; an answer with an old id: nothing happens.
- *Browsers:* all. *Step:* S03.

### 23. Frames pile up faster than they are read
- *Happens:* a slow phone needs 400 ms, the beat is 150 ms.
- *Must hold:* never more than one frame made or being read, `createImageBitmap` included; after a slow answer one frame follows, not the missed ones; after a change of camera or a falling over there is one loop, not two. The loop is not driven by an interval.
- *Brief:* DEMANDED for one `detect` at a time, S02:52-53. PARTLY for the frame being made and for a second loop.
- *Test:* `detect` takes 1 s, 10 s pass: at most 10 calls, never two open. Change the camera three times: calls per second as before.
- *Browsers:* all. *Step:* S02.

### 24. `ImageBitmap`s are not closed
- *Happens:* each frame holds about 3.7 MB (1,280 × 720 × 4). Leaks: `letGo` while `createImageBitmap(video)` is pending; all ways rejected ("the caller still has it"); the transferred frame inside the worker; the picture from a file after `noCode`.
- *Must hold:* made = closed or transferred, in every ending. The worker closes its frame in `finally`.
- *Brief:* PARTLY. The rule when `detect` answers is types.ts:36; the four leaks are not named.
- *Test:* a stand-in `createImageBitmap` that counts; run every test of the loop with an `afterEach`: open bitmaps 0. Special case: hold `createImageBitmap`, `letGo`, resolve: closed.
- *Browsers:* `close` exists everywhere since Safari 15. *Step:* S02 (loop and "all ways failed"), S03 (worker, picture).

### 25. The picture of the camera is not there yet
- *Happens:* the stream is on, the `video` has no picture; `createImageBitmap(video)` rejects with `InvalidStateError`. If that is taken for a failed way, a good reader is thrown away and at the end `readerFailed` stands there.
- *Must hold:* no frame is taken before `readyState >= 2` and `videoWidth > 0`; a rejection while **making** a frame skips this frame and is not a fault of the way; ten in a row *(proposal)* are `failed`.
- *Brief:* **NOT DEMANDED.**
- *Test:* the stand-in rejects the first three, then gives frames: way 1 stays, one `onCode`.
- *Browsers:* HTML and WebKit's source alike. *Step:* S02.

### 26. The clock is changed, or the device slept
- *Happens:* (a) the clock is set back an hour: with `Date.now()` the 60 s last an hour and "within 1.5 s" is true for old readings. (b) Set forward: ends early. (c) With `performance.now()` alone: outside Windows it **stands still while the device sleeps** (MDN names open bugs of Chromium, Firefox and WebKit), so after waking the 60 s are not over.
- *Must hold:* the 60 s end when **either** clock says so, and a wall clock that ran backwards is no reason to go on. The 1.5 s of `confirm.ts` and of `continuous` use the monotonic clock.
- *Brief:* PARTLY. S02:63 wants "a comparison of the clock", not which one.
- *Test:* wall clock minus 1 h at second 30: off at second 60. Monotonic clock stopped, wall clock plus 2 h, one turn of the loop: off. Wall clock minus 1 h between two bar code readings 3 s apart: no `onCode`.
- *Browsers:* sleep as above. *Step:* S02.

### 27. `onCode` throws
- *Happens:* (a) not `continuous`: camera is already off. (b) `continuous`: `onCode` runs inside the loop; the exception ends the `async` loop, the camera stays on, nothing is read any more, and it appears as an unhandled rejection.
- *Must hold:* (a) camera off, dialog closed, the exception reaches the caller's handling. (b) decided and written down; proposal, in line with S05:90: `letGo`, then the exception goes on as an uncaught error, once. The code never stands in our own error (S01:111).
- *Brief:* (a) DEMANDED, S02:101, S05:90. (b) PARTLY: no brief says it for `continuous`.
- *Test:* (b) `continuous`, the first call throws: all tracks `ended`, no `unhandledrejection`, one error with the caller's own object.
- *Browsers:* all. *Step:* S02.

### 28. `onCode` closes or removes the reader
- *Happens:* in `continuous` the caller unmounts the reader inside `onCode`; the loop goes on after the call and plans the next frame, or draws a state.
- *Must hold:* after `onCode` the loop looks at its token before anything else.
- *Brief:* **NOT DEMANDED.**
- *Test:* unmount inside `onCode`; 5 s later: `detect` calls unchanged, no timer pending.
- *Browsers:* all. *Step:* S02.

### 29. The native reader answers strangely
- *Happens:* it gives a format that was not asked for or is unknown here (`upc_a`, `unknown`), or an empty text; or it is there and finds nothing at all (Chrome before 113 on macOS 13: "silently failed").
- *Must hold:* what does not map to a wanted `CodeFormat` is dropped, never handed on as another format; an empty text does not count and does not hide the next code in the same frame (S02:81 "the first acceptable one").
- *Brief:* PARTLY, S02:39-40, 77, 81. *Not solvable:* a reader that finds nothing looks like a scene without a code; the field and the picture remain.
- *Test:* the stand-in gives `[{ format: 'upc_a' }, { format: 'qr_code' }]`, only QR asked for: the QR code.
- *Browsers:* `BarcodeDetector`: Chrome on Android, ChromeOS and macOS only; Safari and iPhone behind a switch that is off; Firefox none [MDN data]. **Every iPhone uses the package.** *Step:* S02.

### 30. The sound keeps its device
- *Happens:* each press prepares an audio context for the sound (S02:87-88); it is never closed. Browsers allow only a few, and it is one more thing left on after closing.
- *Must hold:* closed after the sound or by `letGo`; a refused `resume()` or `close()` is caught.
- *Brief:* **NOT DEMANDED.** *Test:* open and close five times: contexts made = closed; one whose `resume` rejects: no `unhandledrejection`.
- *Browsers:* all; the number allowed differs. *Step:* S02.

---

## C. Pictures from the files

### 31. A picture bomb
- *Happens:* a PNG of 30,000 × 30,000 one-bit pixels is **109 kB** (computed here) and passes "at most 20 MB". Decoded it needs about 3.4 GB. `resizeWidth` does not help: the specification scales the **finished** picture; Chromium builds its decoder without a wanted size and its size check there is for Fuchsia only; WebKit draws the whole picture into the small one.
- *Must hold:* width and height are read from the first bytes (PNG `IHDR`, GIF, BMP, WebP, JPEG `SOF`) **before** `createImageBitmap`; more than 64 million pixels, or a side over 16,384 *(proposal: a 48 million pixel photo passes)*, is `tooLarge`. If the size cannot be found in the file: `wrongFile`. The text of `tooLarge` speaks of 20 MB only and is fixed (S01:128-129); accept or have the coordinator change it.
- *Brief:* **NOT DEMANDED.** S03:58-59 has bytes only, although `camera-security.md` asked for "a limit on bytes and on pixels before decoding".
- *Test:* the header of such a PNG (no need for the whole file): `tooLarge` and `createImageBitmap` called 0 times. One header per format; a 12 million pixel JPEG passes; a JPEG with a large preview in its EXIF part gives the size of the picture, not of the preview.
- *Browsers:* all; an iPhone reloads the page when memory is short, which loses the caller's form.
- *Step:* S03.

### 32. Very large or damaged files
- *Happens:* 25 MB; 0 bytes; half a JPEG; a file that vanished from a stick or the cloud between choosing and reading.
- *Must hold:* `tooLarge` before reading; else `wrongFile`; never an exception, never a wait without end.
- *Brief:* DEMANDED for size and unreadable files, S03:58-59 and 132, S05:61.
- *Test:* each of them; a `Blob` whose reading rejects; a `createImageBitmap` that never answers (limit of case 19).
- *Browsers:* all reject with `InvalidStateError`. A file cut off in the middle may still decode in part in Chromium: then `noCode` is right as well. An iPhone photo in HEIC is refused by S03's list; whether the iPhone converts it when choosing was not established: by hand in 12.TIP-4.

### 33. Tall, small and turned pictures
- *Happens:* `resizeWidth: 1280` alone makes a 300 × 200 picture **larger**, and turns a 1,200 × 60,000 strip into 1,280 × 64,000 (height follows the width in the specification).
- *Must hold:* scaled by the **longer** side, only down; the worker's limit of 1,280 on the long side (S03:56-57) is then already met.
- *Brief:* PARTLY; S03:59 names `resizeWidth` alone.
- *Test:* the options given to `createImageBitmap` for 300 × 200 (none), 4,000 × 3,000 (width 1,280), 3,000 × 4,000 (height 1,280).
- *Browsers:* `resizeWidth` and `resizeHeight`: Safari 15, Firefox 98, Chrome 54. *Step:* S03.

### 34. An SVG as a picture file
- *Happens:* `accept="image/*"` (S05:40) offers SVG files; also one renamed to `.png`.
- *Must hold:* `wrongFile`; never drawn, never in an `<img>`, `<object>` or address.
- *Brief:* DEMANDED for the type, S03:58.
- *Test:* `image/svg+xml`; SVG text with type `image/png`; with an empty type: `wrongFile`, and with the header check of case 31 `createImageBitmap` is not called. Narrow the field to `accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"` if the phones still offer the photo library.
- *Browsers:* Chromium and WebKit decode a `Blob` with their pixel decoders, which know no SVG; the specification would allow one with a size. *Step:* S03.

### 35. The picture's answer comes late
- *Happens:* a picture is being read (up to 3 s and more); the person closes the dialog, types a code, chooses another picture, opens the camera, or leaves the screen. Then the first picture answers: `onCode` with a code nobody waits for, perhaps into the **next** record.
- *Must hold:* reading a picture has a token like a camera start; closing, unmounting, another picture, the camera and a typed code end it, its detector included.
- *Brief:* **NOT DEMANDED.** S05:40-43 and 53 say "close, type" can be done, not what becomes of the reading. The rows of S02 are for the camera.
- *Test:* hold `detect` of picture A; (a) unmount, (b) choose B, (c) type a code; then answer A: `onCode` never gets A; detector A closed once.
- *Browsers:* all. *Step:* S05.

### 36. The choice of a picture hides the page
- *Happens:* on phones the file dialog or the phone's own camera covers the page: `visibilitychange` to hidden while choosing. The state `hidden` with its sentence would replace the picture's.
- *Must hold:* the camera is off already (S05:41), so hiding does nothing more; the chosen picture is read when the page returns.
- *Brief:* PARTLY, S05:41. *Test:* press *Choose a picture*, hide, show, `change` with a file: `readingPicture`, then the code; no `hidden`.
- *Browsers:* phones; the exact order of events was not established. *Step:* S05.

---

## D. Memory

### 37. Little memory
- *Happens:* `createImageBitmap` rejects because nothing can be allocated; `getContext('2d')` gives null; the worker is killed; the whole page is reloaded.
- *Must hold:* one refused frame is skipped (case 25); no context is a rejection with a fixed word, not an exception from null; a killed worker is met by the limit of case 19; the worker uses **one** canvas again and again and one grey buffer, not a new one each frame. What the person typed is the caller's to keep; the reader stores nothing.
- *Brief:* **NOT DEMANDED.**
- *Test:* 100 frames of one size: one canvas made; `getContext` gives null: `detect` rejects and a further way is opened.
- *Browsers:* Chromium rejects with `InvalidStateError` ("could not be allocated"). iPhones have the tightest limits; the number was not looked up.
- *Step:* S03.

---

## E. What no brief demands, in order

| # | Case | Why there | Step |
| --- | --- | --- | --- |
| 1 | 31 picture bomb | 109 kB ends the browser's page, with the caller's form | S03 |
| 2 | 19 a way never answers | silent standstill; for a picture without end | S02, S03 |
| 3 | 17 closing wakes the next way | the briefs together produce it at every closing; a worker left over | S02 |
| 4 | 6 drawing again restarts the camera | the usual way to use `continuous` | S02 |
| 5 | 35 late answer of a picture | a code into the wrong record | S05 |
| 6 | 5 old `play()` refusal | S02:68 taken plainly turns the new camera off | S02 |
| 7 | 10 track muted | calls and other apps; iPhone above all; the still picture defeats the second reading | S02 |
| 8 | 21 frame already transferred | S03 against the frozen type | S03 |
| 9 | 20 c, d worker fails without `error` | seen only by the limit of case 19 | S03 |
| 10 | 25 no picture yet | a good reader is thrown away | S02 |
| 11 | 7 b start while hidden | the camera opens on return, unasked | S02 |
| 12 | 28 `onCode` removes the reader | loop goes on | S02 |
| 13 | 13 list late, bad device for ever | *again* never helps | S02 |
| 14 | 15 two readers | rare, cheap to test | S02, S05 |
| 15 | 37 little memory, 30 sound left open | slow harm | S03, S02 |

Holes in cases that a brief names: 3 (two orders, fresh confirmation), 8 (coming back), 9 and 26 (which clock, and before what), 11 (listening late), 14 (light resolved but off), 18, 22, 23, 24 (four leaks), 27 b (`continuous`), 29, 33, 36.

## F. Sources, and what stays open

Read on 25 December 2026: W3C Media Capture and Streams, Image Capture, Page Visibility, WICG Shape Detection (editors' drafts); HTML Living Standard (media, workers, canvas, `createImageBitmap`, reporting of errors);
MDN pages of `getUserMedia`, `ended`, `mute`, `stop`, `pagehide`, `visibilitychange`, `BarcodeDetector`, `ImageBitmap.close`, `createImageBitmap`, `Worker` `error` and `terminate`, `performance.now`; MDN browser data 8.1.14;
web.dev "Back/forward cache"; sources of WebKit and Chromium on `main` (GitHub). A source on `main` can differ from the version on a phone.

Not established, for the trial on real phones (12.TIP-4, S08:83-87): whether the question for the camera hides the page; what Chrome on Android fires when another app takes the camera; whether a second capture still kills the first on iPhone;
HEIC from the iPhone's photo library; the light on iPhone; the events around the phone's file dialog. Nothing in this list was run in a browser.
