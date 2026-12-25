T15IS06a is built. Its 44 tests pass, and typecheck, lint and check exit 0. Nothing was committed or pushed, and no full verify was run.

**Patch:** `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS06a.patch` holds 4 new files. `.env.test` is not in it.

**Files** (all in `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-06a`):
- `packages/server/src/invoicing/amounts.ts`: `baseAmounts`, `openAmount`, `paymentStateOf`, `checkPayment`, `creditAmounts`
- `packages/server/src/invoicing/terms.ts`: `dueDate`, `paymentReference`, `TermsError` (code `ocr_not_possible`)
- `packages/server/test/invoicing/amounts.test.ts`
- `packages/server/test/invoicing/terms.test.ts`

**Tests:**
- Both files: 2 files and 44 tests passed, three runs in a row (the last after my final edit, a test comment).
- They ran through `t15i-checks.mjs side`, but as `pnpm exec vitest run --root . --config .tmp/pure.vitest.config.mjs`, a temporary config with no global setup, since deleted. These are pure functions and need no database.
- `pnpm typecheck`, `pnpm lint` (only warnings and infos) and `pnpm check` exit 0. `biome check` on the four files is clean.

**Port 5432 was touched once; please note this:**
- My first test run used plain `pnpm test`. Its global setup runs `db:migrate --target test`, and `localDbEnv` in `packages/db/src/env.ts` hardcodes `localhost:5432` whatever `.env.test` or `PGPORT` says.
- So it connected to the `main` cluster's `erp_test` and reported `migrate: ok, 0 file(s) applied`. The migrate's partition maintenance step (`maintainParts`) may also have run there.
- The run then failed on my cluster (5435), where `erp_test` has no `platform` schema, so no test ran.
- This affects any side agent on its own cluster that uses `pnpm test`: its database tests cannot work, and it reaches 5432.

**What the report must say:**
- `Verify:` is still owed from the main checkout. This agent ran none.
- Done-when 1: the two test files pass with the named cases. Run `pnpm test` on them in the main checkout, as I ran them without the global setup.
- Existing code: `convertAmount`, `isRate` and `normalizeRate` of `@erp/money` and `swedishOcr` of `@erp/einvoice` are reused. `allocate`, `paymentStateOf` and `checkPayment` follow `@erp/purchasing`, rewritten on safe integers. No new dependency and no registry search, since these are product rules and small glue.
- Deviations and interface details for T15IS04a and T15IS06:
  - `credit_not_positive` comes as one issue with `category: null, rate: null`, because it concerns the whole credit.
  - `creditAmounts` returns `taxableBase` and `taxBase` only on a row the credit uses up, so its rows feed straight into `baseAmounts`.
  - A duplicate category and rate in `original`, `credit` or the `baseAmounts` rows throws `RangeError`. Rates are compared as written, so callers must pass the normalised text from `calculateDocument`.
  - `complete` counts a zero-taxable row as used up even if it was never credited.
  - The total rule is taken literally: a credit total above 0 is accepted even on a 0 invoice. The limit against the invoice total stays the posting's check.
- Uncertainty for the reviewer (base currency): an earlier partial credit converts its base amounts afresh, and `creditAmounts` has no rate to cap them. Many tiny partials can together take more base than the row has. The last credit's remaining base can then be a few minor units of the opposite sign. The sums still reach the original exactly and each entry balances. The brief's interface asks for no cap.
- End with `Open:` and the reviewer's notes, or `Open: none`.

**Lines to append:**

`docs/DECISIONS.md` (the heading `## Final build, track T15I` is already there):
```
- T15IS06a: the credit that uses up a tax row takes its remaining tax, so that row's tax can differ by a cent or more from taxable times rate (up to half a cent per earlier part); `BR-CO-17` and `BR-S-09` of `packages/einvoice/src/rules.ts` compare exactly, which T15S must settle before it sends such a credit note.
- T15IS06a: `@erp/purchasing` is not imported (no package may before track T17O, `docs/ARCHITECTURE.md`, `.dependency-cruiser.cjs`); `invoicing/amounts.ts` keeps its codes and rounding in the few lines it needs.
- T15IS06a: without OCR the payment reference is the invoice number itself, which the buyer quotes; with OCR it is `swedishOcr` of the number's digits, no length digit.
- T15IS06a: an earlier part of a row converts its base amounts afresh, so after many tiny parts the last credit's remaining base amount can be a few minor units of the opposite sign; the sums still equal the invoice's exactly.
```

**Unfinished:** only the full verify and `autobuild/reports/T15IS06a.md`, which the task left to the main checkout.

---

Update to my earlier T15IS06a report, after your database correction. These test results replace the earlier ones.

- **Cluster:** I recreated `16 t15iside06` on 5435 with UTF8 and ran `pnpm db:setup` with `side-tools/env.sh` sourced.
- **Tests:** `PGPORT=5435 node autobuild/steps/t15i-checks.mjs side pnpm test packages/server/test/invoicing/amounts.test.ts packages/server/test/invoicing/terms.test.ts` ran twice in a row, with the full global setup. Both runs exit 0 with 2 files and 44 tests passed. The first applied 146 migration files to my cluster, the second 0.
- **Temporary config:** the earlier config without a global setup is no longer used, so drop the note about running them again in the main checkout for that reason.
- **Port 5432:** my very first run, before your correction, did reach the `main` cluster: `migrate: ok, 0 file(s) applied` on `erp_test`, possibly with partition maintenance. Nothing after the correction was aimed at it.
- **Unchanged:** no repository file changed, and the patch is the same at `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS06a.patch`. I did not rerun typecheck, lint or check, which had exited 0 on this code. The report notes, the `docs/DECISIONS.md` lines and the open `Verify:` line stand as reported.