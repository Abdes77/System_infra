STATUS: DONE

TPREP1S03 "Templates". The draft `autobuild/failed/TPREP1S03-ahead.patch` was applied (`git apply --3way --exclude='autobuild/*'`), read against the brief and run for the first time. What I changed in it is under "Repairs".

Verify: exit 0 in 6377 s

Test tenants: before 129, after 129

Red run: test-5, run 1, exit 1, tree 6508eec1770b3938: tools/seed/platform.test.ts > seed:platform > copies FEATURES and creates the standard plan, idempotently; tools/seed/platform.test.ts > seed:platform > leaves plan standard with exactly the eight after the default call, and no plan has staff
Red run: test-6, run 1, did not end: packages/server-admin/test/export-delete/export-delete.test.ts > refuses to export or delete a tenant another region serves, before anything is written
Red run: test-5, run 2, exit 1, tree 580b59de2f186bf9: packages/server-admin/test/restore/swap.test.ts > an invoice written between the check and the end of the swap > V: an invoice posted before the swap begins refuses the swap, no invoice lost or rewound; packages/server-admin/test/restore/swap.test.ts > an invoice written between the check and the end of the swap > V: an invoice paid by a transaction the swap finds op… refuses the swap, no invoice lost or rewound; packages/server-admin/test/restore/swap.test.ts > an invoice written between the check and the end of the swap > V: an invoice paid by a transaction that locks a seco… refuses the swap, no invoice lost or rewound; packages/server-admin/test/restore/swap.test.ts > an invoice written between the check and the end of the swap > V: an invoice posted while the swap replaces the tabl… refuses the swap, no invoice lost or rewound; packages/server-admin/test/restore/swap.test.ts > B, never run > the stage of every tenant is empty after done, failed and cancelled
Red run: test-6, run 2, exit 1, tree 580b59de2f186bf9: packages/server-admin/test/export-delete/export-delete.test.ts > tenant export and deletion > refuses to export or delete a tenant another region serves, before anything is written

The full verify was not green in one go. All eleven parts are green on the final tree `580b59de2f186bf9`: nine in run 2, `test-5` and `test-6` in run 3.

- **Run 1, `test-5`: a fault of this step, repaired.** `packages/server/test/billing/support.ts` has a list of its own of the keys that no test plan holds, and `checklists.core` was missing there, so the plan `standard` of the test database got the key. The list has it now. I also deleted the one row this had left in `erp_test` (`platform.plan_features`, `standard` / `checklists.core`). I then stopped run 1.
- **Run 2, `test-5` (`swap.test.ts`), cause not proven.** The first failure is the test's own set-up, "the first invoice is still stored before the second one": it writes a row again up to 10 times until PostgreSQL stores it behind another. The other four follow from it (the run stayed open). Alone: 32 of 32 green. Nothing of this step is in that path.
- **Runs 1 and 2, `test-6` (`export-delete.test.ts`).** One case at its 5 s limit, 5,003 ms in run 1 and 5,006 ms in run 2. Alone it takes 3,344 ms. `autobuild/FINDINGS.md` names other cases of this file for the same reason. It can go red again, for the reviewer or the gate too.

One more red run, outside the full verify: `pnpm test tools/seed packages/server/test/billing/` had 2 failures in `advance-notices.test.ts` (claimed notices, `past_due:…:d3`). Alone the file was green (7 of 7), and it was green in `test-6` of runs 1, 2 and 3. I did not look for the cause.

## Done when

- **The named tests pass.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test <the paths of the brief, with packages/api-contract>'`: exit 0 in 195 s, 4531 tests passed. In the full verify on the final code, none failed: `checklists/templates.test.ts` 30, `checklists/origins.test.ts` 22, `isolation/procedures.test.ts` 554, `matrix/part-50.test.ts` 217, `test/assistant` 1346, `packages/config` 1831, `i18n.test.ts` 12.
- **Two editors at once; publishing twice; a reused key.** `templates.test.ts`:
  - "one save is written, the other is a conflict with the present version": the store's error holds version 3. Over the API the loser gets `CONFLICT` with the reason `version` and reads the present version with `.get` ("two editors save at once"). See Deviations.
  - "two publish one draft: one version", and "the same document again answers the version that is there".
  - "refuses a key with another meaning, names it, and writes nothing": `kind_changed: damage`, `option_reused: fuel.empty`, also against a version older than the live one.
- **Eight `ensureChecklistTemplate` at once.** `origins.test.ts`: one template, one version, one audit row, one event; eight with a newer document make one more version. "takes a new document while the company has not changed it, and none after". "refuses the key of another module, whoever calls" (`foreign_key`).
- **The 201st template.** "refuses the 201st template and takes it once staff raised the limit": `too_large`, then 200 with an override of 201. "is offered nowhere, stays readable, takes no change, and can be brought back" for an archived one.
- **Rights and the key.** `part-50.test.ts`, 216 cases: six procedures, three roles, member and support session, key on and off, three stages of payment. Without `customize` every change is `FORBIDDEN`, with the key off all six are `NOT_FOUND`, and only the allowed changes changed a template.
- **From the review of S02, limits.** "takes the most types, classes and languages there may be, and refuses one more": 101 types, 101 classes and a class key of 101 characters are refused (400, by the contract); a name over 32 kB as JSON is `too_large` (422); a name of exactly 32 kB with 100 classes is stored.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** exit 0 in 101 s, 32 s and 103 s, and again as parts of the full verify.
- **Lockfile.** `pnpm install --frozen-lockfile` passes with the line for `@erp/preparation`.
- **Test count.** `count.mjs --compare` named 13 titles as lost, all of them renamed: 12 of `cross-cutting.test.ts` whose title holds a range of procedures (6 ranges before, 6 now, for each of two attacks), and the title in `contract.test.ts` that lists the feature keys. Then `--write`: 3348 files, 147365 tests.

## Repairs to the draft

- A name had no limit on the length of a language tag, so one over 64 kB still reached the database. It is now measured in bytes.
- An `originKey` with a character PostgreSQL cannot store (`\0`) went into SQL. It is now an unknown origin (`NOT_FOUND`, `null` or `foreign_key`), with tests.
- `changed_at` was emptied when the origin's document was published. Migration 5000 says it stays from the company's first own version on, so it stays.
- `from: 'company'` and the description of the feature key failed the check `no-crm-code`.
- The billing test plan, as above.

## Decisions

Decision: name, record types and classes of a template hold at once on save; only the document waits for `.publish`. A draft equal to the live version is dropped.
Decision: `.publish` checks `expectedVersion` first, so the second of two at the same moment is a conflict. A document that was published before goes live again as the version it was.
Decision: once a template of an origin has had a version of the company's own, it stays "changed", also after `.takeOrigin` and publishing; a newer document of the origin is then only shown (`newerOrigin`) until somebody takes it.
Decision: `.takeOrigin` on a template that is not written yet, or not changed, first writes the origin's document as the live version, as the next start would, and then the draft.
Decision: `.archive` takes `archived: boolean`, so it can be undone. The limit counts templates that are not archived; `ensureChecklistTemplate` and starting never ask it.
Decision: `registerChecklistModule(name)` gives a module an `ensureChecklistTemplate` bound to its name; the plain export takes only the keys `pack.` and `neutral.`.
Decision: when an origin gives a key another meaning, starting keeps the version that is there; `ensureChecklistTemplate` answers `keys_changed`.
Decision: a template names at most 100 record types and 100 classes of at most 100 characters; its name has at most 32 kB in all languages.

Deviations:

- **`conflict` "with the present version".** The API answers `CONFLICT` with `reason: 'version'` and not the number. The shared error schema has no place for it, and adding one changes the published document of the public API (`packages/api-contract/openapi/v1.json`). `portal-settings` answers the same way. The store's error carries the version.
- **`from` is `'own' | 'origin'`**, not `'company' | 'origin'`: `pnpm check` (`no-crm-code`) refuses the word "company" in a string.
- **`templateOf({ tx, actor }, ref)`**, not `templateOf(tx, ref)`: it may write an origin, and the audit row needs the actor. It also returns `typeIds`, `classKeys` and `archived` for `offeredFor`. The draft of S04 already calls it this way; S14 must use `'own'`.
- **The limit key is an export of its own**, `CHECKLIST_TEMPLATES_LIMIT`, because a test fixes `ConfigLimits` at four members. The line in the staff's plan tab (`plan.tsx`) is type-checked only; that tab has no component test and I ran no browser test.
- **Changed outside "Owns"**, for wiring or because existing tests list every key or procedure: `docs/ARCHITECTURE.md` section 10, `packages/api-contract/test/contract.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/billing/support.ts`, `packages/config/test/limits.test.ts`, `packages/server/src/testing.ts`, `packages/server/package.json`, `pnpm-lock.yaml`, `.dependency-cruiser.cjs`, both language files, the assistant's `locales/en.json` and `rules/types.ts`, `isolation-inputs/types.ts`, `tools/test/count-baseline.json`. No frozen contract file.

Rule 14: nothing searched; the step is platform code only. No package from outside was added.

Skipped: none.
