STATUS: DONE

# TIMPCS07 · The whole way (KIMP44)

`packages/server/test/intake/setup-client.ts` (new) is the client: a function that gets a project's id, asks the server where the set-up stands and goes on from there. The same file has the wire it is tried on (it can be cut, lose an answer, or let a colleague act before a call), the workspace and the old system. `packages/server/test/intake/setup.test.ts` (new) has 25 tests. Three lines were added to `docs/DECISIONS.md`. No product code changed: the walk found no defect to repair.

`KIMP44: 3 types, 10 fields, 13 options, 17 cuts, 0 open, 0 doubled`

The file alone takes about 29 s, start-up included; its tests take about 23 s of that.

Verify: github

## Done when

- **The gate's command**: `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup.test.ts 13 'KIMP44:>=3' 'cut:>=7' 'colleague:>=2'` printed `25 tests passed`, `timpc-checks tests ok`, exit 0. By name: 5 `KIMP44:`, 17 `cut:`, 3 `colleague:`.
- **Alone in a fresh database**: the 117 rows of plan `isolation` in `platform.plan_features` of `erp_test` were deleted, the file run, and the 117 rows put back (counted). Result: `Tests 21 passed (21)`. This run was before the last edits, which added four `cut:` tests (lost answers) and took one unused column out of the old system; the workspace and its features are as they were then.
- **`pnpm test packages/server/test/intake/setup.test.ts`**: `Tests 25 passed (25)`. `cut:` has one test for each of the client's 10 calls, one for the lost answer of each of its 6 changing calls (the same call is then sent again), and one with the client's own draft half applied.
- **Defects**: none found, so no repair and nothing to pass on.
- **`node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58`**: `timpc-checks cases ok`, exit 0.
- **`node autobuild/steps/timpc-checks.mjs static`**, run once, last: typecheck exit 0 in 83 s, lint exit 0 in 76 s, check exit 0 in 194 s, `timpc-checks static ok`.

## Would the tests notice?

Each change was made in `packages/server/src/intake/setup.ts`, the file run, and the change taken back:

| Taken out | What failed |
| --- | --- |
| `ops` recognises its own draft (`own` always false) | 3 `cut:` tests: after `draftApply`, its answer lost, half a draft |
| a repeat of `settle` is answered with the same version | `cut: the answer of intake.setup.settle is lost ...` |
| the template's hints | `KIMP44: twelve stages ... won and lost to the closing options of the template` |

Not tried: taking out other parts of the server.

Deviations:
- The plan names new types and fields by keys made of the table or column (`x_products`, `x_pipeline_id`), as the import's own proposals do. My first plan used the keys the set-up publishes (`x_product`, `x_pipeline`), and the second round then failed: `intake.plan.save` answered `VALIDATION` `duplicate_target`, because those keys exist by then. That is the rule of `packages/intake` (a new thing needs a free key), so I changed the test's plan, not the code. A client that saves a hand-made plan a second time can meet this refusal.
- The brief's test "with a colleague's draft it stops and says so" is named `colleague:`, not `cut:`.
- Lost answers are tried for all six changing calls, not for `publish` and `settle` alone.
- The half-applied draft uses a plan of its own, one new type with 200 fields, because the plan of the walk fits in one batch. Its end is checked by itself (one version published, each field once, 0 open), not against the uncut walk.
- "Two stages of the same label, a won and a lost one" is read as: one open label that stands in both pipelines, and a won and a lost stage in each.
- Staging and source info are written with the test helpers, as the brief allows. The assertions on the published configuration read it on the server; the client does not.

Skipped: none.

Rule 14: no search. The step is a test of this platform's own procedures and implements nothing generic; the existing test helpers were reused (`makePlace`, `stageTables`, `addSourceInfo`, `crmVersion`).

Plan changes needed:
- TIMPCS07a: `crmPlace()` in `setup-client.ts` always gives two administrators and the features `builder` and `builder.theme`. Its case `without builder:` needs a parameter there, or `makePlace` directly. The template's hints are set in `setup.test.ts`, not in the client file, so `setup-back.test.ts` calls `setTemplateSetup` itself and undoes it.
- TIMPCS07b, TIMPCS08, TIMPCS09: none.

For the chain session: nothing. No test was renamed. Vitest hides the output of passing tests under its short reporter; `--reporter=default` shows the `KIMP44:` line.
