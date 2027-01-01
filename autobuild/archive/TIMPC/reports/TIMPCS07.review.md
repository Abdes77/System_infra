# Review of TIMPCS07 · The whole way (KIMP44)

Verify: tests of the changed parts, typecheck, lint, check exit 0

Changed after the whole run:
- packages/server/src/intake/setup.ts
- packages/api-contract/src/contract/intake/setup.ts
- packages/server/test/intake/setup-client.ts
- packages/server/test/intake/setup.test.ts
- docs/DECISIONS.md

No frozen contract file and no path of "protect" was changed.

## Found and repaired

1. **High: a set-up nobody could finish any more** (`packages/server/src/intake/setup.ts`; the build's report says the walk found no defect). A new record type is published, and before `settle` a colleague rolls the version back.
   `settle` was then `not_published`, `ops` was `ready` with the same ids, and `builder.publish` refused them with `exceeds_own_rights` (D15), on every new start and with a draft left open. `propose` did not help: it gave fresh ids only after a settled round.
   Now `ops` answers `not_ready` with `id_taken` for such a record type, after `not_allowed` as before, and `propose` gives new ids to what was published once and is gone. New fields on an existing record type could be published again before, and still can.
   Both forms a version is stored in are read (documents and rows). The contract's comment on `not_ready` says so; its schema is unchanged.
   Test: `colleague: rolls the version back before it is settled ...`, once for each form; the end equals the uncut one.
2. **Medium: the client stopped for ever at `not_ready`** (`setup-client.ts`). The contract and D17 say to propose again. When a colleague published a stage "Quote sent" between `ops` and `draftApply`, the client ended with `not_ready`, and so did every client after it.
   It now proposes once more and stops only when that does not help.
   Test: `colleague: publishes a stage the set-up was to make ...`: their stage is used, and there is one of that name.

## Checked

- **Is the client honest?** Yes. It uses only what `send` answers and what a person says, holds nothing between two lives, and reads no server module (types only).
- **Would the tests notice?** Each taken out once and put back:

| Taken out of `setup.ts` | What failed |
| --- | --- |
| `ops` recognises its own draft | 3 `cut:` tests |
| `id_taken` in `ops` | the rollback test |
| the new ids in `propose` | the rollback test |
| the versions stored as documents, or those stored as rows | the rollback test |
| the first look of `settle` for a settled set-up | nothing: the second look, after `version`, gives the same answer |

- Tried by hand, no defect: cut after `builder.draftDiscard`; its answer lost.
- `Done when`: the gate's command `28 tests passed`, exit 0 (5 `KIMP44:`, 17 `cut:`, 6 `colleague:`); `cases 53 54 55 56 57 58` exit 0; `static` exit 0 (typecheck 113 s, lint 90 s, check 226 s).
  Also run: all `setup*.test.ts`, `whole-path`, `plan` and the tests of `packages/api-contract*`: 670 passed.
- `KIMP44: 3 types, 10 fields, 13 options, 17 cuts, 0 open, 0 doubled`
- Not run again: the file in a database without the rows of plan `isolation`. The workspace and its features are as the builder tried them.

## Left as it is

- **For the chain session** (`packages/server/src/intake-setup/**`, not to be repaired here): when a colleague publishes a record type "Product" between the proposal and `draftApply`, the set-up still makes its own, and there are two of that name. An option in the same case is `stale`; a record type is not. I did not try a field.
- **For TIMPCS07a:** the client may now call `propose` a second time in one way, at `not_ready`. The build's note on `crmPlace()` and the hints still holds.
