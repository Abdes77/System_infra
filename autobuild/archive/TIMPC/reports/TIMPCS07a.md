STATUS: DONE

# TIMPCS07a · The way back, and the way without the builder

`packages/server/test/intake/setup-back.test.ts` (new) has 13 tests. `packages/server/test/intake/setup-client.ts` got the way back, `takeBack`: it is given a project's id, reads `undo.next` of the view, makes that one call and looks again. The client can also ask a person what becomes of the items (`asks.choices`), only when `may` of the view says that something proposed may not be made. `crmPlace` takes the first person's role and whether the workspace has the builder. Three lines were added to `docs/DECISIONS.md`.

No product code changed: the walk found no defect in the files this step may repair. It found one outside them, below under `For the chain session:`.

The file alone takes 25 s, start-up included; its tests take 14 s of that.

Verify: github

## Done when

- **The gate's commands**:
  - `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-back.test.ts 11 ...`: `13 tests passed`, `timpc-checks tests ok`, exit 0. By name: 1 `taken back:`, 4 `cut back:`, 2 `colleague back:`, 2 `only a look:`, 2 `load stands:`, 2 `without builder:`.
  - `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup.test.ts 13 ...`: `28 tests passed`, exit 0.
- **Alone in a fresh database**: the 117 rows of plan `isolation` in `platform.plan_features` of `erp_test` were deleted, the file run (`Tests 13 passed (13)`), and the rows put back (117 counted).
- **`pnpm test packages/server/test/intake/setup-back.test.ts packages/server/test/intake/setup.test.ts`**: `Test Files 2 passed (2)`, `Tests 41 passed (41)`, exit 0.
- **Defects**: none to repair inside the track; one named below.
- **`node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58`**: `timpc-checks cases ok`, exit 0.
- **`node autobuild/steps/timpc-checks.mjs static`**, run once, last: typecheck exit 0 in 91 s, lint exit 0 in 85 s, check exit 0 in 205 s, `timpc-checks static ok`.

## Would the tests notice?

Each was taken out of `packages/server/src/intake/` once, the file run, and the code put back:

| Taken out | What failed |
| --- | --- |
| "already rolled back" in `undo` | 8 tests, all 4 `cut back:` among them |
| the load's hold in `undo` | both `load stands:` |
| `records_kept` told apart from `records_stand` | `load stands: undone, but the undo kept a record ...` |
| the comparison with the published version | `colleague back: published something else since ...` |
| fresh ids at `revert` | at first nothing: the client got new ids by proposing once more. `taken back:` now also asserts that no second proposal is made, and fails |
| the missing rights in `ops` | both `without builder:` |

Not tried: other parts of the server.

Tried by hand in a scratch file, since deleted, no defect: taking back while a colleague has a draft open (the draft stays, and the next set-up ends at `draft_open`); the way back and there again with versions stored as rows.

Deviations:
- `without builder:` first runs the client without an answer about the items, which ends at `not_allowed`; a second start with the choices settles the plan. The test then also takes that round back: nothing was published, so `revert` alone does it.
- A lost answer of `builder.rollback` is sent again as the brief asks, so the same content is published twice. The end is the same, with one version more.
- The set-ups are compared with the uncut one without the ids of what is not made yet, since `revert` gives new ones each time.
- Runs of a load and an undo, and the ledger row, are written as rows, as the brief says. The record itself is made with `records.create`; the ledger is removed by the real sweep with its clock 31 days ahead.

Skipped: none.

Rule 14: no search. The step tests this platform's own procedures and implements nothing generic; existing test helpers were reused (`makePlace`, `unchangedBy`, `addRun`, `contextOf`, `png`).

Plan changes needed:
- TIMPCS07b: its client is to let a person name an open item. `Choice` in `setup-client.ts` has no `label` yet, and `asks.choices` is asked only when `may` forbids something, so both need widening there. The rest of its brief fits.
- TIMPCS08, TIMPCS09: none.

For the chain session:
- **A rollback can silently take away a colleague's work** (`packages/api-contract/src/contract/builder.ts`, `packages/server/src/procedures/publishing.ts`; frozen for this track). When a colleague publishes between the client's `intake.setup.get` and its `builder.rollback`, the rollback goes through and what they published is no longer live. I saw it happen: their new record type was gone, and the client ended as if all was well. The client cannot prevent it, because `builder.rollback` takes only `toVersion`. The stores behind it already accept an `expectedVersion` and answer `stale_base`; the procedure does not pass one. An optional `expectedVersion` in that input would close it, and the view of a set-up would then have to give the version. The versions themselves are kept, so the lost content can be found again.
- No test was renamed.
