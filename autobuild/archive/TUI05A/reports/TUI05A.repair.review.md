# TUI05A: independent review of the repair of the staff tenant test

**Verdict: approved.** The cause is right, the repair is the smallest right one, and the planted fault proves it. One wording remark, no change needed before landing.
Commit 1c5617b40 (`e2e/admin/tenants.spec.ts`, `e2e/README.md`), 24 December 2026.

## Reading

- **Cause: right.** The form takes `plans[0]` (`create.tsx:37`), the server orders by key (`tenants.ts:211`), and the seed adds the plan `basic`. The list prints the plan key; rtl.spec allows `standard` and the names and subdomains of the first 20 tenants. While the workspace `basic` is among them, its subdomain hides the plan key; pushed off, the key stands unwrapped.
- **Repair: right and smallest.** One line, only in the test that made the tenant. It gives back the plan that test had before S00. Adding `basic` to rtl.spec's list would have loosened that test.
- **No test is weaker.** No assertion changed, and the opened workspace has the `standard` features again. No test checks the preselected plan; none did before.
- **Others:** every other browser spec that makes a tenant through the staff API was searched; each names a plan. The other use of the form (subdomain taken) creates nothing. No other spec checks for unwrapped texts on this list.

## Runs (`pnpm test:e2e`, one at a time)

| Files | Fault planted (line removed) | As committed |
| --- | --- | --- |
| `e2e/admin e2e/rtl.spec.ts` | 42 passed, exit 0: **does not show the fault** (`basic` is 14th of 16 tenants) | 42 passed, exit 0 |
| the same, with `e2e/a11y/admin.spec.ts e2e/a11y/role-apps.spec.ts e2e/extras/admin-audit-usage.spec.ts e2e/nonpayment.spec.ts` | **59 passed, 1 failed**, exit 1: `rtl.spec.ts:142`, text `basic`, as in the whole run | 60 passed, exit 0 |

In both wide runs the workspace `basic` was 21st and the form's tenant 10th; only the latter's plan differed (`basic`, then `standard`). After the fault `git diff` was empty again.

## Findings

1. Low, wording: the README sentence is true, but it stands before "It is there because the server keeps ...", where "It" now reads as the form. Write "The plan is there because ..." with the next change.
2. Not checked: the whole browser suite on this commit, `pnpm verify`, typecheck and lint. The whole suite should still run once before landing.
