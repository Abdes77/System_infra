# Review of TBLK1S08b

One problem found and repaired. No frozen contract file was changed by the step or by this review.

## Found

1. **Medium, repaired: the test still depended on the other tenants, by their names.** The list was opened as `?search=acme&sort=name_asc`. The search also finds every tenant whose name or subdomain contains `acme`, and those that sort before `Acme` stand ahead of it, so 20 tenants called for example `0 Acme ledger` push it off the page. The same held for `globex` and for the typed `glob`. The builder's report named this as a remaining limit; the brief asks for "there for certain" and for 200 more tenants of any name.
   - `e2e/admin/tenants.spec.ts`: the address and the typed text now use the hostname (`acme.ws.localhost`, `globex.ws.localhost`), which the search box also accepts from staff.
   - The step's own lines in `docs/DECISIONS.md` and `autobuild/FINDINGS.md` (TBLK1-F5) now say this.
   - What remains: only a tenant whose own hostname ends in `acme.ws.localhost`, or whose name contains that whole text, can match too. 20 of them would be needed; I found no browser test that makes one.

## The proof, repeated with other names

200 tenants added, newer than `acme`, each with its hostname: 70 `0 Acme ledger N`, 70 `0 Globex hold N`, 30 `Aaron N`, 30 `Zorro N`. The three versions ran from scratch copies in one run, which are removed; none of the added tenants is left in the database.

- before the step: tests 1 and 4 fail (`[data-tenant="acme"]` not found), 2 passed
- as built: tests 1 and 4 fail (`globex` in test 1, `acme` in test 4, not found), 2 passed
- as repaired: 4 passed

My first run of this proof gave the added tenants a time one minute back, so they were older than `acme` and the version before the step passed; the times were corrected and all three run again. The result above is of that second run.

## Checked

- Every `expect` of the file is still there and none is weaker; no timeout, page size, product code or other spec changed. `acme` is seen before the typing and gone after it. The typed text is now a whole hostname and no longer a part of a word.
- The two `goto('/tenants')` left: one opens the create form and later looks for the tenant just made (first by the default order), the other only opens the form.
- `autobuild/steps/tblk1.sh`, on the list of paths the builder may not change, is in the diff through the orchestrator's own commit 7dc6ec3599: `github` also reads the runs of chain A's branch. A run still counts only when its code and `docs/` are the same, so it lets no other code pass. I did not change it, nor `apps`, `packages` or `tools`.

## Commands run

- `npx playwright test e2e/admin/tenants.spec.ts e2e/admin/tenants-list.spec.ts --trace off`: exit 0, 6 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The typecheck runs per package and there is no tsconfig for `e2e/`, so it says nothing about this file; lint and the browser run do.
- `node tools/db/ensure.mjs`: exit 0.
- `bash autobuild/steps/tblk1.sh verified TBLK1S08b`: exit 1, "has no green full verify of its code, neither here nor on GitHub". No full verify of this code exists yet; it is the orchestrator's to start after this review.
- Not run, as the brief says: `pnpm verify` and the whole browser suite.
