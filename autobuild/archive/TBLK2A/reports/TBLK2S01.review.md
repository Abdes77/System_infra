# TBLK2S01 · Review

Three problems found, all fixed. No frozen contract file was changed by the step or by this review, `autobuild/steps/tblk1.sh` and `tblk2.sh` are untouched, and no file was copied from elsewhere.

## Found and changed

1. **A whole input that is a map, a set, a date or a file passed as an empty one** (medium: strictness, no data leaked). The builder closed this for `params` but not for the input around them. For a view whose params are all optional, a fixture router over HTTP answered 200 to a map with `tenantId` and `limit: 999`, to a set, to a date and to a plain-text body. The brief says the input is strict too.
   - Fix: `checkInput` in `packages/api-contract/src/schemas/views.ts`. The answer is `VALIDATION`, path empty, code `invalid_type`.
   - Tests: five rows in `packages/api-contract/test/views.test.ts` (list, map, set, date, file; the list was refused before), and three over HTTP in `packages/server/test/module-views/inputs.test.ts`.

2. **The test of the three sets did not notice a view of scope `public`, one with `lockExempt` or one with a `quota`** (low today, no view exists). `viewProcedure` refuses these, but a view written with plain `procedure()` would have passed, and the isolation suite accepts a public procedure.
   - Fix: `differences` in `views.test.ts` checks the three members too, with a fixture for each.

3. **`viewInput` did not do what its comment and `docs/DECISIONS.md` said** (low). Optional params "have to be named too", but only a missing `params` function was refused, and the step's own test left the optional `day` out unnoticed. An id left out there is one no attack case tries.
   - Fix: the input throws for each param it does not name; null stands for one not used. It is checked when it runs, because no tsconfig includes `packages/server/test`, so a type there holds nothing.
   - The test that left `day` out now names it, and a new one proves the refusal.

One line was added to `docs/DECISIONS.md` for 1 and 3.

## For the next steps

- S03 to S06: name every param in `viewInput`, for example `staffOnly: null`.
- Types in `packages/server/test` are not checked by `--only typecheck`: a `@ts-expect-error` there proves nothing.

## Looked at and left

- `viewProcedure`: scope and effect cannot be overridden, the five members are refused by type and when it runs, and the result is no builder.
- `viewRouter`: only the refusal of the view's own input is changed; the request path and the assistant's door give the same answer; nothing that was sent is repeated.
- An unknown member inside `filter` is dropped and not refused, as in `records.list` today; the brief asks for that shape.
- `limit` has no default in the contract (recorded by the builder). The brief's 25 is therefore for the makers of S02 and S03 to apply.
- S02, S03 and S06 were read against the interfaces: they fit without changing a member. S04 and S05 were not read.

## Commands

With the final files:

- `pnpm test packages/api-contract packages/module-registry`: 622 passed
- `pnpm test packages/server/test/module-views packages/server/test/billing-stage packages/server/test/assistant/rules.test.ts`: 188 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Run after fixes 1 and 2 and before the last edit of 3, which touches only the helper `viewInput`, its test and a line of `docs/DECISIONS.md` (no isolation input uses the helper yet):

- the three `isolation/procedures*.test.ts`: 1298 passed
- `pnpm check:contract`: 1010 procedures compared, ok; `pnpm check:imports`: ok
- `pnpm bundle:report`: shell 342.57 kB, the number the builder had before the step; no text of the step in `apps/client/dist/assets`

`pnpm verify` was not run, as the brief says.
