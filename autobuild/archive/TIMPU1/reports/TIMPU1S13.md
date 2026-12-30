STATUS: DONE

# TIMPU1S13 · Acceptance and documents

The track's readings are written down, the shared documents have their lines, and one full `pnpm verify` ended with exit 0. No code, test or check was changed by this step.

KIMP31: 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places lead to the value

KIMP32 attacks: 41 of 41 built attacks end as expected; 0 exceptions; slowest page read 2597 ms; peak 400 MB; host held at most 14 ms

KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 610 ms; peak 253 MB; host held at most 28 ms

Speed: start 91 ms, lines 0.90 ms a page, drawing 121 ms a page

Test time: slow 29.1 s of 50 s, other 53.3 s of 75 s for 29 files; tests: 1555

Wall time: 57.8 s

Verify: exit 0 in 2696.9 s

Added to verify: the 29 test files of the package sum to 59.2 s in `.tmp/verify/vitest.json` of that run (1,555 tests); the package alone takes 57.8 s of wall time with default workers, on this container. The whole run took 2696.9 s, more than the 1,150 to 2,000 s the brief names, with no test failed.

Doors: 10 closed (net, tls, http, https, http2, raw socket, unix socket, fetch, WebSocket, EventSource); 5 open (dgram, dns, listen, TCP handle, unix handle)

Deploy: nothing (no variable, no start-up check, no migration)

Deleted files: none (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing)

## The owner's decision

Made: on 22 December 2026 the owner answered "Allow the one file", and TIMPU1S14 built it. Its three limits: one named file, `packages/intake-docs/src/process/host.ts`; both checks; an independent review. It switched nothing on: the answer rested on a description that was too strong, D12 is asked anew since 24 December 2026 (12.TIMP-11), and `intake.documents` stays off until the reader outside the server (`docs/design/part-40.md`, section 15) has passed its trial.

## What a taken-over reader can do today

This is about a document made so cleverly that it takes over the process that reads it. Nothing in a running server uses that process. Whether a document can do this at all is not known. A closed door is no guarantee.

- **Send out.** It can send what it knows over the network. In the tests of TIMPU1S15 a made-up secret of 32 bytes, read from a file, arrived at a UDP server of the test, by a datagram and as a name in a DNS question. UDP, DNS questions, listening and the raw handles for TCP and unix sockets are open.
- **Know the document** it is reading, so that document could be sent to a stranger.
- **Reach the database's door.** By the raw handles it connects to the database's port and socket file. No log-in was tried; it is handed no password.
- **Files by path through the native canvas.** Closed, in JavaScript only: the canvas's `src` by a path, `registerFromPath`, `loadFontsFromDir`, `loadSystemFonts`, `savePng` over a file, and loading other native code (`test/doors.test.ts`). With those closings taken away, a picture was read by its path, a file was overwritten, and a compiler on the disk (`@swc/core`) quoted a made-up key out of the caller's environment. So whoever gets around the JavaScript, or takes over the canvas's native code, has the rights of the server's user: it can read the server's files and keys, with those the data of customers, and write over files.
- **`node:vm`** runs program text of its own. `eval` and `new Function` are refused.
- **Start a program.** By ordinary means refused by Node. A program part loaded from the machine could perhaps do it; that loading is closed in JavaScript only, and nobody has tried it past that. A program it did start would not be ended with it.
- **Memory.** It is ended at a mark of 471 MB. It can pass 512 MB while the server is busy: 645 MB was the most seen, with the server held 50 ms at a time (up to 631 MB in the reviewers' own runs of that kind; 468 to 492 MB with nothing holding the server on purpose). Measured, not guaranteed.
- **A child whose caller is gone.** An endless loop ends by itself about a second after the time for a page. Two known kinds stay: a loop in the first part of a callback that Node calls, until something ends it, and a call into native code, for as long as it takes. A harmful document that has taken the process over could choose either, or get around the clocks (not tried). While the caller is there, it is ended after 5 s without a finished page and 12 s in all.
- **A link** that already lies in a readable folder is followed wherever it leads; the process cannot make one. It can set the priority of its caller.

What it cannot do, in what was tried: start a process or a worker or write a file from JavaScript by ordinary means, read another file of the server from JavaScript, or use the ten closed doors. It is handed no key and no setting, and nothing of the document or the company is in its command. None of the 38 attacks of TIMPU1S17 gets through now, nor did what the reviewer of TIMPU1S18 ran. One gap was found by TIMPU1S17 in the check of the page pictures (five forged pictures were decoded) and closed in that step. Not tried: `module.register`, other events of `node:async_hooks` than `init` and `before`, `node:diagnostics_channel`, making the closing of the canvas fail half-way, and taking over the canvas itself. The server still decodes the picture of each drawn page; a harmful picture of the right form is not ruled out. The machine our product runs on was not looked at.

What moving the reader outside the server would remove (its own machine or user, no keys, its network closed): sending out, if the host really closes its network (its promise until tried); reaching the database, if it cannot be reached from there; reading the server's files and keys and writing over its files, as there are none; harm to the server by too much memory or a reader that stays. What stays: it knows its own document, can give wrong text and can send a harmful picture on to the person who looks at it. Cutting the pictures in the reader too (15.1, point 3) takes the decoding out of the server. Of this design nothing is built or tried.

## The caller decodes

The caller decodes: `cutBands`, `wholeImage` and `cropPlace` decode the JPEG of a drawn page in the caller's own process with the native canvas. Before it, `checkImage` holds the start, the size of the header against the frame, the pixel limit, the bytes and `oneBaselineJpeg` (one whole baseline JPEG with only the markers our encoder writes), and after it the last row (TIMPU1S17). A decoder fault inside that form is not covered.

## From TIMPU1S18

Production: it shares no process; `readDocument` (`src/read.ts:28`, closed at `:32`) and `drawPage` (`src/pictures/draw.ts:45`, closed at `:58`) open a reader for each call, whose `#open` starts a process (`src/process/parent.ts:431`, `spawn` in `src/process/host.ts:120`) and whose `close` ends it and waits until it is gone (`parent.ts:419-425`), so each later call with `resume` and each drawn page has its own; inside one call a second process goes on only after a page ended the first, with the same document. No code outside the package calls it yet.

Once red: packages/intake-docs/test/word.test.ts, "is too large with more than 300,000 elements in all parts": 0 of 20 runs red since

Once red: packages/intake-docs/test/pictures.test.ts, "pictures in a PDF > just under maxPixels": 0 of 20 runs red since

Once red: packages/intake-docs/test/hostile.test.ts, "an attack > PDF: four slow pages": 0 of 20 runs red since its repair; before it 0 of 20 alone, but 1 of 20 runs of the whole package

Runs since: the counts above are those of TIMPU1S18. TIMPU1S19 and its review ran other test files of the package, not these three. In this step the three ran three times, in the two runs of the whole package by `timpu1-checks.mjs tests` (one worker, then default workers, both exit 0) and in the full `pnpm verify`; none was red.

## Limits of hidden text that stay

- D8: HTML is not drawn, so text under another element, pushed out of a small box or over a picture of its own colour is given as ordinary; so is what only a linked style sheet or `@import` hides. Text hidden for some widths of a screen is given, as TIMPU1S12 decided. A PDF font can draw other letters than its text says; larger letters can lie over a text, or under it in its own colour.
- From the review of TIMPU1S16: letters cut out of a background in a box less high than the text are given as ordinary text.

## Design gaps

Design gaps: by name, from the reports. "Open:" lines of those reports say 0 high and 0 medium, not counting design gaps.

- `MAX_CELLS`, `MAX_ITEMS`, `MAX_COLUMNS`: limits 10.1 does not have (S01B).
- `ReaderRunner` as a second parameter; a text table without a header; the size of a text page; what `maxChars` counts (S04).
- The plain body of an e-mail is read when the HTML has no table; a shown picture outside `multipart/related` is an attachment; no `encoding_guessed` for an e-mail; a calendar attachment is rewritten (S05).
- A hidden paragraph mark; what is not detected as hidden in Word; the search for the next zip entry; zip64 Word files are `unknown_format` (S06).
- A table over pages needs stricter rules than 10.1; the made-up `text` PDFs hold no found table (S08).
- `drawPage` has no result code; 12,000,000 pixels of a drawn picture; pictures over `maxMemory`; a picture pdf.js cannot decode is left out without a notice (S09).
- Combined selectors (closed by S16); a PDF font that draws other letters; the plain and HTML bodies differ (noticed since S16) (S12).
- What the process can still reach; the hosted build must bring the sources as files (S14).
- The memory limit did not hold as written; other native code and the raw handles to the database (S15).
- The HTML and Word limits of S16 (not drawn, linked sheets, screen widths, closed `<details>`, `all: revert`, `w:position`, short lines in `bodies_differ`).
- A decoder fault; UDP, DNS, listening, raw handles; no true memory bound under 512 MB (S17).

## Checks changed

Checks changed: TIMPU1S14 allowed the one file in `script-sandbox` and in the allow list of `egress-only` (the owner's decision), TIMPU1S15 and S17 worded its reason, and TIMPU1S01 added the package to `layout.mjs` and two packages to `pins.mjs`.

```diff
diff --git a/tools/checks/egress-allow.json b/tools/checks/egress-allow.json
index 5f8db6ed9..cbf2d7c85 100644
--- a/tools/checks/egress-allow.json
+++ b/tools/checks/egress-allow.json
@@ -66,5 +66,9 @@
   {
     "file": "packages/inbox-widget-client/src/browser.ts",
     "reason": "the entry of the website chat's script (TWEMS04): it runs in the visitor's browser, never on the server, and calls only the given API through the page's own fetch"
+  },
+  {
+    "file": "packages/intake-docs/src/process/host.ts",
+    "reason": "the reading process of documents (design part 40 D14; allowed by the owner on 22 December 2026): starts one Node child process from a fixed list of arguments, with an empty environment; host.ts itself makes no call. In the child, Node's permission model refuses JavaScript writing to files, reading others, processes and workers, but not native code; the canvas's own functions that open files by path, loading other native code, and connecting (net, tls, http, fetch, WebSocket) are closed in JavaScript only, so code that gets around it or takes over the canvas's native code has the rights of the server's user, its files and keys included; UDP (dgram), DNS questions (dns), listening and raw handles stay open; memory is looked at from outside and can pass maxMemory while the server is busy (492 MB measured with the server free, 645 MB with it held for 50 ms at a time, of 512); the time limit is counted in the child too, but does not reach native code that does not return"
   }
 ]
diff --git a/tools/checks/layout.mjs b/tools/checks/layout.mjs
index 846bd92f5..8aee00da9 100644
--- a/tools/checks/layout.mjs
+++ b/tools/checks/layout.mjs
@@ -13,6 +13,7 @@ const expected = {
     'experiments',
     'ui',
     'i18n',
+    'intake-docs',
     'db',
     'jobs',
     'records',
diff --git a/tools/checks/pins.mjs b/tools/checks/pins.mjs
index 36247286b..10088e6ee 100644
--- a/tools/checks/pins.mjs
+++ b/tools/checks/pins.mjs
@@ -145,6 +145,10 @@ const allowedMajor = {
   // SHA-256 of the rollup definition hash of @erp/records, browser-safe (TS9MS02, design part 32
   // 2.7; MIT, no dependencies), and of the value hash of @erp/settings-registry (TSETS01).
   '@noble/hashes': '2',
+  // Word files of @erp/intake-docs (TIMPU1S01; MIT), its text recognition left out by an override.
+  officeparser: '8',
+  // Draws PDF pages and re-encodes pictures in @erp/intake-docs (TIMPU1S01; MIT).
+  '@napi-rs/canvas': '1',
   // Zone offsets (only tzOffset) of @erp/intake (TIMPKS01; MIT, no dependencies).
   '@date-fns/tz': '1',
   // UTC context for date-fns parsing in @erp/intake, free of the process's zone (TIMPKS01; MIT).
diff --git a/tools/checks/script-sandbox.mjs b/tools/checks/script-sandbox.mjs
index a47040ab3..15202f30a 100644
--- a/tools/checks/script-sandbox.mjs
+++ b/tools/checks/script-sandbox.mjs
@@ -1,10 +1,10 @@
 // The local stand-in of the script sandbox and process spawning stay out of production code
 // (design section 5, spec Q19.7). It complements `egress-only` (which refuses child_process in
-// server code outside its allow list): this check is stricter, one file only. It fails on an
+// server code outside its allow list): this check is stricter, two files only. It fails on an
 // import, `export ... from`, `require(...)` or literal `import(...)` of
 //  1. `@erp/script-sandbox/testing` in any file of apps/** or packages/** outside test code, and
 //  2. `child_process` or `node:child_process` in packages/*/src, apps/*/server, apps/*/api,
-//     apps/*/src and apps/worker, outside the one file named in CHILD_PROCESS_HOME.
+//     apps/*/src and apps/worker, outside the two files named in CHILD_PROCESS_HOMES.
 // Comments do not count, nor do strings that are not the argument of an import. Test code is
 // decided by `isTestPath` of lib.mjs, the rule `egress-only` uses.
 import {
@@ -21,9 +21,15 @@ import {
 const root = rootFromArgs();
 const TESTING = '@erp/script-sandbox/testing';
 const CHILD_PROCESS = new Set(['child_process', 'node:child_process']);
-// The one file that spawns the local stand-in process (T19AS06); no other file of the scope
-// imports child_process, so nothing else is excused.
-const CHILD_PROCESS_HOME = 'packages/script-sandbox/src/local.ts';
+// The files that spawn a process, each by its full path; no other file of the scope imports
+// child_process, so nothing else is excused.
+const CHILD_PROCESS_HOMES = new Set([
+  // The local stand-in process, for development and tests only (T19AS06).
+  'packages/script-sandbox/src/local.ts',
+  // The reading process of documents, in production too: the owner allowed this one file on
+  // 22 December 2026 (docs/DECISIONS.md, track TIMPU1; TIMPU1S14).
+  'packages/intake-docs/src/process/host.ts',
+]);
 
 /** Production code that may not spawn processes. */
 function inSpawnScope(rel) {
@@ -66,8 +72,10 @@ for (const rel of sourceFiles(root, { extensions: codeExtensions })) {
     const where = `${rel}:${lineOf(text, at)}`;
     if (name === TESTING) {
       errors.push(`${where}: imports ${TESTING} outside test code`);
-    } else if (CHILD_PROCESS.has(name) && inSpawnScope(rel) && rel !== CHILD_PROCESS_HOME) {
-      errors.push(`${where}: imports ${name}; only ${CHILD_PROCESS_HOME} may spawn processes`);
+    } else if (CHILD_PROCESS.has(name) && inSpawnScope(rel) && !CHILD_PROCESS_HOMES.has(rel)) {
+      errors.push(
+        `${where}: imports ${name}; only ${[...CHILD_PROCESS_HOMES].join(' and ')} may spawn processes`,
+      );
     }
   }
 }
```

## For the chain session

For the chain session:
1. Wall time is 57.8 s, under 60 s.
2. Design gaps still open for the server's track: the server decodes drawn pages (15.1, point 3); no memory bound under 512 MB; HTML is not drawn; a PDF font that draws other letters.
3. `autobuild/CHAIN_D.md`, "The reading process (TIMPU1)", still has the old text (TIMPU1S19).
4. `docs/design/part-46.md` line 612 says TIMPU1 reads in its own process once D12 is answered; part 40 section 15 wins. `docs/design/part-45.md` line 30 lists the package as "branch TIMPU1" (TIMPU1S19).
5. `autobuild/FINDINGS.md`, the line of TIMPU1S17, says only the reader outside the server removes a decoder fault; that needs the pictures cut there too (TIMPU1S19).
6. `intake.documents` is not in the list of feature keys; the track that adds it adds it switched off.
7. When a server imports the package, `.dependency-cruiser.cjs` names its entries; the hosted build brings `src/`, `package.json`, the dependencies, pdf.js's folders and the canvas binary.
8. TIMPU has to show `hidden_unsure` and `bodies_differ` to the model and the person; the shapes of 10.1 grew by `maybeHidden` and those two codes (TIMPU1S16).
9. Production should not carry compilers or bundlers beside the reader (TIMPU1S15).
10. TIMPU1-F3 is open in `autobuild/FINDINGS.md` (a `pdf-runs` case once over its 5 s on a slow container).
11. `prune-test-tenants --all` deleted 0 and failed 66 on the local database (`relation "platform.api_key_hours" does not exist`), leaving 67 closed tenants; the verify run passed all the same.

## Done when

- **Documents, items 2 to 7:** `docs/KPI_LOG.md` (rows KIMP31, KIMP32), `docs/ARCHITECTURE.md` (the line in section 2, the point below it, "Reading documents (track TIMPU1)"), `docs/HOWTO.md` ("Add a kind of document"), `docs/BUILD_REPORT.md` ("Final build, track TIMPU1"), `docs/DECISIONS.md` (four lines `TIMPU1S13`; the packages, HEIC and officeparser lines stood already). Only added lines. `THIRD_PARTY.md`: no row missing (the two font files, `html-colors.ts`, `pdf/glyphs.ts` have theirs).
- **The report's lines** are those printed by `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S13` (`.tmp/timpu1-tests.log`), exit 0.
- **The gate note's commands:** `guard` (`nothing out of bounds`), `tests`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `report` and `final`: run after this file was written, exit 0. The full `pnpm verify`: exit 0, `verify: ok in 2696.9 s`; `Test Files 2357 passed | 34 skipped (2391)`, `Tests 96034 passed | 63 skipped (96097)`. The skipped ones are the repository's own; the package has none. The clone is full (`git rev-parse --is-shallow-repository`: `false`). `accept:run` is the gate's.

Deviations: `Speed:` is written with a label before each of the three figures.

Skipped: none.

Rule 14: documents only; nothing searched, nothing copied.
