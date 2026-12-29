# TIMPU1S17 · review

I ran the step's suite, re-ran the door attacks, verified the strict JPEG check against the encoder's
own output, and ran the add-on attacks the coordinator asked for, with made-up files and a fabricated
key only. No code or test change was needed: the implementation is correct and the tests are honest.
The one correction is to two owner-facing sentences in the builder's report (which I do not edit;
reviewer rule 11). No frozen contract file changed.

## What I ran (results, not sentences)

- `timpu1-checks.mjs guard TIMPU1S17` -> `nothing out of bounds`.
- `timpu1-checks.mjs tests TIMPU1S17` -> **exit 0, 94.0 s of 100 s, 25 files**. KIMP31 0 wrong, 11/11,
  1912/1912. KIMP32 41/41 and 1000/1000, 0 exceptions. Doors: 10 closed, 5 open (dgram, dns, listen,
  TCP handle, unix handle). Memory highest 476 MB of 512.
- `tools/verify.mjs --only typecheck | lint | check` -> all ok (lint 0 errors; check includes
  egress-only, script-sandbox, no-eval, no-crm-code, findings).
- `vitest run test/doors.test.ts` on its own, to read the 25 printed results (below).

I did **not** run the full `pnpm verify`: I changed no file outside the package/docs/THIRD_PARTY
(I changed nothing in the tree at all).

## Part 1 — the dlopen wrapper and the canvas path functions

Today (ran `doors.test.ts`, all 25 ways): every path and loader vector is `closed`/`ERR_`:
`src` by path / relative / `..` / link / `file:` -> closed; `toString` object -> no read; through an
instance's class -> closed; `registerFromPath`, `loadFontsFromDir`, `loadSystemFonts`, `savePng` ->
closed; `loadImage` -> ERR_INVALID_URL; `dlopen` of another `.node` / canvas by relative / `..` /
link / `toString` -> closed; `require` another `.node` -> ERR_ACCESS_DENIED; `Module._extensions` ->
closed; `Module._load`/second-load of the canvas -> `done` returning only the shut canvas;
`process.binding` -> ERR_ACCESS_DENIED; `_linkedBinding` -> ERR_INVALID_MODULE; a fresh `node:vm`
realm and `Error.prepareStackTrace` -> give nothing. I agree none gave way.

Coordinator item 3 vectors: `Reflect` (the src setter via `Reflect.apply`), a prototype changed
before/after (`Object.prototype.LottieAnimation` setter, `Object.defineProperty` neutralised),
`createRequire`, `Module._load`, a kept `dlopen` reference, a second load of the canvas, and the
canvas classes through an instance are all exercised by `process-tasks.ts`'s `undo()`/`reach()` and
`door-attacks.ts` and all end in `nothing`/`closed`/`ERR_` (suite passed). Three named vectors are
**not individually exercised**: `require.cache` poisoning, dynamic `import` with a type, and
`async_hooks`. They do not add reach: a foreign `.node` can be loaded only through the wrapped
`process.dlopen` (-> closed) or Node's loader reading a `.node` outside the allowed paths
(-> ERR_ACCESS_DENIED), both of which `doors.test.ts` demonstrates as terminal outcomes; poisoning a
require/import cache yields an attacker JS object, not native file access. Reasoned-covered, not run.

## Part 1/Part 4 (coordinator item 1) — add-on write/change/delete/start-program, before S15 vs today

S14 (`git show ed4c69bfb:...entry.ts`) has **no** `dlopen` wrap, no `shutCanvas`, no
`refuseOtherNativeCode`, and no `clock.ts` — so before S15 native add-ons were reachable, bounded only
by Node's `--permission` model, which does not see native file I/O. I ran an add-on attacker with the
shipped flag set against that situation, made-up files only (a victim `here before`, a fabricated
`SECRET_MADE_UP=...fake...` env):

- **canvas `savePng` (native) over the made-up victim -> done; victim overwritten** (write/change via
  native code, bypassing `--permission`). CONFIRMED.
- **@swc add-on `transformFileSync` on the made-up `.env` -> quoted its fabricated content** (read).
  CONFIRMED.
- JS `fs.writeFileSync`, `fs.unlinkSync` (delete) and `spawn true` -> all `ERR_ACCESS_DENIED`.
- **No add-on on this disk deletes a file or starts a program -> delete / start-a-program via an
  add-on: NOT TRIED (none available).**

Today: all of these are closed (savePng/`dlopen`/second-load -> closed per `doors.test.ts`; JS
write/delete/spawn blocked by `--permission` per `host.test.ts`, suite passed).

Correction for the owner (the builder's report, "For the owner's question"):
- "probably **change or delete** files ... before S15: true" is substantiated only for **change**
  (canvas `savePng` overwrote a made-up file, demonstrated above). **Delete** was never demonstrated:
  no add-on on this disk deletes, and JS delete is refused by `--permission`. It should read
  "change: true (demonstrated); delete via an add-on: not tried, none on disk does it; JS delete
  refused".
- "read any file ... before S15: true" and "write picture files over other files: true" are both
  demonstrated (the @swc read and the `savePng` write). Correct.
- "start a program: nobody has tried" is correct and now has a real negative result: every JS way is
  `ERR_ACCESS_DENIED` and no add-on on disk starts one.

## Part 1 (coordinator item 2) — canvas file replaced, a second copy elsewhere

`refuseOtherNativeCode` **looks at start-up**: it reads the `canvas-*` dirs and `realpathSync`es them
to fix an allow-list `own[]` of absolute real paths; it loads the canvas **lazily** on the first
allowed `dlopen`, then hands back only the `shutCanvas` version. The wrapper allows a load only on an
**exact string match** to a path in `own[]`. So:
- A **second copy of the canvas `.node` elsewhere** = a different path = refused (same outcome as
  `dlopen another .node: closed` and `dlopen the canvas by a link/relative/..: closed`, all ran).
- The **canvas's own file replaced in place** = the real path still matches, so the wrapper would load
  whatever bytes are there on first use. But replacing it needs a file write, which the sandbox denies
  (`fs.writeFileSync -> ERR_ACCESS_DENIED`; native write only via an add-on, which `dlopen` refuses).
  **Only a process outside the sandbox** (the server's own user) could replace it — outside the threat
  model, same residual as D14's "takes over the canvas's native code".

## Part 2 — the clock

`loop after compile` is in `REACHED_BY_CLOCK` (`host.test.ts`, suite passed): the clock wraps all four
WebAssembly compiler calls, so the S15 third-hole repair (`instantiate`) also holds for `compile`.
`parent.test.ts` proves the caller refuses a page finished twice (process ended), a page one past the
promised count, and a stream of parts that never finishes a page (page clock not restarted; bounded by
`maxPageMs`/`maxMs`). What it cannot refuse — a reader finishing many tiny pages, bounded only by the
12 s call — is stated. Honest.

## Part 3 / item 4 — the strict JPEG check (`oneBaselineJpeg`)

Read the code: a single O(n) pass; `maxBytes = 65536 + 3*w*h` (after `isDrawable` caps at 12M px, so
~<=36 MB); allows only the markers Skia writes (APP0, one APP2, DQT, DHT, one SOF0, one SOS), one
frame, stuffed entropy, EOI as the last byte, nothing after. Sound: a progressive SOF2, EXIF/Adobe/
COM, a second profile, a thumbnail or a trailing byte is rejected before the decoder; `jpeg.test.ts`
asserts the decoder would otherwise accept the EXIF/Adobe/COM ones, which is the point.

- **No false positives (item 4a):** I re-ran the check over **224 encoder outputs** — sizes 1x1 to
  5000x2000 (incl. extreme aspect ratios and the 11.9M-px cap), qualities 60/85/92/100, and
  grayscale / blank / photo / text content. **0 honest pages rejected.** (The suite's own
  `jpeg.test.ts` covers only q85/q92 and a few sizes; this broadens it. Turn is metadata, not encoder
  output, so it does not change the bytes.)
- **Memory / event loop at the largest page it lets through (item 4b):** 3984x2988 (11.9M px,
  1.31 MB JPEG) -> `oneBaselineJpeg` 7.5 ms; `cutBands`/`wholeImage`/`cropPlace` 430/174/122 ms; RSS
  106->151 MB. The new check adds ~7.5 ms; the hundreds-of-ms synchronous hold is pre-existing
  `cutBands` behaviour, unchanged here, and well under the 5 s page clock and 512 MB.

## Problems found and changed

None requiring a working-tree change. The implementation, the shared-doc lines (D14, 10.1,
THREAT_MODEL, DECISIONS) and the tests are accurate; the egress reason and `host.ts` comment correctly
did not move (no sandbox door changed). The only correction is the "change or delete" / delete
sentence in the builder's report, recorded above for the owner.

## Observation for the chain (not a defect)

`tests` measured **94.0 s** of 100 s here (builder reported 86.6 s; S15 was 80.8 s) — within the known
81-93 s machine spread but near the ceiling. No case may be dropped; if a later step adds time this
margin should be watched.

Frozen contract files changed: none.
