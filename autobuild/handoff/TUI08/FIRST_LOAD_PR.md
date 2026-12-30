# TUI08: the first load of the client is 10 kB smaller

First load 349.98 to 339.98 kB of 350 (gzip, `pnpm bundle:report`). No limit was moved.

**What is loaded later**
- The library that draws the short messages: when the browser is idle, or with the first message.
- The code that makes the PDF of a page: with the first print.

**What a user sees**
- Nothing, as long as the library comes. When it is late or gone, the app draws the message itself, above every dialog, until the library takes over.
- A failed load that nobody waits for shows nothing and is tried again. The refresh prompt comes only when a message waits, the server answers and a second try still finds no file.

**Checked**
- 77,905 component tests; 16 of 16 browser tests on the production build (`pnpm test:pwa`, six of them new); the journeys of messages (nonpayment, plan and settings) and print; typecheck, lint, check.
- K6, navigation p95 (limit 150 ms), two runs each: 89.5 and 85.7 ms before, 96 and 77.3 ms after.
- Two independent readings: `autobuild/archive/TUI08/reports/TUI08-first-load.review.md`.

**One existing test changed:** `e2e/pwa/pwa.spec.ts`, "no file of the build is lost", now waits at each of its 30 loads until the message library has come; the next navigation cut it off. A library that never comes fails the test.

**Not checked:** a whole local verify (GitHub's run is it), Firefox and Safari, a real screen reader, a real release under a running page. K1 was not run: no server or data code is touched.

**Also in it:** the archive of track TUI08 (`autobuild/archive/TUI08`, with `NOTES.md` on what its state file does not say), and chain D's records, 1dd82be5a6 (documents only).

Deploy: nothing.
