STATUS: DONE

# TUI04S01f: the notice of an upgrade also covers API keys and outgoing webhooks that act as a role

`roleConditionNotices` (`packages/server-admin/src/config/upgrade-check.ts`) gives one entry per role condition and thing that
acts as the role: a workflow as before, and now a live API key or outgoing webhook (`acting: { kind, id, name }` in place of
`workflowId`). **The notice is the guard: nothing is refused or switched off, and judging a key or a webhook when it is used is
left open (`autobuild/FINDINGS.md`, TUI04S01f-F1).**

Verify: exit 0

(One full run, 3,349 s, 09:31 to 10:27 UTC: 114,847 passed, 63 skipped, 0 failed.)

## Done when

A is `packages/server-admin/test/upgrades/upgrades.test.ts` (real database, staff API), U is `role-condition-notices.test.ts`
beside it (pure), C is `apps/admin/test/upgrade-notices.test.tsx`.

1. **Red first.** The seven "TUI04S01f" tests of A were run on the code before: 7 failed, 0 passed. Six failed because the
   notice was missing. The seventh ("asks once") failed on the test's own wrapper of the database; it was rewritten to
   call `planTenantUpgrade`, and that form was not run on the code before.
2. **The notice.** A: "plan and apply ... (api_key)" and "(webhook)", written and told; "apply: a key a member made, accepted when
   it was made" (made by `createApiKey`; every other key and all webhooks are inserted rows); "rollback ... for a workflow, a key
   and a webhook of the role"; "rollout" (planned, applied, rolled back). U: "a workflow, a key and a webhook of one role", where
   the workflow's entry is compared as JSON text with the one given without keys.
3. **No notice.** A: "a revoked or expired key, a webhook that is off, another role's and another tenant's say nothing"; "a condition
   that keeps its meaning gives no notice and asks for no key and no webhook; one that changes asks once". U: "says nothing for
   another role ...".
4. **The console.** C: "the review says it of what acts as the role by the name in the answer, before and after", for `api_key` and
   `webhook`, in `en` and `ar-XB`; "beside a workflow each kind has its own line and advice once; an unknown kind or code gets the
   general text, one without a name its id". The review page and the page of several tenants and the rollback share the component;
   only the review page is tested with the new kinds.
5. **The open point** is the sentence above and TUI04S01f-F1.
6. **Documents.** Record line of configuration.md §10.7 in `docs/DECISIONS.md`; `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen
   files match the manifest`. The runbook names `api_key` and `webhook` (C asserts it). THREAT_MODEL: the workflow row.
7. **The full verify**: above. `node autobuild/steps/tui04-checks.mjs verified TUI04S01f`: `exit 0 in 3349 s, of the code as it is now`.

Other commands:
- `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades packages/server-admin/test/rollouts
  packages/server-admin/test/contract packages/server/test/api-keys apps/admin/test packages/i18n`: 1,001 passed, 3 skipped.
- `pnpm kpi:k2 --gate`: `K2: 100% (23864 of 23864 matrix cases pass, 0 fail`; it wrote `autobuild/kpi.json`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok each. After them only two comments were set in
  order and one test was made stricter; typecheck and the full verify ran again on the final code.
- No changed file is in `protect` of this step (compared with `git status --short`; `autobuild/state.json` was changed before I began).

Faults planted one at a time against `packages/server-admin/test/upgrades` (144 tests), files restored and compared:

| Fault | Red |
|---|---|
| keys left out | 6 |
| webhooks left out | 4 |
| revoked and expired keys counted | 1 |
| webhooks that are off counted | 1 |
| the tenant id left out of the read of the keys | 1 (by the text of the query: the row policy hides other tenants anyway) |
| the schema of `after` used for both sides | 21 |
| the schema of `before` used for both sides | 21 |
| the notice turned into a refusal | 9 |
| the read left out of the rollback | 2 |
| the name kept in the rollout's row | 1 |

## Callers and secrets, read

- `planTenantUpgrade`: `upgrades.plan`, `applyUpgrade` (`upgrades.apply`, the rollout wave, `tools/seed`), rollout planning.
  `rollbackUpgrade`: `upgrades.rollback`, `rollbackRollout`. All get the new entries; no caller needed a second read.
- `actingAsRoles` (`packages/server/src/api-keys/acting.ts`, new, read-only) selects kind, id, name and role only. A key's hash and
  last characters and a webhook's address and secrets are never selected; the tests look for them in the answers and in the stored row.
- The rows are read on the tenant's own handle, by tenant id, in one query: for an upgrade right after the stack, for a rollback
  in the transaction and under the lock of its write.

Deviations:
- **`rollouts.targets` answers a key or a webhook without its name** (kind and id). The brief asks for the name in every entry, but
  `rollout_targets` is a platform table whose rows outlive a deleted customer, and the name is the customer's own words.
  `upgrades.*` and the answer of `rollouts.rollback` have the name.
- `workflowId` became optional in the staff contract: an entry of a key has none.
- A paused webhook gives the notice: it collects events and sends them when resumed. "Off" is `disabled`.
- The advice "give it another role" is told as "make a new one with that role": the role of a key or a webhook cannot be changed.
- For an upgrade the read stands before the lock of the write, because `commitVersion` takes no check and `packages/config/src` is
  frozen here. **For the reviewer:** a key or webhook made in the moment between that read and the write is not in the notice.
- There is no rollout screen in the console, so none shows it; the runbook says to read the answer.
- Every role of the stack is now asked, not only those a workflow runs as; a role without a condition costs no policy.

Skipped: nothing that needs an account. `pnpm test:a11y` and the browser suite were not run on their own; no browser test draws
these lines (`e2e` is protected), the DOM test covers them. Rule 14: nothing generic was built, so nothing was searched.
