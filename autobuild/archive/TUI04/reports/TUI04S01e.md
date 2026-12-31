STATUS: DONE

# TUI04S01e: an upgrade says when a role's own condition starts to pick records by a hidden value

`roleConditionNotices` stands beside `workflowUpgradeIssues` in `packages/server-admin/src/config/upgrade-check.ts`.
An upgrade or a rollback is written as before; its result has `notices` (`role_condition_hidden`: `workflowId`, `roleId`,
`typeId`, `action`, `fieldId`, `reaches`; ids only). The console shows them.

Verify: exit 0

(The second full verify, by the track session, on the final code: exit 0 in 2,776 s; 110,971 passed, 63 skipped.)

(The first full verify, run by the track session on the step's code: exit 1 in 2,934 s; 110,970 passed, 63 skipped, 1 failed:
`packages/server/test/procedures/number-pattern-access.test.ts`, "the role without the date: records.get and records.list carry neither
field". It looked for the text `2019` in the whole answer, and the random field id `01a2ab93-ab55-7ac1-85ff-aee27d512019` held it; no
hidden value was in the answer (TADB-F9 of `autobuild/FINDINGS.md`). `verified` does not let it be set aside, because the test reaches
code of this track, so the track session repaired it by cause: ids, and only ids, are taken out before the text is looked for, in the
records and in the CSV. Planted: the hidden date in the answer, 4 red; only an id with 2019, 0 red. **For the reviewer: read this
repair too, it is a test about hidden fields and the track session wrote it.**)

## Done when

U is `packages/server-admin/test/upgrades/role-condition-notices.test.ts` (12 tests), A is `upgrades.test.ts` beside it.

1. **The notice.** U: "the role keeps its condition and the version makes its computed field read what is hidden" (tenant's
   workflow, staff's alone, the tenant's role), "the same when the write changes the workflow too", "through two computed
   fields in a chain", "a number pattern ... and a reference into a type the role cannot read", "staff's workflow and role
   alone: the tenant made the field read a hidden one ..." (the third look), "the condition of a branch, and the link a branch
   goes through", "each action and each workflow". Each asserts too that `workflowUpgradeIssues` answers `[]`. None of this
   existed before: with the code before the function is missing, so every test is red.
2. **No notice.** U "says nothing": the field stays visible; the role may read the hidden field; the condition reached it
   before; switched off; run as the triggering user; removed; a schema change that does not touch it; no condition.
3. **Real database, staff API.** A "TUI04S01e plan and apply", "TUI04S01e rollback", "TUI04S01e rollout" (planned, applied and
   rolled back through `rollouts.*`), "TUI04S01e plan: an upgrade the workflow checks refuse is not said to go through".
   Without a notice the member is absent, not empty.
   **The console**: `apps/admin/test/upgrade-notices.test.tsx`, with the same notice: rollback, review and the page of several
   tenants, before and after, in `en` and `ar-XB`; an unknown code; ids without the right to read the configuration.
4. **`workflows.check`**: see below. It is silent; it contradicts nothing.
5. **Documents.** `docs/DECISIONS.md`: why no refusal (first line of TUI04S01e) and the record line of configuration.md §10.7;
   `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. RUNBOOK: "An upgrade that asks for a look
   at a role's condition", and steps 4 and 3 of the rollouts. THREAT_MODEL: the workflow row.
6. **The full verify**: see above.

Commands run on the final code:
- `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades apps/admin/test packages/i18n`:
  `Test Files 50 passed (50), Tests 670 passed | 2 skipped (672)`.
- `vitest run` of `packages/server-admin/test/{upgrades,rollouts,contract}`, `apps/admin/test`, `packages/i18n`: 342 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Run before one last small change (`planTenantUpgrade` gives no notices when the upgrade is refused), not repeated:
- `pnpm kpi:k2 --gate`: `K2: 100% (23830 of 23830 matrix cases pass, 0 fail)`.
- `pnpm test:e2e e2e/admin/upgrades.spec.ts e2e/admin/upgrade-review.spec.ts`: 5 passed.

Faults planted one at a time against U and `upgrade-check.test.ts` (104 tests), files restored, sha256 equal:

| Fault | Red |
|---|---|
| schema of `before` on both sides | 7 |
| the policy as built, not as the store applies it | 8 |
| `shownBy` follows one level only | 3 (1 in U, by `reaches`; the hiding itself follows any depth in `effectivePolicy` of `@erp/records`) |
| branches left out | 1 |
| the notice put among the issues | 9 |
| what the condition reached before not asked | 1 |
| a refused condition told again | 1 |
| switched off workflows judged | 1 |
| the role as it is, on the schema before | 2 |
| `read` only | 2 |

`git diff` of `upgrade-check.ts` removes only the import line and one header line: no line of `workflowUpgradeIssues` changed.

## Every place that holds a role's own condition

| Place | Evaluated by | Can a hidden value decide in a run? |
|---|---|---|
| `rules.<type>.read/create/update/delete.when` | record store, `compileRule` (`packages/records/src/store/condition.ts`), on the policy of `buildServicePolicy([role])` | yes: covered |
| `via` of these: the link field, and the action's `when` on each branch | `compileRule`, `branchesOf` | yes: covered |
| the target type's `read.when`, which a branch asks | the same file | yes: covered as the `read` of that type in the same role |
| `rules.<type>.actions.<key>` (`export` included) | `packages/records/src/store/actions.ts` (`allows`, `list` with `action`) | not in a run: asked by CSV, print and portal requests and "explain access" only. Not covered |
| `tagRules`, `tags` | `expandTagRules`: they make `fields` entries, they hold no condition | no; they hide fields, which `roleDefOf` with the schema of each side takes in |
| trigger `when`, trigger `fields` | `conditionHolds` in `workflows/triggers.ts`, as the principal | no: a hidden field gives false or never matches. The condition of the workflow, not of the role |
| step conditions, values, recipients (`userFields`), templates, the ai step | the step evaluator as the principal, through its store | no: hidden fields are not there. Which records they reach is the role's `read`: covered |
| recipients by role (`to.roles`) | `holdersOf`: members of the role | no condition |

Beside workflows, webhooks and API keys act on a role's conditions too (`procedures/webhooks.ts`, `api-keys/store.ts`, both with
`conditionIssues` when they are made). An upgrade says nothing of those; not in this brief, for the chain session.

## Would `workflows.check` say the same afterwards?

No, it says nothing, and it does not contradict the notice: `workflowCheck` (`packages/server/src/procedures/workflows.ts`) looks
at the body only (formulas, references, `runAs`), never at the conditions of the role. Run (a script outside the repository) on
the upgraded stack, `total` reading the secret:

| The admin | upgrade | `workflows.check` | publish, workflow unchanged | publish, workflow renamed |
|---|---|---|---|---|
| sees the secret | 0 issues, 1 notice | `[]` | `[]` | `[]` |
| does not see it | 0 issues, 1 notice | `[]` | `[]` | `run_as_exceeds`, hidden, `read`, `total` |

For the chain session: in the last case the editor shows no problem and publishing then refuses a rename. That gap is older
than this step (check never asked `serviceRoleIssues`); after such an upgrade more admins meet it.

## Callers and screens followed

- `conditionFields` is newly exported from `publish-check.ts` and `@erp/server`; it existed, nothing in it changed.
- `applyUpgrade`: `upgrades.apply`, the rollout wave, `tools/seed` (reads `ok` only). `planTenantUpgrade`: `upgrades.plan`,
  rollout planning. `rollbackUpgrade`: `upgrades.rollback`, `rollbackRollout`.
- **Rollouts** take the notices without a migration: in the jsonb `rollout_targets.summary`, taken out into `notices` by
  `rollouts.targets`; `rollouts.rollback` lists them per tenant.
- **There is no rollout screen in the console** (nothing under `apps/admin/src` calls `rollouts.*`), so none shows them; the runbook
  says to read the answer.
- **The workspace's admin**: neither `apps/client/src` nor `packages/builder/src` shows upgrade issues today (the version list only
  knows the source `upgrade`), so no screen was built. TUI04S09b shows it with the workflow's problems.

Deviations:
- `reaches` (ids of the hidden fields the condition's field reads) was added to the entry the brief lists, and `code`.
- `packages/api-contract-admin/src/index.ts` exports the type `UpgradeNotice` (one line outside "Owns", for the console).
- `upgrades.plan` gives no notices when the workflow checks would refuse the upgrade. Seen on the way, older and not changed:
  `upgrades.plan` does not answer those workflow issues at all, so staff learn of the refusal only at `upgrades.apply`.
- The limits of "did not before" (a new workflow on a role that already reached a hidden field gives nothing) are in
  `docs/DECISIONS.md`, as the brief has them.
- `pnpm test:a11y` was not run, and no browser test draws the notice (`e2e` is protected): the DOM test covers it (`role="status"`).

Skipped: none that needs an account. Rule 14: nothing generic was built, so nothing was searched.
