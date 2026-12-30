VERDICT: APPROVED

Covers 1519ac313f0aa75580eab20f53f331180906f0b3: main 3ba862cac (pull request 216) merged into 553057fe2.

## Findings

None that blocks. What was looked at:

- **Files.** Main changed 74, the track 118, both five. In `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `pnpm-lock.yaml` and `tools/contract-frozen.json` no line of either side is lost or doubled; the only new line is the "T15K merge" line. All other files equal the side that changed them, except `docs/BUILD_REPORT.md`: the merge commit itself edits line 6963 there, on purpose (finding A of merge 5).
- **A and B of merge 5 are right.** Line 6963 says six rows, and `autobuild/FABLE_OWED.md` has six; it lists the reviews up to `T15Kmerge6`, this one. Line 6961 names `T15Kmerge5` for the contract text, and `docs/contracts/tenancy.md` still has 8582b69c….
- **The new "T15K merge" line is true.** Git gives conflicts in exactly the three files it names. The track's server tax code has no currency digits and no division by 100.
- **`currencyDigits`:** not used in `packages/server/src/finance`, `packs`, `procedures/finance.ts` or `audit.ts`. `@erp/tax` counts in whole minor units and is given no currency.
- **Tenant lock:** `lockTenant` locks `platform.tenants` in staff transactions. The track locks by advisory lock inside the tenant's own transaction, writes no platform table and gets the VAT limit from its caller. The two cannot wait for each other in a ring.
- **configuration.md §7.15:** the track calls no `rollback` of the configuration. Its own `expectedVersion` is the version of a tax row or an applied pack, another thing with the same name. The frozen hash and its record line match.

## Plants (each alone, each restored; the tree is clean at 1519ac313)

| Fault | Command | Red |
| --- | --- | --- |
| manifest entry of `configuration.md` dropped | `node tools/checks/frozen.mjs` | yes, "not listed in the manifest" |
| the same entry put back to its old hash | same | yes, "differs from the manifest" |
| `lockEntities` dropped from `setSettings` (`finance/tax.ts`) | vitest `packages/server/test/finance` | yes, 3, by the 5 s limit of tests that wait for the lock |
| main's `lockTenant` dropped from `deleteTenant` | vitest `trials/lock-order.test.ts` | yes, 9 of 11 |

## Proved by running (after 00:36 UTC, nothing else timed)

- vitest: `packages/server/test/finance`, isolation `part-15`, `whole` and `tables`, `trials/lock-order.test.ts`, `packages/money/test/currencies.test.ts`: 12 files, 726 passed, 0 failed.
- `frozen.mjs --reviewed` (54 files), `json-types`, `migrations` (202 files), `imports`: ok. `pnpm install --frozen-lockfile --offline`: ok.

## Only read

- Main's changes in client, admin, runtime, print, blocks and formula: none of it touches a file of the track.

## Not run

- Full `pnpm verify`, `pnpm check` as a whole, `kpi:*`, browser suites, the split and legacy layouts. The timed K1 and K2 of this tree were still to be recorded when this was written.
