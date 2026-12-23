STATUS: DONE

# TADIS07a: record type and role, the rule

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

New: `packages/server/src/advertising/leads/binding.ts`, `templates/crm/ads/leads.json`,
`packages/server/test/advertising/leads/binding.test.ts`, `packages/server/test/advertising/leads/support.ts`.

## Done when

`pnpm test packages/server/test/advertising/leads/binding.test.ts`: `Test Files 1 passed (1)`, `Tests 43 passed (43)`. In it:

- on the CRM template type, fields and role equal `leads.json`: "type, fields and role are those of leads.json".
- table of roles: 15 rules in "leadRoleFits and chooseLeadRole" (`read` and `create` with a condition and with `via`, each
  required field hidden and readonly, no `create`, no `read`, no right); each of the seven grants alone, `customize` among them;
  deleted (`role-4`, and published in the database); several that fit (fewest types, then lowest id); none.
- a stale binding, a renamed key, an optional field that is gone or changed its type: "a stored binding".
- in the database: the chosen role finds the record it wrote (`get`, `list` by e-mail) through `leadStore`, which refuses the
  deal type the role itself may create; a published grant makes the role `role_too_wide`; an own role no longer published is
  `role_gone`.
- no file of `templates/crm/objects/` changed: `git diff --quiet HEAD -- templates/crm/objects` exits 0.
- `node autobuild/steps/tadi-checks.mjs free`: `tadi-checks free: ok`; `attacks TADIS07a`: `tadi-checks attacks: ok` (role-1 to
  role-5, foreign-ids-16); `scope TADIS07a`: `tadi-checks scope: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0.
- also run, because the template folder has a new subfolder: `tools/seed` tests (index, crm-seed, order), `crm-template.test.ts`
  and all of `packages/server/test/advertising/leads`: 6 files, 86 tests passed.

Rule 14: nothing searched for, the step is platform-specific. Used from the repository: `resolveByKeys` and `restrictStore`
(`binding/by-keys.ts`), `buildServicePolicy` and `grantsOf` (`@erp/permissions`), `rolesOf` (`@erp/config`); in the tests
`scheduleTenant`, `principalOf`, `staleKeysByKeys`, `withoutGoneOptionalByKeys`.

Provides: `packages/server/src/advertising/leads/binding.ts`:
- `LEAD_REQUIRED_KEYS`, `LEAD_OPTIONAL_KEYS`, type `LeadFieldKey`; `LEAD_SPEC: BindingSpec<'lead', 'leads'>`
- `interface LeadBinding { typeId; fields }`, the member `lead` of what `by-keys.ts` stores: store `{ lead: binding }`
- `resolveLeadBinding(schema: SchemaView): { binding: LeadBinding; issues: [] } | { binding: null; issues: BindingIssue<'leads'>[] }`
- `sourceOption(schema: SchemaView, binding: LeadBinding): string | null`
- `leadRoleFits(config: EffectiveConfig, roleId: string, binding: LeadBinding): LeadRoleFit`, `LeadRoleFit = { ok: true } |
  { ok: false; code: LeadRoleCode }`, `LeadRoleCode = 'role_gone' | 'role_too_wide' | 'role_cannot_create'`
- `chooseLeadRole(config: EffectiveConfig, binding: LeadBinding): string | null`
- `leadStore(store: RecordStore, binding: LeadBinding): RecordStore`; `LeadTypeNotBoundError` (code `leads_type_not_bound`)

`packages/server/test/advertising/leads/support.ts`: `leadTenant(prefix?, { objects }?)`, `publishObjects(t, objects)`,
`changedRole(id, { grants, lead })`, `ownRole(id, key, rules, { grants, name }?)`, `removed(id)`, the ids of the template's lead
fields and roles, `actor`.

Deviations:
- No changed file outside "Owns". None of the functions takes `now`: none of them depends on the time.
- `leadRoleFits` does not look whether the binding is stale. A caller asks both, as TADIS07b's brief does (`readByKeys` with
  `LEAD_SPEC`, then `leadRoleFits`).
- `role-3` says that T1 added a field with the key `message`. A tenant's own keys must begin with `x_`, so the case runs on a
  configuration in memory that is not published. In practice an optional field is bound by its key only when a template has it;
  a tenant's own field is bound by its id (TADIS07b, `storeBinding`).
- The `sales` role of the template cannot be removed alone in a published version, because pages and navigation name it. The
  removal of `sales` is tested on configurations in memory; the published removal uses a role of the tenant's own.

For TADIS07b: its brief requires only `name` in `storeBinding`, but `email` and `phone` are required here, so `readByKeys` reads
a stored binding without them as stale. Either staff must name all three, or the two become optional in `LEAD_SPEC`.

The repository's typecheck does not read `packages/server/test`; the test files of this step were type-checked once with a
temporary configuration (since removed). It found one error in them, a possible null, which is corrected.

Skipped: none.
