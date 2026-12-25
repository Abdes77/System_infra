Both parts are done. The merge is rehearsed and committed locally, and T15IS05b is built and saved as a patch. Nothing was pushed, and no `ab.mjs` command was run.

# Merge

- **Commit merged:** `daeda956e` of `origin/claude/final-build-t15k` ("T15KS08: review", 15:28 UTC). I began with `a3ed6b841` and repeated the merge when T15KS08 got its review.
- **Local result:** `e88e2237d` in `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-02a`.
- **Conflicts:** 17. Four are this track's own run files; the other 13 are lists, counts and documents. Both T15K commits give the same conflicts and the same resolutions. No conflict was in program logic.
- **Contract record:** `contract:record` prints "nothing to record". `frozen.mjs --reviewed` is ok.
- **Migrations:** 1420, 1500, 1501 and 1502 were applied on port 5434, where 1521 was already present.

**Files** (in `/tmp/claude-0/s/794011199913/scratchpad/`):
- `side-MERGE1.handback.md`: every file with its reason, whether it can be copied, and the exact commands.
- `merge1/repeat.sh`: does the merge up to the point where it is still open. It calls `merge1/resolve.py`, which stops when a text does not fit.
- `merge1/<path>`: the 13 resolved files.

I tried `repeat.sh` in a separate clone whose `docs/DECISIONS.md` had 21 more T15I lines. The result differed only in those lines.

**Checks**

| Tree | Run | Result |
| --- | --- | --- |
| T15K at `a3ed6b841` | typecheck, lint, check | exit 0 each |
| T15K at `a3ed6b841` | `db`, `api-contract`, `config`, `tax`, `country-packs`, permission matrix, `tools/kpi` | 236 files, 19,326 passed |
| T15K at `a3ed6b841` | server: invoicing, finance, packs, money, billing, billing-stage, record-jobs, CRM template | 54 files, 938 passed |
| T15K at `a3ed6b841` | server: isolation, isolation-jobs | 49 files, 2,597 passed |
| T15K at `daeda956e`, with the T15IS05b files | typecheck, lint, check | exit 0 each |
| T15K at `daeda956e`, with the T15IS05b files | server: isolation, isolation-jobs, packs, money | 68 files, 2,996 passed |

The package tests and the billing, record-jobs and CRM template tests were not repeated on `daeda956e`. Nothing under `packages/` outside the server's finance code, finance tests and one isolation test changed between the two.

**Risky, or for the merge reviewer**
1. **`packages/db/src/schema/tenant.ts`:** git mixed the shared lines of two tables into one hunk. Never resolve it line by line; the script takes T15K's file and appends `invoicingSettings`.
2. **`packages/db/test/tenant-tables.test.ts`:** the counts are added: 57 restore, 39 keep in all (37 without the feed).
3. **`packages/db/test/client-role.extras.json`:** compare the grants with the migrations.
4. **K1 is close to its limit.** T15K's last reading was 235.4 s of 240, and this merge adds T15I's isolation cases. Measure K1 soon after the real merge.
5. **Resolve `docs/DECISIONS.md` again in the main checkout.** T15I's section must stay last. `docs/KPI_LOG.md` and `autobuild/kpi.json` may conflict there too, though they did not here.
6. **`checks needs T15IS05b` refuses without this line:**
   `- T15I merge1: origin/claude/final-build-t15k daeda956e merged; T15KS02 to T15KS08, T14K.`

# T15IS05b

**Files changed** (both new), in `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS05b.patch`:
- `packages/server/src/invoicing/tax-context.ts`
- `packages/server/test/invoicing/tax-context.test.ts`

`test/invoicing/support.ts` needed no additions; the test uses the helpers of `test/finance/support.ts`.

**Interfaces**
- `taxContextFor(db, legalEntityId, day)` answers `{ entity, pack, context, registrations }`.
- `buyerVatValid(ctx, { vatNumber, legalEntityId, ask }, deps?)` answers `{ valid, issue? }`.

**Tests** (all through the `side` lock)

| Run | Result |
| --- | --- |
| `tax-context.test.ts` alone, shuffled | 18 passed |
| `packages/server/test/invoicing packages/server/test/finance` | 14 files, 319 passed |
| The same folders, shuffled (T15K at `a3ed6b841`) | 13 files, 281 passed |
| The gate's `taxCodesAt` grep over `src/invoicing` | clean |

The first run failed one case because my test compared the pack by identity. I corrected the test; the code did not change. Every case the brief names is there.

**What the report must say**
- **Deviations:**
  - `buyerVatValid` has the third argument `deps`.
  - A draft also passes the requester.
  - A draft of an archived entity falls back to the tenant's checks without a requester. A posting of it is refused with `archived`.
- **Existing code:** all T14K and T15K functions are used as they are. No outside code was needed.
- **`## Plan changes needed`:** the 16 items of the T15IS16a hand-back, with item 1 replaced by `side-PLAN-NOTES.handback.md`, plus these three:
  1. **T15IS04 and T15IS06: the issue `vat_check_unavailable`.** `InvoiceInput` of `computeInvoice` has only `vatValid`. With `null` it would answer `vat_number_unchecked`, so the posting must raise `vat_check_unavailable` itself from the answer of `buyerVatValid`.
  2. **T15IS04: a VAT number without a country prefix.** `123456788` with country DE counts as no VAT number and gives `valid: false`. If such input should work, the loader must first normalise it with the buyer's country.
  3. **T15IS04 and T15IS13: an old `invalid` answer.** A draft shows a stored `invalid` check as "no" for 30 days. A posting asks VIES again after one day (T15K's rule), so a draft can say "invalid" where the posting then succeeds.

**Lines to append:**
```
- T15IS05b: `taxContextFor` takes the codes from `packCodesAt` (the sales side) and not from the `taxCodesAt` the spec names: offered codes are a choice for forms, and a draft may hold a code the company no longer offers. The default code is `settingsOf(...).defaultSalesCode`.
- T15IS05b: `buyerVatValid` has a third argument `deps` (adapter and clock) that goes on to `checkVatNumber` and `storedVatCheck`, and a draft names the seller as requester too, so that a draft and its posting go by the same stored checks.
- T15IS05b: `checkVatNumber` and `storedVatCheck` refuse an archived company. The draft of one is still calculated, from any stored check of the number in the workspace; it cannot be posted (`archived`), so no posting can differ from it.
```

**Unfinished or uncertain**
- **Owed from the main checkout:** the full verify with its `Verify:` line, the report, the independent review, and the check `needs T15IS05b`.
- **The archived-draft fallback is my choice.** The other option is to answer "not known", which would empty the totals of such a draft at its next calculation.
- **State left behind:** the T15IS05b files are staged in the worktree and not committed; `.env.test` is staged too and is not in the patch. No process of mine is running. The cluster on port 5434 is still up.
