# TIP10S02 read against the list of TIP10S09 (commit de0ea5de1)

Read as committed. Experiments ran in a copy, `s02x/` beside this file, on stand-ins (happy-dom, `PretendTime`); no browser, no phone.
`exp/holes.test.ts` and `packages/ui/test/exp/dialog.test.tsx` state what should hold: a test named `OK…` passes, every other one is red and is the proof of a hole.
"Test" = the committed test that turned red when I took the guard out (`mut.py`). "NO TEST" = the guard works, but all committed tests stayed green without it.
c = camera.ts, d = ScanDialog.tsx, o = open-detector.ts, n = native-detector.ts, r = CodeReader.tsx.

| # | Result | Guard, or sequence and proof |
| --- | --- | --- |
| 1 | guarded | c:102-112, d:110-113. "is off after the close button / Escape / unmounting", "when it is let go, also twice" |
| 2 | guarded, one part NO TEST | c:167-170 (stream; four tests "an answer that comes too late"), c:148 (60 s from the press). c:175: a refusal of start 1 while start 2 runs; without `run === me` it ends start 2: NO TEST (mine: OK2) |
| 3 | guarded, NO TEST | c:142 `attempt: 0`, d:88 a confirmation per opening. Mine: OK3 (two). *Change camera* and *again* keep the same confirmation: harmless, two readings of one text |
| 4 | guarded | c:133, c:167. "takes the last of two quick presses", two presses, one order |
| 5 | guarded, NO TEST | c:191 `run === me`. Mine: OK5 red without it |
| 6 | half | Drawing again: d:82-83, d:114, NO TEST (mine: OK6 red without). **Other formats: not guarded**, `openReader` runs at `start` only; H6: detector opened once with `qr`, a QR code still given after `formats=['ean_13']` |
| 7 | **not guarded** | c:132-149 and c:166-172 never read `visibilityState`; 7a: `getUserMedia` called while hidden; 7b: stream kept on |
| 8 | guarded | c:147, c:110. "after leaving the page", "by either event". Whole sequence with pageshow and a late `ended`: OK8 |
| 9 | half | Before `detect`: c:206. **After the answer: nothing** at c:235; 9: a QR code 2 h later is given, state `on` |
| 10 | **not guarded** | `mute`/`muted` stand nowhere. 10a: muted, the same still picture read twice confirms EAN-8 `00216098`; 10b: 3 s muted, state `on` |
| 11 | guarded | c:180-185, listeners in the turn of the stream. "... or the camera has ended already" |
| 12 | guarded | c:180. "when the camera is unplugged or the permission is taken away" |
| 13 | half | List late: c:198, c:241 (waiting for it: NO TEST, OK13). *again* without `deviceId`: c:283, NO TEST (OK13). **But the chosen camera gone = `OverconstrainedError` → `noCamera` (c:310) and d:176 hides *again*:** H13: "No camera was found", no button |
| 14 | half | Old track: c:275, tested. **Not guarded:** c:275 shows the wish, not `getSettings` (14a); c:300 refuses `[false, true]` (14b); two wishes at once (14c) |
| 15 | guarded, NO TEST | nothing shared at module level; OK15 |
| 16 | guarded | cleanup d:110 and c:167. "leaves no stream over when StrictMode mounts twice" |
| 17 | half | Closed while reading or falling over: o:44, o:49, c:153, tested. **Closed while the first way is opening:** `openDetector` gives no handle before it resolves; 17: way 1 answers null after closing, way 2 (S05: the worker) is opened, and closed only when ready. Real `WAYS`: S05 |
| 18 | guarded | c:235. "when a frame or an answer of the reader is still on its way" |
| 19 | **not guarded** | no limit in o or c. 19a, 19b: `detect` or the opening of way 1 pending: way 2 never asked in 30 s, nothing said |
| 23 | guarded | c:203-213. "gives one frame at a time"; three changes: OK23 |
| 24 | guarded | c:223-226, c:231. "still on its way", "is off with readerFailed ...". A `detect` that never answers keeps its frame: row 19 |
| 25 | half | Refused frame skipped: c:219-222, tested; `play()` is awaited first. **Not guarded:** never a picture: 10 s of refusals, state `on` without a word (25); no look at `readyState`/`videoWidth` (25b) |
| 26 | half | 60 s: `setTimeout` (monotonic) c:129 and `Date.now` c:206, both tested. **Not guarded:** confirm.ts:29, 31 subtract wall clocks: 26: back 1 h, readings 3 s apart confirm. **X1, not in the list:** c:212 plans the next frame at `at + 150 - now()`; clock back 1 h during `detect`: next frame in an hour, loop dead, camera on until 60 s |
| 27 | guarded | d:95-100, d:75-77. "reports what the caller throws" (both). Decided: `continuous` goes on (docs/DECISIONS.md). `camera.ts` alone relies on `onCodes` never throwing (c:41). Without d:75 all tests stay green: d:77 lets go as well by the cleanup |
| 28 | guarded | c:211. "when a code is found: no second one" |
| 29 | guarded | n:35-36, confirm.ts:27. ways "... by its own names", confirm "the first acceptable one" |
| 30 | guarded, mostly NO TEST | r:35, 38, 41, 48, sound.ts:34: each taken out, committed tests stay green (`sound.ts` itself is tested). Rest: closing waits for `onended` (sound.ts:47-49, 60); if it never comes the context stays open (H30, pretended; whether a browser does that is not established) |
| 35, 36 | not applicable | no pictures yet, S05 |

## Beyond the list

| Case | Sequence and proof |
| --- | --- |
| **A. A code outside the shown picture counts** | c:218 reads the whole video; d:132 draws it `objectFit: cover` in a 4:3 box, d:138-142 a frame inside it. 1280 × 720: 25 % of the picture is not shown; 720 × 1280 (a phone held upright, if the browser turns the picture; not tried): 58 % not shown. A QR code there counts at the first reading. By lines and arithmetic; X4 shows the call has no region |
| **B. `continuous`, two codes in view** | confirm.ts:24, 31 remember one counted code. Frames Q, R, Q, R: HX2: 801 `onCode` in 120 s, and since d:72 extends at each, the camera is never off. The same two in both frames in changing order: X2, 40 of 40 frames count. A steady order gives one. S03's package turns its angle from frame to frame, so changing answers are to be expected there; not measured |
| **C. Two bar codes in view, order changes** | X3: 400 frames, none counts: only the first of a frame is looked at (confirm.ts:27) and it resets the other |
| **D. One video picture counts as two readings** | c:218 takes a frame every 150 ms whether or not the video has a new picture (`currentTime`). 10c: the same false reading twice = confirmed. For the browser's own reader nothing else protects (S03's second look is in the package only) |
| E. A reader slower than 1.5 s a frame never confirms a bar code | X5, confirm.ts:29. S03 allows a camera frame up to 3 s |
| F. Fading dialog still takes a typed code | d:69 does not look at `open`: after the close button, two codes typed in the 200 ms of fading reached `onCode` |
| G. Focus after a hand scanner | A code typed in the dialog closes it, focus goes to *Scan with the camera* (r:56, HF1). The next scan of a hand scanner types into that button, and its Enter would press it: code lost, camera on. The press by Enter is the HTML rule, not tried in a browser. In the dialog the focus is on the dialog, so a scanner needs a tap first (HF2, decided by S02) |
| H. Guard without a test | d:87 `!open`: without it the camera is asked for again while the dialog fades; all committed tests green (mine: fade.test.tsx) |

No further way found in which the camera stays on, and no second `onCode` in the mode that is not `continuous`, except F (typed).

## A tried repair for B and C

A memory per code (`Map` by format and text) of the last reading and of being counted, every acceptable code of a frame refreshed. X2, X3 and HX2 turn green; of the committed tests
in confirm.test.ts and scan-dialog.test.tsx only confirm.test.ts:69 "after another one counted, not after one wrong reading" turns red. It pins the brief's "or another was" (S02:84), so changing it is a decision, not a repair by the way.
