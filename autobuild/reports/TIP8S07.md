STATUS: DONE

A rollback that would take data of a module or a pack out of sight is refused in both stores with `layer_has_data`, whoever asks: when a layer leaves, and when it goes back to a version that lacks what holds the data. The builder's versions list and the staff undo page show the sentence.

## Done when

**The tests pass with the counts above.** The gate's own vitest command (`packages/config/ packages/server/test/procedures packages/server/test/industry packages/builder apps/admin packages/server-admin/test/{layers,upgrades,contract,rollouts}`), exit 0: `9027 tests passed, every label counted`.

| label | wanted | passed |
|---|---|---|
| `refused: storage 1` | 13 | 15 |
| `refused: storage 2` | 13 | 15 |
| `allowed: storage 1` | 6 | 6 |
| `allowed: storage 2` | 6 | 6 |
| `sentence:` | 6 | 6 |
| `callers:` | 1 | 1 |

The two cases more per storage: a unit of a class saved between the looks and found by the record index; a type that is there only with the module that leaves. Beside them: the order of the refusals, three looks and then `stale_base`, the count that stops above 1,000, a manifest that names an unknown table, `builder.rollback` over HTTP (the layer's name in the person's language; a person without the right gets 403 and no count), and `upgrades.rollback`, `tenantConfig.rollback` and `rollbackRollout` against a real refusal. The slowest new test took 0.63 s.

The case "a limit of the statement" is ended by PostgreSQL itself (SQLSTATE 57014, `pg_sleep`); the test shortens the limit to 40 ms and checks that the code had set at most 4,000 ms.

**The small checks pass.**
- `node tools/checks/record-tables.mjs`: `record-tables ok: 9609 files`
- `node tools/checks/imports.mjs`: `imports ok: 9111 files, 50778 imports`
- `node tools/checks/frozen.mjs`: `frozen ok: 61 frozen files match the manifest`
- `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: exit 0 each

**The tests of `packages/config`, builder rollback and staff upgrades pass unchanged otherwise.** They are in the run above; `git status` shows no existing test changed, only five new test files.

**`pnpm verify` exits 0**, run by me, detached, on the final code (`verify: ok in 3750.2 s`; `Test Files 3833 passed | 42 skipped`, `Tests 174612 passed | 92 skipped`; the skipped ones are not of this step):

Verify: exit 0
Verify time: 3750 s

This was the second start. The first (20:00 UTC) was killed when the machine restarted at about 20:32 UTC; no test had failed in its log up to there (kept as `.tmp/tip8s07-verify.interrupted.log`). It is not counted as a red run, and no file was red in either. After the restart PostgreSQL recovered by itself, `ensure.mjs` said `db ok`, and the verify was run again from the beginning. No file outside `autobuild/` and `docs/` changed after it.

Rule 14: nothing generic, no search

## What was built

- `packages/config/src/server/layer-data.ts`: `leavingLayersWithData`, `LayerHasDataError`, and what the two stores' `rollback` uses.
- `packages/records/src/presence.ts` (`@erp/records/presence`), with a rule in `.dependency-cruiser.cjs` that lets config import it from `layer-data.ts` alone.
- `packages/server/src/industry/layer-data-text.ts` with its catalog `locales/en.json`, and its four callers.
- A branch in `packages/builder/src/store.ts` and in `apps/admin/src/routes/upgrades/rollback.tsx`; the code's text for the rollout page in `packages/i18n/locales`.

Deviations:
- The full reads run outside the change, as asked, but the need for them is found under the lock: the change ends with nothing written, the reads run, the change starts again. That keeps a rollback that hides nothing free of queries, and keeps the earlier refusals first.
- The 4 s are one limit for all statements of a layer's read together.
- `LayerData` has an optional member `lowered`, which picks the sentence. A lowered pack gets the lowered sentence, not "Choose it again".
- The sentences have extra forms for one entry and for an unknown number.
- `presenceOf` answers a number and takes an optional `limit`; `valueCount` also takes `choices`; `indexedChoiceCount` is a third function of the entry. `valueStores` (records) and `metBy` (config) are exported for this.
- `procedures/tenant-config.ts` goes through `builder.rollback`, which has already made the sentence; its own call covers any other way there.
- Against `docs/design/part-48.md` D2, following the brief: a lowered layer is asked too; the sentences are the brief's (no "12 work orders", no "any version from 24 December", no button *Choose Vehicles again*); the third look after 60 seconds is TIP8S11.

The choices are the ten `TIP8S07` lines in `docs/DECISIONS.md`.

Skipped: none. No live check belongs to this step.

For the chain session:
- TIP8-F07-1: contract 7.15 does not name two things that are asked as well: parts of a staying module that are there only with a leaving one (`when`), and fields a layer puts on another layer's type. Whoever next changes the contract may add them.
- TIP8-F07-2: under the lock a class is seen only when its field has a ready record index, and a value of a pack's field is never asked there. A unit saved between the two looks without such an index passes until the later look of TIP8S11, which therefore has to ask everything.
- TIP8-F07-3: "any value in a field" includes calculated fields, so a pack with one on a type of a module is refused as soon as that type has a record with a stored result. If that is too strict, the rule needs a word in 7.15.
- TIP8-F07-4: `packages/api-contract-admin` drops the `message` of a refused tenant in a rollout's rollback, so that page shows the general text of the code, not the sentence. `rollbackRollout` already answers it; the contract needs one optional member (perhaps in TIP8S15b).
- TIP8-F07-5: `autobuild/state.json` was already changed in the working tree when this step began; it is not from this step.
