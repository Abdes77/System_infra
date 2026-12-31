# Review of TAB3's contract changes

I did not see the work. Read at 20ec365e19, compared with origin/main 5656e4d24a. I changed no file but this one.

**Verdict**

- `docs/contracts/tenancy.md`: stands. Two sentences could say more (low, below).
- `packages/db/test/contract/platform-api.test.ts`: stands.

No other frozen file differs from main. `tools/contract-frozen.json` has the new hashes of these two only; `tools/contract-baseline.json` is unchanged. `node tools/checks/frozen.mjs`: ok, 54 files.

## The record lines

| sha256 | File | Verdict |
| --- | --- | --- |
| d9a1a2cb | platform-api.test.ts | Stands: two names added. |
| 946b3ff4 | platform-api.test.ts | Stands: this track's list and TAB1's (fe8fca61), nothing lost. |
| 820f2678 | platform-api.test.ts | Stands: `experiment_touch` added. |
| d7a81f8a | tenancy.md | Stands: three new rows, and `return_wanted` as the last column of `experiments_open`. |
| 06bbfb49 | platform-api.test.ts | Stands: this track's list and TAB2's (e51620c1), nothing lost. |
| 8e0b2ced | tenancy.md | Stands: main's text (3c8c2417) and this track's four rows, unchanged. |
| b43a77e1 | tenancy.md | Stands: main's text (f486a38d) and the same four rows. |
| a0b154ea (merge line) | platform-api.test.ts | Stands: main's list (560e50af) and this track's three names. |
| 24da8a91 | tenancy.md | Stands: only the row of `experiment_touch` changed, and the new sentence is what migration 4380 does. |
| ee336cf5 (merge line) | tenancy.md | Stands: main's text (14235770) and the same four rows. |

## Nothing of main or of the other tracks was lost

- `tenancy.md` differs from main in four rows: three are new, one is changed. The changed one is `experiments_open`: `return_wanted text` is added at the end, as migration 4323 does. No other word of it changed, so the change is right.
- At the last two merges, the lines this side gained and lost are exactly those main gained and lost. TAB1's other three rows are byte for byte main's. TAB2 had no text of its own in this file.
- `platform-api.test.ts`: at each step only names were added to the list. Everything outside the list is the same as on main, so no assertion was removed or loosened.

## The functions against the contract

Read as they stand after all migrations. `experiment_touch` is made by 4323 and made again by 4380, where only the branch without a tenant differs; `experiment_policy` and `experiment_touch_counts` by 4321; `experiments_open` by 4303 and again by 4323. No later file touches them.

- **Rights.** All four are `security definer`, owned by `erp_migrator`, with `search_path = pg_catalog, platform, pg_temp`, executable by `erp_client` and `erp_admin` only. The catalogs of three local databases say the same, and that `erp_client` has no select, insert, update or delete on any `experiment…` table of `platform`.
- **`experiment_policy`.** Arguments, columns, order and the null case are as written.
- **`experiment_touch_counts`.** Answers only rows with both ids. Rows of the platform have no tenant and are never answered.
- **`experiment_touch`.** Every sentence holds: `INVALID_TOUCH` before any write, `TENANT_NOT_FOUND`, each case of `TEST_TAKEN` with and without a tenant, the locks, the three answers, and what moves a test. With a `tenant_id` it can never move a test. A refusal undoes the count.
- **For the client role nothing is looser than the contract says.** As for every function of section 3, the caller is trusted with the ids it passes; the contract says so. A wrong pair of tenant and test is refused or answers nothing.

## Findings

1. **Low, wording.** `experiment_policy`: "A row with `rev` 0 ... reads like no row" can be read as "is not returned". It is returned, and the caller has to skip it. The one place that decides mode and limits, `policyFrom` in packages/server/src/experiments/policy.ts, does. `mode` can also be null, which the row does not say.
2. **Low, wording.** `experiment_touch_counts`: a null `since` also answers no row. The contract says it of the two ids only.
3. **Low, not of this track.** The frozen list has `revenue_put` (TAB2, on main already), but the contract's table has no row for it, though the test is written from the table. This track's four functions stand in both. The other way round, 27 functions of the table are not in the list; that too is so on main.
4. **To do before the pull request.** `node tools/checks/frozen.mjs --reviewed` fails: 06bbfb49, 8e0b2ced and b43a77e1 name `autobuild/reports/TAB3S14b.review.md`, which does not exist yet. It must exist and contain both full paths above. The lines cannot name this report instead: the check allows no hyphen in a report's name.

Not judged: the TypeScript callers beyond the wrappers and `policyFrom`; the tenant database (4324); the text of main itself, TAB1's three unchanged functions included; whether the tests pass (none was run); whether origin/main has moved since the last fetch.

Note of the track's session, 30 December 2026: finding 4 is done. The report got this name, the three records name it, and `node tools/checks/frozen.mjs --reviewed` is ok. Findings 1 and 2 are for the next change of tenancy.md.
