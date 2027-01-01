# Review of TIMPCS07a · The way back, and the way without the builder

One problem found and repaired, in the client of the tests. No product code changed, no frozen contract file, no path under "protect".

Verify: tests of the changed parts, typecheck, lint, check exit 0

## Found and repaired

1. **Low: the client reported a failure after it had finished** (`takeBack` in `setup-client.ts`). It tries at most four steps, but did not look at the view after the fourth. When `builder.rollback` was refused twice and then went through, the `revert` was the fourth step: everything was taken back, and the client threw the old refusal.
   The contract says to `get` again after each call. It now looks once more before it gives up.
   Tests: `cut back: builder.rollback is refused and is carried out at the third try ...` (fails with the client of before) and `... is never carried out: the client gives up and says why` (passes with both; it holds the limit of four tries). The refusals are made by the test's wire, not by the server.

## Checked

- **Is the client honest?** Yes. It uses only what `send` answers and what a person says, keeps nothing between two lives, and takes only types from server modules. When it asks about the items agrees with `needsOfItems` and `mayOf` of the server, read side by side.
- **Would the tests notice?** "Already rolled back" was taken out of `undoOf` once (only a round that made nothing still went on to `revert`): 8 of the 13 tests failed, all 4 `cut back:` among them. The code was put back. The other rows of the builder's table were not tried again.
- **`without builder:`** the numbers 2, 8 and 14 were counted again by hand from the plan and agree.
- **The defect the report names for the chain session** is there as described, by reading: the input of `builder.rollback` has only `toVersion` and `note`. I did not run the race.
- `Done when`: `setup-back.test.ts` `15 tests passed`, exit 0; `setup.test.ts` `28 tests passed`, exit 0; `cases 53 54 55 56 57 58` exit 0; `static` exit 0 (typecheck 105 s, lint 92 s, check 230 s).
- Not run again: the file in a database without the rows of plan `isolation`. The two new tests make their workspace as the others do.
- GitHub's run on the build's commit `0f33fdc6c2` had not ended when this was written: one job was running, the others were queued. Its result is not known to me.

## Left as it is

- **For the chain session**, to add to the defect above: sending `builder.rollback` again after a lost answer has the same gap. What a colleague publishes between the two would be taken away. The brief asks for the call to be sent again, so it stays; a screen should call `intake.setup.get` first, as the contract says.

Changed after the whole run:
- packages/server/test/intake/setup-client.ts
- packages/server/test/intake/setup-back.test.ts
