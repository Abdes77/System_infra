# Review of TWEMS04

One test did not prove what it claims; fixed. The script and its build tool needed no change.

## Found and fixed

1. **Medium: `bundle-no-storage:` never tested a `localStorage` that throws** (`tools/build/test/widget.test.ts`). The throwing getter sat on
   the object given to `createContext`. `node:vm` calls such a getter but swallows what it throws, so the script read `undefined`: the "throws" case
   was the "absent" case twice. With the `catch` in `src/browser.ts` changed to rethrow, all 9 tests still passed. The getter now sits on the
   context's own global object, and the test first checks that reading `localStorage` in the page really throws (or is absent). With the same change to
   `src/browser.ts` the case now fails with `SecurityError`; with the real code it passes, so the code was right, only unproven.

## Seen, not changed

- `VanyreWidget` also has `__esModule`, not enumerable, which esbuild adds for `format: 'iife'` with `globalName`. The brief fixes these options, and
  `Object.keys` gives `createClient` alone. The builder's "its only member" is true for enumerable members only.
- The fallback for an absent `localStorage` in `src/browser.ts` has no test of its own effect: without it `src/store.ts` keeps the token in memory
  just the same. Harmless.

## Checked, no change needed

- `src/browser.ts` against the brief: one export, `fetch` and timers called as members of the page, `Date.now`, nothing done at load. Tried by
  changing the code for a moment, each caught by a test: a detached `fetch`, a detached `setTimeout`, a timer set at load, a second export.
- `tools/build/widget.mjs`: the options of the brief, no file written by `bundleWidget()`, gzip level 9. With the budget lowered for a moment to 5 KiB the
  command prints the KW2 line and exits 1. The output is ASCII only, so the charset of the customer's page does not matter.
- One egress entry with its reason; both `THIRD_PARTY.md` rows and head comments match the port source; lockfile and workspace file unchanged;
  `dist/` is git-ignored. No secret, no scope of another step, no frozen contract file changed. The report has no `outside red` line.

## Commands run after the fix, all exit 0

- `pnpm build:widget` (`KW2: 5425 bytes gzipped of 15360`)
- `node autobuild/steps/twem-checks.mjs code TWEMS04` (362 tests in 9 files, `widget.test.ts` among them)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `node tools/checks/egress-only.mjs`, `pnpm check:licences`

No full `pnpm verify`, as `TWEM-verify.md` tells reviewers. The builder's record of the full run is from before this change to the test.
