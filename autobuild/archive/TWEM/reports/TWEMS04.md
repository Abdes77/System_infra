STATUS: DONE

# TWEMS04: The script: `pnpm build:widget`; group A closed

`packages/inbox-widget-client/src/browser.ts` is the script's entry (`createClient({ baseUrl, key })`); `tools/build/widget.mjs`
bundles it (`bundleWidget()`, and as a command `packages/inbox-widget-client/dist/widget.js`). `dist/` is git-ignored; no route serves it.

KW2: 5425 bytes gzipped of 15360

## Done when

- `pnpm build:widget`: exit 0, prints `KW2: 5425 bytes gzipped of 15360`.
- `pnpm test tools/build/test/widget.test.ts`: `Test Files 1 passed (1)`, `Tests 9 passed (9)`; tags `bundle-size:` to `bundle-same-twice:`.
- `node tools/checks/egress-only.mjs`: `egress-only ok: 3215 files read, ... 17 allowed`. `pnpm check:licences`: `licences ok: 809 packages`.
- `node autobuild/steps/twem-checks.mjs code TWEMS04`: `362 tests in 9 files`, `code TWEMS04 ok`.
- Group A closed: the package exports `.` (the client, its error and types) and `./testing`; `src/browser.ts` is an esbuild entry only, not an
  export. No dependency at run time, no dependency added, no leftover file; the catalog and the lockfile are unchanged.
- Full verify: `twem-checks.mjs verify TWEMS04`: exit 0 after 1417 s, 1532 test files, 57983 tests; typecheck, lint, check ok.

Rule 14: nothing generic in this step (`esbuild`, already installed, does the bundling)
Copied files: tools/build/widget.mjs, tools/build/test/widget.test.ts (owner's own code, rows in THIRD_PARTY.md); src/browser.ts is new
Verify: exit 0

Plan changes needed: pause until main with TINB2 is merged, then compare TWEMS05 to TWEMS08 with the code (autobuild/PLAN_REVIEW.md, "The pause")

For group B:
- To run the script in `node:vm` a test must give the context `AbortController`, `URL` and `URLSearchParams` besides `fetch`, the timers and
  `localStorage` (`createPage` in `tools/build/test/widget.test.ts`). With a host `fetch`, a body that is no JSON is told apart by
  `instanceof SyntaxError`, which fails across the two realms (`unreachable` instead of `server`); in a browser there is one realm.
- After a list that moved the cursor and brought something new the client asks again at once, so one timer can lead to two lists.
- The script starts with `"use strict";var VanyreWidget=`; `VanyreWidget.createClient` is its only member.

Deviations:
- The memory storage is used also when `localStorage` is absent or null, and an over-budget script is still written before the exit 1
  (docs/DECISIONS.md, one line `TWEMS04:`). The tests of TWEMS01 needed no change: they already exempt `src/browser.ts`.

For autobuild/UI_DEFERRED.md: TWEM, TWEMS04: a route or CDN for `widget.js`, the embed snippet and a version in its address come with the
chat screen, which calls `VanyreWidget.createClient`.

Skipped: none (no check in a real browser belongs to this step)
