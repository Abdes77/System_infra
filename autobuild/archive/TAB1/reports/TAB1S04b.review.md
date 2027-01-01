# Review of TAB1S04b

One problem found and fixed.

1. **SHOULD, fixed: a kind whose `goals` is `async` and fails could end a hosted process.** `defineTestKind`
   refused such a kind (`goals: type`) and returned normally, but nobody handled the rejected promise. Node
   ends a process on an unhandled rejection, so the app could stop while starting. TypeScript refuses such a
   kind, so only a cast or untyped code gets there.
   - Fix: `packages/server/src/experiments/kinds.ts` handles the rejection where `goals` is asked. The kind is
     still refused as before.
   - Test: `goals that answer later, and fail` in the shared list of
     `packages/server/test/experiments/kinds.test.ts`, so it runs as a test process and as a hosted one.
     Before the fix the test command failed with unhandled rejections; after it, it passes.

Checked, nothing to change:

- Gates: outside a software test both answer `no_guard`, also for a kind opened earlier. The opening function
  throws there and is not exported by `index.ts`; `package.json` exports no path to it.
- Refusals: each one the brief names is there and tested in both kinds of process. Reading a broken kind,
  building the report and a failing reporter do not throw.
- Interfaces: the exported names match the brief; no star export, nothing ending in `ForTests`.
- Stand-ins: one per home of each sort; two users at once are safe.
- Duplicates: `checkTest`, `throttledReport`, `reportableError` and `reportError` are reused; no second copy found.
- `VITEST=` in `.env.example` is outside "Owns", but `check env-example` needs it. Empty, it changes nothing.

Known and left, as the brief defines it: a hosted app where someone sets `VITEST` or `NODE_ENV=test` counts as
a software test, so a faulty kind would throw there. No gate opens by that alone.

Run after the fix: `pnpm test packages/server/test/experiments` (2 files, 49 tests passed),
`pnpm check:imports` (ok), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each exit 0).
The full `pnpm verify` was not run again: `TAB1-common.md` leaves that to the next step. The record in
`TAB1S04b.verify.json` is therefore of the code before this fix.

No frozen contract file changed. No file was copied from elsewhere.
