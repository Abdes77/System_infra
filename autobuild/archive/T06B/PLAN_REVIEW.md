# Plan review of track T06B

## Round 1

Three critics read the plan. The completeness critic ran on opus in place of fable (owner rule of
9 December 2026; no agent runs on Fable). Their findings, and what was done:

| Finding | Done |
| --- | --- |
| A1 models | `models` is haiku, sonnet, opus; no retry or review can reach Fable. |
| A2 T06BS05 review | opus/high; the brief names the typed SDK methods and forbids raw requests; the reviewer compares each call with `node_modules/stripe/types` and design 8; a check refuses `rawRequest`/`fetch(`. |
| A3 T06BS10 review | opus/high; the review checks that `{ cancelSubscriptions: false }` cannot be reached from `tenants.delete`; a check fails when any source file but `delete.ts` names the option. |
| A4 T06BS08b | build opus/high. |
| A5 T06BS12 | review opus/high; `tools/kpi/test/billing.test.ts` has fixtures that must fail the gate (duplicate mail, mail for a past day, unsent notice, fewer than 5 kills, KB1 over 60 s, a KB2 file that did not load). |
| A6 T06BS01 | build sonnet/high, review opus/high. |
| A7 T06BS14 | sonnet/medium; the diff check reads `git log --no-merges -p <plan commit>..HEAD -- docs` and ignores removed rows of the section 10 table (`-| \``). |
| A8 Fable rows | the T06BS06 row removed; rows for 02a, 02b, 03, 04a, 04b, 07a, 07b, 08a, 08b; T06BS06, 09 and 11 are independent opus reviews with no Fable debt. |
| D1 | T06BS10 depends on T06BS01, T06BS02b (the `billing_notices` table) and T06BS05. |
| D2 | T06BS06 depends on T06BS03. |
| D3 | T06BS08a depends on T06BS06. |
| D4 | T06BS14 depends on T06BS11, T06BS12, T06BS13 and writes "not measured" for a missing reading. |
| C1 | rule 3 only for a tenant that never had an `auth.subscription` row: in T06BS02a (rule and test trial → paid → cancelled → not closed), T06BS08b (the same test end to end), T06BS04b (`trials.extend`). |
| C2 | `auth_subscription_save` widens only `trial_start`/`trial_end`, no plan update; the one assertion of `auth-functions-org.test.ts` (about line 846) changes by name; the tenancy §1.3 sentence under T06BS06's record line if it changes; "saves it on the subscription row" removed from 08a. |
| C3 | `signup.start` always resolves with `offer ?? null`; three new cases in `trial.test.ts`. |
| C4 | `provision_tenant` counts uses only for card offers; refused-then-paid test (06 and 07b); `trial` in `SIGNUP_STATUSES` and the `Signup` type (07a db type, 07b contract). |
| C5 | T06BS09 reads `jobs/tenant-link.ts`; mails of non-active tenants go without the link; test of a closed trial tenant's mail. |
| C6 | idempotency key `billing-notice:<tenantId>:<notice key>:<recipient>`; the kill-between-send-and-sent test in the slow file; a check greps the key. |
| C7 | every feature of a `lockExempt` procedure stays on in `restricted` (so `core` and `billing.self_service`); cases in `states.test.ts` and the self-service test. |
| C8 | T06BS04b computes `overrides.get`'s grace fields and the tenant view from `billing_state` and the effective policy; a 7-day policy test; a check that `coalesce(o.grace_days, 14)` is gone from `tenants.ts`. |
| C9 | `billing_policy`, `trial_offers`, `trial_uses` into `TABLES` and `trial_uses` into `OWN` (T06BS02a); `billing_notices` into both (T06BS02b), each under its record line. |
| C10 | `checkoutUrl` and the new outputs are optional, never `string | null`; `pnpm check:contract` is a check of 06 and 07b. |
| B1 | the section 10 rows: `me` (03), `signup` + `verify` (07b), a second `billing` row with feature `billing.self_service` (08a), `checkout` in the `billing` row (08b), each in Owns; the feature-key list of `packages/api-contract/test/contract.test.ts` (08a); the admin contract test's group and path lists (04a, 04b; no ARCHITECTURE table there). |
| B2 | rolled-back transactions for the `ACROSS_TENANTS` cases; own-tenant assertions; the sweep and notice tests are one sequential file with the platform injected; the exception list pinned with `toEqual`. |
| B3 | T06BS10 owns `export-delete.test.ts` and `object-order.test.ts` (stand-in or the option) and lists every `deleteTenant` caller. |
| B4 | T06BS03 owns the `toEqual` of `billing/procedures.test.ts`. |
| B5 | the repo's mechanism (`*.slow.test.ts`, `ERP_SLOW_TESTS=1`, `vitest.config.ts`) is used: 10 s per new file in verify, slow files for mapping reruns (01, 02a, 02b), concurrency (07a), plan-follow timing (08a), sweeps and kills (09), each run as the step's check; T06BS03's second check and `packages/config` of 08a dropped; T06BS11 reports `Verify time:`. |
| B6 | `e2e/signup.spec.ts` on 06 and 07b; `e2e/nonpayment.spec.ts e2e/seats.spec.ts` on 03 and 08a (both exist); also `e2e/admin/overrides.spec.ts e2e/admin/tenants.spec.ts` on 04b and `e2e/admin/export-delete.spec.ts` on 10. |
| B7 | node checks over `tools/contract/current.mjs` assert the staff procedures and their permissions (04a, 04b) and the tenant metas (07b, 08a, 08b); 08b greps `attachTenantCheckout`. |
| K1 | T06BS07a adds the hold mode to `tools/rehearse/upgrade.mjs` (the migration files `main` lacks are applied under load) and runs `pnpm kpi:k4 --gate`; T06BS12 no longer runs K4; T06BS13 reads it again. |
| K2 | K2 keeps its gate; KB2 counts the staff matrix and billing-role cases; the K2 target in `plan.json` says so. |
| K3 | T06BS13's builder runs only the short checks; the gate runs one `accept:run --only <suite> --strict` per suite with its own limit; K3 after `k3-ready.mjs`, "not measured" when not ready. |
| E1 | T06BS07 split into 07a (database, frozen pair, K4) and 07b (server); the code store is settled in 07b's brief (`auth.verification` through the existing keyed functions). |
| E2 | T06BS02 split into 02a (`0641`) and 02b (new `0644_billing_notices.sql`); later briefs and checks point at the right half. |

`node autobuild/ab.mjs validate`: valid, 18 steps, one warning: "the last step should be kind
accept". The spec puts the documents step (T06BS14) after the acceptance run so it can carry the
final readings; T06BS14 changes no code (its protect list holds `packages`, `apps`, `tools`).

Deviations from the spec's step outline, and why: `docs/DECISIONS.md`, section "Final build, track
T06B", lines "T06B plan: ...".
