VERDICT: APPROVED

Covers merge commit b4bc49393c96917f7a9e2177b592fe505254a1cf (parents bf8477f47 and main fccd63fb6, merge base 3ba862cac). The uncommitted record edits seen in the tree afterwards are not covered.
## Findings
None that blocks. Two notes, no change needed:
- NOTE `docs/DECISIONS.md:12132`: "each two additions side by side" is loose for the title at `packages/api-contract/test/contract.test.ts:205`: both sides changed one line there, and the merge joins them by hand. The result is right: "then the ad text key advertising.text, then the tax key finance.tax", the order of the list.
- NOTE `packages/server/src/testing.ts:142` and `packages/server/test/billing/support.ts:93`: `advertising.text` is left out by name and again by the prefix `advertising.`. Main has it so; harmless.
## What was checked
- **Files:** main changed 2,231, the track 119, both 14. Every file of one side only equals that side; no file differs that neither side changed.
- **The 14 shared files:** each line was counted in the base, both parents and the merge. Nothing is lost or doubled. The only lines of its own are the joined title and the new DECISIONS line. No conflict marker is left in any of the 14.
- **Root `package.json`:** changed by neither side; the shared one is `packages/server/package.json`, which holds both `@erp/ads-text` and `@erp/tax`. The lock file holds both links.
- **Keys:** `advertising.text` (`features.ts:458`) and `finance.tax` (`:463`) stand once each, described as off unless granted, in the same order in the contract test. Both test plans leave them out; no seed, migration or template names them.
- **The last "T15K merge" line is true:** git gives conflicts in exactly eight files, two of code and six record documents, main's part first; main's first-parent history since the base is pull requests 128 and 219; main changed no file of `docs/contracts` and no migration; T14K's 235.4 s is in `docs/BUILD_REPORT.md:4706`. The rehearsal left no trace to check.
## Plants (each alone, in a worktree of its own, each restored; suites of the first line below)
| Fault | Red |
| --- | --- |
| `advertising.text` dropped from `features.ts` | yes, 1: the key list of `contract.test.ts` |
| `finance.tax` dropped from `features.ts` | yes, 2: the key list, and "names a feature key of FEATURES on every procedure" |
| `advertising.text` dropped from the list in `contract.test.ts` | yes, 1: the key list |

All three were caught, by `packages/api-contract` only; `packages/config` and the plan tests stayed green each time.
## Proved by running (after the timed run)
- `pnpm install --frozen-lockfile --offline`; vitest `packages/config`, `packages/api-contract`, `packages/server-admin/test/plans`: 73 files, 1,839 passed. `packages/server/test/finance` and `ai/ads-text/prompt.test.ts`: 8 files, 208 passed.
- `frozen.mjs --reviewed` (54 files), `migrations` (202), `pins`, `layout`, `imports`: ok.
## Only read
- The record documents and the lock file; main's new packages only as equal to main.
## Not run
- Full `pnpm verify`, typecheck, lint, `pnpm check` as a whole, `kpi:*`, browser suites, the isolation and permission suites.
