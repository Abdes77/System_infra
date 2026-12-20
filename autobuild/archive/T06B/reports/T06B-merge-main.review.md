# Review: T06B merge of main (51143bc1)

Independent review of the merge resolution of commit 51143bc1 ("T06B: merge main (17 tracks)"),
parents 5d0b5ec7 (track T06B) and a9432d0e (main), merge base 3f8d8bec. Scope: what the
resolution decided in the files that conflicted. Focus: docs/REQUIREMENTS.md section 12 (tenant
isolation, sign-in, permissions).

Result: **No changes needed.** No finding that needed a fix; one observation (a main-side test that
failed once from a cross-file race, unrelated to the merge) below.

## How it was checked

1. For each conflicted file, the multiset of added and removed lines of `git diff -U0 <base> <T06B>`
   was compared with that of `git diff -U0 <main> <merge>`, and likewise base→main against
   T06B→merge. Equal multisets mean the merge applied exactly that side's change.
2. Each place where they differed was read and judged by hand.
3. Merged JSON files were parsed with a duplicate-key check. The grant list was compared as sets.
4. `node tools/checks/frozen.mjs`, the hash of `docs/contracts/tenancy.md` and the `merge of:` line
   in `docs/DECISIONS.md` were checked.
5. `pnpm verify` was run twice in full.

## Files that are an exact union of both sides (no lines lost or invented)

`packages/api-contract-admin/src/contract.ts`, `packages/api-contract-admin/src/index.ts`,
`packages/config/src/features.ts`, `packages/db/src/platform-api.ts`,
`packages/server-admin/src/audit.ts`, `packages/server-admin/src/procedures/delete.ts`,
`packages/server-admin/src/procedures/index.ts`, `packages/server-admin/src/restore/outside.ts`,
`packages/server-admin/test/overrides/no-record-data.test.ts`, `packages/server/src/auth/index.ts`,
`packages/server/src/emails/index.ts`, `packages/server/src/emails/locales/en.json`,
`docs/contracts/tenancy.md`, `docs/security/findings.lock.json` (apart from the id renumbering).

What this covers, by focus item:
- **Staff procedures and permissions**: both sides' groups (`plans`, `billingPolicies`, `trials`;
  `fleet`, `alerts`, `isolation`, `design`, `staff.settingPresets`, `overrides.setStage`) are in
  the contract with their own `permission` meta, and all are in the router of `procedures/index.ts`.
- **Audit read list** (`READ_ONLY_PROCEDURES`): T06B's `plans.list`, `plans.get`,
  `billingPolicies.list`, `trials.offers.list`, plus main's `staff.settingPresets.list`,
  `fleet.overview`, `fleet.health`, `alerts.list`, `isolation.checks`, `design.platformGet`. No
  write procedure was added to it. Main's `REDACTED_INPUT` and `summarizeInput(input, procedure)`
  are kept.
- **deleteTenant**: T06B's Stripe cancelling first (`TenantDeleteError`, `stripe_cancel_failed`)
  and `billing_notices` delete, plus main's `oauth_states` and `schedule_hook_routes` deletes.
  `platform.tenant_health` cascades from `platform.tenants` (migration 1110), and `trial_uses` is
  kept on purpose (T06B).
- **RESTORE_OUTSIDE**: `billing_notices`, `trial_uses` (T06B), and `tenant_health`, `oauth_states`,
  `schedule_hook_routes` (main) are all present.
- **Feature keys**: 12 main keys plus T06B's `billing.self_service`, in the order the two
  `@erp/api-contract` contract tests pin.
- **Sign-in**: `auth/index.ts` keeps main's `workspaceOf`/`authWorkspaceOf` and its wider type
  export, plus T06B's signup-code exports. tenancy.md keeps main's §4.4, §6.1 and §7 workspace
  clauses and T06B's §3 rows (`trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`,
  `billing_state`, `billing_stage`, `tenant_set_plan`, `plans_public`, `billing_advance`,
  `billing_notices_claim`, `billing_notice_sent`, `billing_subscription_attach`, and the changed
  `provision_tenant` and `funnel_track` rows).

## Places where the merge differs from a plain union (each judged correct)

| File | What the resolution did | Verdict |
|---|---|---|
| `packages/db/test/client-role.extras.json` | Set union: 119 entries = base 84 + T06B 10 + main 25. Nothing lost, nothing that is in neither side. Only a comma moved. | Correct. No grant to `erp_client` is wider than one side had. |
| `packages/db/src/contract.ts` | `PlatformErrorCode` ends `… 'SIGNUP_NOT_STARTED' | 'OFFER_NOT_VALID' | 'OAUTH_STATE_LIMIT';` | Correct (only the `;` moved). |
| `packages/db/src/schema/platform.ts` | Main's table form of `tenant_overrides` (TSET `setting_preset` and its check), with T06B's nullable `grace_days` and no default. | Matches migration 0640 (`drop not null`, `drop default`). Correct. |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | The test-plan filters drop both sides' new keys (`knowledge.*` … `billing.self_service`); the comments name both. | Correct; test plans are not wider than either side. |
| `packages/server/test/billing-stage/matrix.test.ts` | The read list has both sides' reads. Spends are `ai.ask`, `billing.change`, `billing.checkout`, `knowledge.sources.add`, `knowledge.sources.crawl`. | Correct; every other procedure must still be `write`. |
| `packages/server/test/isolation/platform-api.test.ts` | Keeps T06B's `ACROSS_TENANTS` pin (exactly `plans_public`, `billing_advance`, `billing_notices_claim`), their rolled-back cases, and their exclusion from the swapless check. Also keeps main's per-signature catalog read, its generic no-argument case (`design_default`, TDSNS10) and `args.length > 0` in the swapless filter. Only the comment was merged. | Correct. `billing_advance` and `billing_notices_claim` have one `int` argument, so main's generic case (which is not rolled back) does not run them outside a transaction. Only `plans_public` (read-only) gets both cases. Each side's pins hold. |
| `packages/api-contract-admin/test/contract.test.ts`, `packages/api-contract/test/contract.test.ts` | Test titles name both sides' groups and keys. The bodies are the union. | Correct. |
| `tools/contract-frozen.json`, `docs/DECISIONS.md` | tenancy.md hash `7f9789…f827` equals `sha256sum docs/contracts/tenancy.md`. The record line `merge of: f8dcb6…963b (T06B), 0cbc69…6e96 (main)` names exactly the two parents' manifest hashes, and each has its own record line. | Correct; `frozen ok: 52 frozen files match the manifest`. |
| `docs/security/findings.json`, `findings.lock.json` | T06B's F-29 becomes F-37. Main's F-29 (TSETS09) is unchanged. 37 unique ids, F-01 to F-37. The test names in `billing.test.ts` and the comment in `billing/state.ts` say F-37. | Correct. |
| `tools/accept/suites.json` | `billing-stage:matrix` timeout goes from 150 to 130 s (recorded run 8.7 s) so the total stays under the 16,200 s cap. The other lowered limits in this file came from the T06B side before the merge. | A tighter limit, not a looser one. Correct. |

## Observation (not caused by the merge, not fixed)

The first full `pnpm verify` failed one test:
`packages/server-admin/test/fleet/alert-rules.test.ts > rulesPart > evaluates the rules through its
deps and emails through alert.env`. The alert `credits_pending:<year>-04` was missing.

- The file passes alone (twice), and the second full `pnpm verify` passed.
- None of the conflicted files touches it. It is main's T11D code and test.
- Likely cause: a cross-file race. `evaluateRules` resolves every open alert of an evaluated rule
  whose key the rule did not return, and `credits_pending` is a platform rule. So any other test
  that evaluates the same rule at another `now` while this file runs closes this file's alert.
  T11DS06 already worked around the same race in `stack.slow.test.ts` (docs/DECISIONS.md).
- Not fixed here: it is outside the merge resolution and shows nothing lost.

## Commands run

- `git diff`/`git diff -U0` across 3f8d8bec, 5d0b5ec7, a9432d0e and 51143bc1 for every listed
  file, with a script comparing the line multisets of the two sides.
- JSON duplicate-key check of `en.json`, `client-role.extras.json`, `contract-frozen.json`,
  `suites.json`, `findings.json` and `findings.lock.json`: all ok.
- `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`.
- `pnpm vitest run packages/server-admin/test/fleet/alert-rules.test.ts`, twice: 12 passed each time.
- `pnpm verify` (first run): failed at `pnpm test`. 1 failed, 37769 passed; the failure is the
  alert-rules race above. Tests took 975 s.
- `pnpm verify` (second run): `verify: ok in 827.4 s`. 1155 test files passed, 20 skipped;
  37770 tests passed, 33 skipped.
