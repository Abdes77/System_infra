STATUS: DONE

# TBLK1S08b: the staff list's test finds its workspace however many there are

Second attempt. The spec and the two lines from the first attempt were in the tree; checked against the brief, they needed no change. The proof and every command were run again.

## What is in the tree

- `e2e/admin/tenants.spec.ts`: the first test and the `support` test open the list as `?search=<name>&sort=name_asc` before they look for `acme` or `globex` (one address each). The other two `goto('/tenants')` stay: one only uses the create button or then looks for the tenant just made (first page by the default order), the other only uses the create button.
- One line at the end of `docs/DECISIONS.md` and one at the end of `autobuild/FINDINGS.md` (TBLK1-F5).
- Every `expect` of the file is still there; no timeout, page size, product code or other spec changed. The first test types into the search box and sees `acme` before and not after.

## Done when

Red first: with 55 tenants added (61 in the list), newer than `acme`: 30 named `0 Before NN`, which sort before `acme` and `globex`, and 25 named `Zulu acme N` or `Zulu globex N`, which hold the names and sort after. The file as it was (`git show HEAD:e2e/admin/tenants.spec.ts`) failed; the file as it is now passed. Both ran from scratch copies `e2e/admin/zzproof-{was,now}.spec.ts` with an inserting `beforeAll` and a removing `afterAll`, with `npx playwright test <copy> --trace off`; both copies are removed.

As it was, exit 1:

```
proof: 55 tenants added, 61 in the list
  ✘  1 zzproof-was.spec.ts:11:1 › the list shows acme and globex, and the search narrows it
  ✓  2 zzproof-was.spec.ts:21:1 › the owner creates a tenant and opens its hostname
  ✓  3 zzproof-was.spec.ts:54:1 › a subdomain that is taken is refused in the form
  ✘  4 zzproof-was.spec.ts:65:1 › support sees no create button, the API refuses it, and "Sign in as" opens the workspace
    Error: expect(locator).toBeVisible() failed
    Locator: locator('[data-tenant="acme"]')
    Error: element(s) not found
  2 failed
  2 passed (32.5s)
```

As it is now, exit 0:

```
proof: 55 tenants added, 61 in the list
  ✓  1 zzproof-now.spec.ts:15:1 › the list shows acme and globex, and the search narrows it
  ✓  2 zzproof-now.spec.ts:26:1 › the owner creates a tenant and opens its hostname
  ✓  3 zzproof-now.spec.ts:59:1 › a subdomain that is taken is refused in the form
  ✓  4 zzproof-now.spec.ts:70:1 › support sees no create button, the API refuses it, and "Sign in as" opens the workspace
  4 passed (24.9s)
```

- `npx playwright test e2e/admin/tenants.spec.ts e2e/admin/tenants-list.spec.ts --trace off`: exit 0, `6 passed (31.2s)`.
- `node tools/verify.mjs --only typecheck`, then `--only lint`, then `--only check`: each exit 0 (`verify: pnpm typecheck ok`, `verify: pnpm lint ok`, `verify: pnpm check ok`).

The step's other gate commands: `node tools/db/ensure.mjs` exit 0; `bash autobuild/steps/tblk1.sh verified TBLK1S08b` exit 0 (GitHub's run 52764464508 of TBLK1S07 is found, every job success), which was the failure of the first attempt.

Not run, as the brief says: `pnpm verify` and the whole browser suite.

## For the reviewer

One limit remains: a tenant whose name holds `acme` (or `globex`) and also sorts before it, such as `0 acme`, still stands ahead of the seeded one, and 20 of them would push it off the page. No test makes such a name. The typed `glob` part of the first test has the same limit.

Deviations: none.

Skipped: none.
