# Review of TIMPCS05 · The operations

Verify: tests of the changed parts, typecheck, lint, check exit 0

The two repairs of the earlier review were in the working tree when this one began. Both were read as critically as the rest and are kept unchanged; nothing further was found to repair.

## Found and repaired

1. **Should be repaired before release (a hidden object and a role could be told).** For a person who may not open the builder, `ops` worked out the needed rights on the whole published configuration
   and only the problems on what they see. So `not_allowed` instead of `nothing`, or `customize` among what is missing, told them whether a hidden object still exists and whether a role lacks a rule.
   Now `opsFor` in `packages/server/src/intake/setup.ts` answers them wholly from what they see. Whoever has the feature `builder` and one configuration grant is still judged by the whole
   configuration, which `builder.draftGet` shows them under the same condition. Nobody else can be handed an operation: any operation needs `builder` and `config.publish`, and who has both may open it.
   Test: `not_ready: ... a made object that is hidden is one that is gone, and no role is told`. Seen here: with the whole configuration used for everybody, it and the test before it fail; put back.
2. **Test only.** `'intake.core': true` in `FEATURES` of `packages/server/test/intake/setup-ops.test.ts`. The plan `isolation` gets its features from `createWorld` (`isolation/world.ts`), which this file
   does not call, so on a database where no other suite had made the world the feature was missing. No check is weakened. By reading only: on this machine the plan already holds the feature, so the
   file passes without the line too, and the failure was not reproduced.

`docs/ARCHITECTURE.md` (row `intake.setup`) and one line in `docs/DECISIONS.md` say the first.

Changed after the whole run:
- `packages/server/src/intake/setup.ts`
- `packages/server/test/intake/setup-ops.test.ts`
- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md`

## Checked

- **Order and state:** set-up refusals, then rights and preview, then problems, `nothing`, and only then the draft. The reading of the draft is counted in a test: 0 for every earlier answer.
- **Size and timing:** `not_allowed` is the same byte for byte with and without a colleague's draft (case 54). How full the workspace is goes only to who may open the builder. Timing was judged by
  reading, not measured: no draft is read before the rights hold.
- **A draft that is open on an older version:** would be answered `CONFLICT` instead of `draft_open`. By reading, rollback, upgrade and restore move the draft's base version with the published one.
- **`own`:** by reading, a removed object, another key, kind or body, and an operation left out in the middle all make it `false`; the tests cover a removal, a body and the left-out operation, and
  both storages of the configuration.
- **Not every refusal was taken out again.** The builder's report lists its own; here only the one under 1 was.
- No file copied, no dependency added, no frozen contract file changed, no protected path changed. No stub or placeholder found.

## Commands

- `timpc-checks.mjs tests .../setup-ops.test.ts 22 ...` with all names of the brief: 23 tests passed, exit 0.
- `timpc-checks.mjs cases 53 54 55 57 58`: exit 0.
- `isolation/intake`, `procedures-valid`, `parity`, `matrix`, `contract`: 5 files, 341 tests passed, exit 0.
- `timpc-checks.mjs static`: typecheck, lint and check exit 0. `typecheck` answered in 0 s, so from its cache.
- No whole `pnpm verify`, as the orchestrator asked: it runs one over the final files.
