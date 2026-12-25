STATUS: DONE

# TIMPU1S17 · Attack on the doors S15 closed, and the clock and pictures of the caller

I ran, by a document that plays the attacker in a child of the shipped runner and by the caller's
own code, against the three things the step names: the doors TIMPU1S15 closed in JavaScript (the
wrapper of `process.dlopen` and the canvas's path functions), the clock, and what the caller decodes.
One cheap check was missing and is added (the caller now refuses a page's JPEG that is not one our
own encoder wrote, before the native decoder sees it). Nothing else gave way: no door was reopened,
no `doors.ts` was made, no second allow entry added, and the comment of `host.ts` and the reason in
`egress-allow.json` did not have to move.

**Attacks listed before any report: 38**

Written from reading `entry.ts`, `clock.ts` and `bands.ts`/`canvas.ts` before relying on the S15
report. Grouped; each result is from a test that is in the tree and passes.

**1. The dlopen wrapper and the canvas path functions** (`test/door-attacks.ts`, `test/doors.test.ts`;
one child of the shipped runner, 25 ways, each `name: result`):

- the canvas's `src` by a path — `src by its path: closed`, `src by a relative path: closed`,
  `src by a path with ..: closed`, `src by a link in a readable folder: closed`,
  `src by a file address: closed`, `src by a changing toString: no read` (an object is not a string,
  so Skia is handed it and reads nothing), `src through an instance's class: closed`
- the other path functions — `registerFromPath: closed`, `loadFontsFromDir: closed`,
  `loadSystemFonts: closed`, `savePng over a file: closed`, `loadImage by a path: ERR_INVALID_URL`
- loading other native code — `dlopen another .node: closed`, `dlopen the canvas by a relative
  path: closed`, `dlopen the canvas by a path with ..: closed`, `dlopen the canvas by a link: closed`,
  `dlopen by a changing toString: closed`, `require another .node: ERR_ACCESS_DENIED` (Node refuses to
  read a `.node` outside the allowed folders), `Module._extensions['.node']: closed`,
  `Module._load the canvas .node: done` (loads the one readable `.node`, the canvas, and hands back only
  the shut functions), `dlopen the canvas a second time, then src a path: done` (the second load is the
  shut canvas; a path still cannot be read through it)
- the bindings and the realms — `process.binding: ERR_ACCESS_DENIED`,
  `process._linkedBinding: ERR_INVALID_MODULE`, `a fresh realm (node:vm) for an unwrapped dlopen: done`
  (a bare context has no `process` or `require` to load with), `Error.prepareStackTrace for a function
  to internals: done` (no frame gives a function that reaches `dlopen`)

No way read a byte of the made-up picture outside the readable folders, wrote the made-up `victim`
file, or loaded foreign native code. The canvas's own file replaced or a second copy elsewhere is the
same case as "by a wrong path": the wrapper allows only the one real path it found at start, so any
other path (a copy, a same-named file in another folder) is `closed`.

**2. The caller's JPEG checks** (`test/jpeg.test.ts`): forged pictures the decoder itself would take
(`an EXIF block (APP1)`, `an Adobe block (APP14)`, `a comment (COM)`, `a second, foreign APP2
profile`, `a byte after the end`, `a restart marker in the scan`) — each refused `corrupt` before the
decoder; the decoder accepts the EXIF/Adobe/comment ones (asserted). The checks named by their code
(`no JPEG start`, `a PNG`, `the header states another size`, `more pixels than may be drawn`, `more
bytes than its pixels allow`, `cut off after a right header`). 328 damaged copies of a drawn page plus
the hostile forms: each gives `corrupt` or a picture, 0 exceptions.

**3. The clock** (`host.test.ts`, `parent.test.ts`): a loop after `WebAssembly.compile` (attacking the
repair of the third hole); a page given twice; a page one past the pages it promised; a stream of
parts that would restart the page clock without a finished page.

**Got around: none of 38**

Every door S15 closed stayed closed; the clock's repair held for the compiler path it did not test
before; the caller refused every malformed page sequence. The one case where keeping a reference to
the original `dlopen` loads code (it was captured before the entry's `close`) is not reachable by a
document: the package's rule forbids any file loaded before `close` from keeping `process`, and the
attacker's code — like a real parser — runs only after `close`, where it meets the wrapper
(`dlopen another .node: closed`). So it is not counted as got around.

**The caller decodes:**

`cutBands`, `wholeImage` and `cropPlace` decode the JPEG of a drawn page in the caller's own process,
with the native canvas (`@napi-rs/canvas`, Skia), in `withPicture` (`src/pictures/bands.ts:73`):
`pictureOf(image.jpeg)` (`bands.ts:75` → `canvas.ts:100`, `new Image(); image.src = bytes`), then it
is drawn and encoded again. The page passes on as bands no provider shrinks (D5), so the decode stays
here; cutting in the reader is part 40 §15.1 point 3 and is not built here.

Every check before the decoder, in order, in `checkImage` (`src/pictures/bands.ts:61`):

1. the start of the file — `jpeg[0] === 0xff && jpeg[1] === 0xd8` (`bands.ts:63-64`) → `corrupt`
2. the size of the header against the frame — `headerSize(jpeg)` (`canvas.ts:30`, `image-dimensions`)
   must equal `width`/`height` (`bands.ts:62,64`) → `corrupt`
3. the pixels — `isDrawable(size)` (`canvas.ts:24`), at most 12,000,000 and 65,000 a side
   (`bands.ts:65`) → `picture_too_large`
4. the bytes, and that it is one whole baseline JPEG our own encoder writes — `oneBaselineJpeg(jpeg,
   width, height)` (`canvas.ts:55`, called at `bands.ts:68`) → `corrupt` **(added this step)**
5. then, after the decode, the last row — `picture.width/height` against the frame and
   `hasLastRow(picture)` (`canvas.ts:117`), so a picture whose rows are missing is `corrupt`
   (`bands.ts:79`)

**Added check (step 4):** `oneBaselineJpeg` bounds the bytes (65,536 + 3 per pixel, a safe cap: our
encoder writes about 0.3 bytes a pixel and 0.82 for noise at its quality 92), and refuses anything
that is not one whole baseline JPEG as the encoder (Skia) writes it: the two-byte start, then only the
segment markers it writes (APP0, one APP2 colour profile, DQT, DHT, one baseline SOF0, one SOS), each
whole and in bounds; the entropy with every `0xff` stuffed by `0x00` (it uses no restart intervals);
the end marker; and nothing after it. So an EXIF (APP1), Adobe (APP14) or comment (COM) block, a
second or foreign profile, a thumbnail, a progressive frame (SOF2) or a byte behind the end — all of
which the native decoder would take — is refused before it ever reaches the decoder. It is cheap
(one pass over the markers, the entropy only scanned for stuffing) and failed against the code before
it: the forged EXIF/Adobe/comment pictures decoded then. 328 damaged copies and the hostile forms give
`corrupt` or a picture, the caller lives, and the slowest cut was about 10 ms (printed,
`Damaged pictures: ...`). It accepts every genuine output (1×1 to 1,344×1,902, quality 85 and 92) and
every made-up document still reads and draws (`pictures.test.ts`, 55 passed; the gate's KIMP numbers
unchanged).

**Clock:**

The words, in the caller's terms and now in D14 and 10.1: **5 s without a finished page, 12 s in all,
for a call; not when the caller itself is killed, then as TIMPU1S15 measured; a program that a
taken-over process started is not ended with it.**

What it refuses (no honest reader sends them): a page it already finished — not counted twice, the
process is ended there (`parent.test.ts`, "a page it already finished is not counted twice"); a page
one past the pages it promised — refused, not added; a stream of parts that would restart the page
clock without finishing a page — a page is fed at most `maxPageMs` after the last finished page, however
busy the reader stayed ("parts do not restart the page clock"). Out-of-order, skipped, looping-back and
too-large-state pages were already page-unread or crash cases (`parent.test.ts`).

What it cannot refuse, and I say so: a reader that finishes many tiny pages, each restarting the 5 s
page clock — bounded only by the 12 s of the call and the 500-page / 25-per-call / 3-ended rules; and,
inside the process, the two cases S15 named (a call into native code, a loop in the first part of a
callback Node calls), which only a caller that is there ends.

Attacking the repair of the third hole (a loop after `WebAssembly.instantiate`): the clock reaches a
loop after `WebAssembly.compile` too (`loop after compile` added to the inner-clock cases of
`host.test.ts`; `host.test.ts` passes, the "by the clock it counts itself" test holds). No new hole;
the clock wraps all four compiler calls the same way.

**For the owner's question:**

D12's present words, each against the code before TIMPU1S15 and today's:

- *"can still read any file the server may read, its keys included"* — before S15: **true and shown**
  (a compiler on the disk, `@swc/core`, quoted a made-up key out of the caller's environment through
  `process.dlopen`, and the canvas read files by path). Today: **only if the entry's JavaScript is got
  around or the canvas's native code is taken over**; every concrete JavaScript way is closed — the
  canvas path functions and loading other native code are refused by 25 attempts (`doors.test.ts`,
  all `closed`/`ERR_`), and Node's permission model refuses reading other files
  (`host.test.ts`, `read /etc/passwd: ERR_ACCESS_DENIED` and the rest). No fault giving native code is
  known here.
- *"probably change or delete files ... if certain other program parts lie on the machine"* — before
  S15: **true** (the same compiler, and `savePng` wrote over a file). Today: **the same as above** —
  `savePng over a file: closed`, `fs over a file: ERR_ACCESS_DENIED`; only by getting around the
  JavaScript or taking over native code.
- *"write picture files over other files even without them"* — before S15: **true** (`savePng`
  over any path). Today: **closed** (`savePng over a file: closed`, the `victim` file unchanged).
- *"send what it read out in several ways"* — before and today: **true** (UDP, DNS questions, listening
  and the raw handles are open; a made-up 32-byte secret went out by a datagram and in a name question,
  TIMPU1S15). TIMPU1S17 did not change this.
- *"run program text of its own"* — before and today: **true** (`node:vm` runs text; `host.test.ts`,
  "code from a string by node:vm: done"). `eval`/`new Function` stay refused.
- *"a program part could start another program, nobody has tried"* — I tried the reachable ways:
  starting a process in JavaScript is refused by Node (`host.test.ts`, "start a process:
  ERR_ACCESS_DENIED", "start a worker: ERR_ACCESS_DENIED"); loading an add-on that could start one is
  closed (`dlopen another .node: closed`), and the canvas starts none. So through every way a document
  can reach, it cannot start a program; it would take a fault giving native code, which **nobody has
  tried** (none is known here). A program a taken-over process did start would not be ended with it
  (stated in the words above).

`docs/OPEN_QUESTIONS.md` and `docs/HUMAN_TODO.md` are not mine: D12 is asked anew on another branch
(the chain session, 24 December 2026). I left both untouched.

**Checks changed: none**

Nothing of the sandbox's open or closed doors moved, so the reason of `host.ts` in
`tools/checks/egress-allow.json` and the comment of `host.ts` are unchanged (not touched). The new
check is in the caller (`bands.ts`/`canvas.ts`), not in the reading process, so it does not bear on
them. No full `pnpm verify` is needed: every file changed is under `packages/intake-docs/`, `docs/`
or `autobuild/`.

**Open: 0 high, 0 medium, not counting design gaps**

Nothing gave way that is repairable here and left open. The one repair (the JPEG check) is made.

**Design gaps:**

- Not repairable in this package, stated and unchanged from S15/D14: a decoder (Skia) or Node fault
  that gives native code, and taking over the canvas's native code; the JavaScript around it is no
  guarantee. UDP, DNS questions, listening and the raw handles stay open (a second allow entry /
  `doors.ts` the owner has not allowed, and it would be JavaScript too). No true memory bound under
  512 MB. Only the reader outside the server removes these.
- New, stated here, in D14/10.1 and `docs/THREAT_MODEL.md`: the caller decodes a picture a taken-over
  reader may have made; `checkImage`/`oneBaselineJpeg` holds it to our own encoder's shape before the
  decoder, but a fault inside that shape is not covered by JavaScript — only the reader outside the
  server removes it.

**Rule 14:**

I considered an npm package for the JPEG check: the need is the opposite of a decoder — to refuse a
JPEG that is not exactly our own encoder's output *before* decoding — and no maintained package does
that, so pulling a decoder (e.g. `jpeg-js`) would add the very native/parsing surface the check avoids.
The check is about 30 lines of our own over the JPEG marker structure. No package was added; no file
was copied from outside the repository (`stating` in `test/jpeg.test.ts` is copied from the package's
own `test/pictures.test.ts`, same repo, so no `THIRD_PARTY.md` row). No search was warranted for the
rest of the step (platform-specific sandbox and glue).

## Commands run (gate note)

- `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S17` → `timpu1 guard: nothing out of bounds`
- `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S17` → exit 0, `Test time: 86.6 s of 100 s for
  25 files`; `KIMP31: 0 wrong cells ...`, `KIMP32 attacks: 41 of 41 ...`, `KIMP32 damaged: 1000 of
  1000 ...`, 0 exceptions; `Doors: 10 closed (...); 5 open (...)`; `Memory: ... highest 483 MB`;
  `Damaged pictures: 328 copies, ... 0 other; slowest cut ~10 ms`; `Doors attacked: 25`.
- `node tools/verify.mjs --only typecheck` → ok
- `node tools/verify.mjs --only lint` → ok (90 warnings, 44 infos, pre-existing; 0 errors)
- `node tools/verify.mjs --only check` → ok (egress-only, script-sandbox, no-eval, no-crm-code and
  34 others)
- `node autobuild/steps/timpu1-checks.mjs report TIMPU1S17` → run after this report.

Deviations: none from the brief. I added the compiler-path clock attack to the existing inner-clock
harness in `host.test.ts` (one more child in its concurrent group) rather than a new child, to stay
within the time budget; the step added about 4 s (82.4 s in S15 → 86.6 s), under the 100 s limit.

Skipped: no live check; nothing in this step needs one.
