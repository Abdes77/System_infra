# Review of TIMPVWS01 · The joints

No wrong behaviour was found in the step's code. Three gaps in what guards it were closed. No protected path and no frozen contract file was changed, nor by the step.

## Found and changed

1. **Minor, later steps: the shape of `ReadState` in `state.ts` could drift from the runner's.** The strict shape repeats the members of `ReadState` (`sources/define.ts`), and the result is cast. A member added there later would have passed the typecheck, and every saved place would then be refused as damaged.
   - The shape now `satisfies Record<keyof ReadState, z.ZodType>`. Tried once with a member more in `define.ts`: the typecheck fails at that line.
   - New test in `ask.test.ts`, `round trip: takes every state the runner hands on, as it is`: the states come from `readSlice` itself (after each page, at the end, after a 429 and a 401), not made by hand as before.
2. **Minor, test: a key in `order` that has no object** was not covered when both counts are equal. With that check taken out, all tests passed. One case added under `damaged:`.
3. **Minor, test: the length of connector, host and pin** in `binding` had no test. Three cases added under `damaged:`.

Files changed:
- `packages/server/src/intake/connected/state.ts`
- `packages/server/test/intake/connected/state.test.ts`
- `packages/server/test/intake/connected/ask.test.ts`

## Refusals taken out once

64 changes, one at a time, in `state.ts` (40), `ask.ts` (13), `reader.ts` (8), `kind.ts`, `store.ts` and `uploads.ts`; most take a check out, the rest alter one. Each was put back. A test failed for all but five:
- Two were the gaps 2 and 3 above; tried again after the change, a test fails for each (connector, host and pin one by one).
- Three change nothing that can be seen, so no test was added:
  - `cursor === at.cursor` in `askPage`: the runner refuses the same cursor first; the brief asks for the check here too.
  - `Object.hasOwn` for `now.object`: the records have no prototype.
  - `Object.hasOwn` in `memberOf`: what a prototype gives is not a valid `since`.

## Checked without a finding

- The interfaces against the brief, and against the briefs of S02, S03, S04 and S04a, which use them. `askPage` hands back no place when it stops, so refusals a day old stay in the saved one; S04's brief sets them to 0 when a run goes on.
- The notices of the eight sources against `DECIDING_NOTICES`: the six codes added are right, no other one was missing. `board_too_long` comes with `too_large`, so that object is never `done`.
- `readerOf` is bound to the tenant and orders by time, then id. `createProject` writes both kinds under the same limit, and the vendor's label is not in the log.
- The changed test of `airtable-harden.test.ts` asks for more than before; no other test of that file was changed.
- `grep -rn "sources/table" packages` finds nothing. Added and removed lines: `run.ts` 1 1, `define.ts` 1 1, `store.ts` 9 5, `uploads.ts` 2 0.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Left as it is

- `docs/ARCHITECTURE.md` still has the row of `sources/table.ts`; the builder's report gives it to S08.
- A vendor's cursors made wholly of control characters can go over `RUN_STATE_MAX_BYTES`. The save is then refused, not cut; the builder's report says so. The brief asks for characters of three and four bytes.

## Commands after the changes

- `timpvw-gate.mjs tests` with the eight files and the names of the plan: `198 tests passed`, `timpvw-gate tests ok`.
- `timpvw-gate.mjs static`: typecheck, lint and check each `exit 0`, `timpvw-gate static ok`.
- No whole `pnpm verify` was run: the brief forbids it to the reviewer; the track session runs it on the commit.
