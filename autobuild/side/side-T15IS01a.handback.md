T15IS01a is built. Its Done-when tests, typecheck, lint and check pass on my cluster. Full verify, K1, gate, review and report were not run or written.

Patch: /tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS01a.patch

**Files changed**
- `templates/crm/objects/product.json` (new), `company.json` (7 fields and the country rule), `roles.json` (rules for `product`). All new ids are from `newId()`.
- `packages/config/test/templates/crm-product-upgrade.test.ts` (new)
- `packages/server/test/crm-template.test.ts` (describe `product`)
- Changed tests, for the report's `Changed tests:` line:
  - `packages/config/test/templates/templates.test.ts`: added `product`; title "twelve" is now "thirteen".
  - `packages/config/test/integration/crm-roles.test.ts`: added `product`.
  - `packages/config/test/format/field-options.test.ts`: it asserted that no field has `unique`. It now asserts exactly one, the CRM `product.code`, in the same way it lists deliberate auto numbers and delete rules.
  - `packages/server/test/record-jobs/publish-unique.test.ts`: it expected one unique-build job on a CRM tenant's first publish. It now expects two (`product.code` is the template's first unique field) and also asserts that `product.code` ends `active`.

**Tests run (after recreating the cluster, through the lock)**
- `crm-template.test.ts`, `crm-template-reach.test.ts`, `packages/config`, `server-admin/test/crm-upgrade.test.ts`, `record-jobs/publish-unique.test.ts`: 49 files, 1310 tests passed.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.
- `pnpm seed:templates` (into 5436): `published version 1`, then `unchanged at version 1`.
- `git diff --stat` for `pages.json` and `navigation.json` prints nothing.

**Wider runs, before the database correction (these do not count)**
- `record-jobs`, `procedures`, `print`, `schedule`, `inbox`, permissions part-36 and part-37, `crm-seed`, `server-admin` and builder puck tests: only `publish-unique` failed, which led to the change above.
- `publish-unique`, `workflows`, `limits`, `billing`, `background`, `ai` and `reports`: all passed.
- Only `publish-unique` of these was run again afterwards.

**What the report must say**
- `Key clash:` A tenant's own field keys must start with `x_`; anything else is refused with `reserved_key`. So a tenant's own Country or VAT number (`x_country`, `x_vat_number`) does not clash. The plan has no issue, staff see only the template's additions, and the tenant's fields and values stay beside the new empty `country` and `vat_number`.
  - Nothing copies the values over. T15IS06 copies the template's keys, so T15IS15 and T15IS20 must not assume a tenant's `x_` values are used.
  - `duplicate_key` (with `reserved_key`) happens only for a stored document holding the bare keys, which no builder writes. The test pins it, and that after renaming or removing the fields the plan has no issue and ids are unchanged.
  - The brief's premise that such a clash is "likely" is therefore wrong. Put this under `Deviations:`. Renaming there is done by editing the document in the test, because keys are permanent in the builder.
- **Existing pages:** the company form, detail and list pages name their fields, so they show nothing new. A company with no country still saves; this is tested, including an update that does not touch the country.
- **Where the new things can appear:** places that are not page definitions, such as CSV export, the builder, search and the AI schema, will include the new type and fields.
- `Verify:` comes from the main checkout.
- `UI_DEFERRED`: the brief says `autobuild/UI_DEFERRED.md` already lists these screens, so I wrote no new line.

**Lines to append:** to `docs/DECISIONS.md`, under the existing `## Final build, track T15I` heading:
```
- T15IS01a: the CRM `viewer` reads products without `unit_price`, as it sees no money field of a quote; `sales` reads products only; `admin` has all four actions.
- T15IS01a: the company country rule accepts a blank or two characters that are upper case and differ from their lower case (the formula language has no pattern test); letters outside A to Z that pass are caught at posting (T15IS04).
- T15IS01a: a tenant's own `x_country` or `x_vat_number` does not clash with the template's new company fields (tenant keys start with `x_`) and is not copied into them; `duplicate_key` arises only for a document holding the bare keys.
- T15IS01a: `product.code` is the CRM template's first `unique` field, so a publish of the template builds its keys; `field-options.test.ts` and `publish-unique.test.ts` now expect that one field and its job.
```

**Database use outside my cluster**
- Before your correction, `db:migrate --target test` ran twice against `erp_test` on 5432: once inside my first `pnpm test`, once by hand. Both printed `0 file(s) applied` with no new dated parts.
- In later runs before the correction, test setup tried to connect to 5432 for a scratch database that did not exist there, and failed.
- I never ran `seed:templates` against 5432. I undid nothing.
- I then recreated `16 t15iside01` as UTF8 and ran `db:setup`. It is still running.

**Uncertain**
- I did not run the isolation suites (`isolation`, `isolation-jobs`, K1). Their world is on the CRM template, so the extra unique-build job for `product.code` could matter there; the full verify will show it.
- One of my own background commands hit its time limit while `pnpm check` waited for the lock. I ran the tests, typecheck, lint and check again afterwards, and all passed.
