STATUS: DONE

# TADCS06: which record means "won", and which role reads

All commands below were run on the worktree's base `0cb303b94`. That base was committed by somebody else while this step was being
built (before: `c9f853b36`). It changes five attack files, none of them with a case of this step; everything was run again after it.

## Done when

1. **On the CRM template everything equals `results.json`; no file of `templates/crm/objects/` changed.**
   `binding.test.ts` "binds by itself to what templates/crm/ads/results.json says" (type, stage, `won`, `qualified` with `proposal`
   and `negotiation`, amount, the person by the reference that refers to the other type), and `role.test.ts` "finds in the CRM
   template the role results.json names". "a tenant on the CRM template" does the same with a real tenant: published
   configuration, the role's own record store, one sale read and listed, the firm type refused.
   `git diff --stat HEAD -- templates`: no output.
2. **`binding.test.ts`**: each way; 12 ties; a type without `won`; `qualified` after `won`; reference loops; stale after a deleted
   field, a deleted type, a removed option, a changed target; a renamed key is not stale.
3. **`role.test.ts`**: each grant, `customize` among them; `read` with `when`, with `via`; each hidden bound field; a role that is
   gone; two that fit; none; the reader refuses a fourth type, and the counting store counts no other method.
4. Commands:

| Command | Result |
|---|---|
| `node autobuild/steps/tadc-checks.mjs free` | exit 0, `free: 11 files read`, `tadc-checks free: ok` |
| `node autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/binding.test.ts packages/server/test/advertising/results/role.test.ts` | exit 0, `tadc-checks tests: ok` |
| `node autobuild/steps/tadc-checks.mjs attacks TADCS06` | exit 0, `Tests 84 passed (84)`, `tadc-checks attacks: ok` (all 16 cases, none moved) |
| `node autobuild/steps/tadc-checks.mjs scope TADCS06` | exit 0, `tadc-checks scope: ok` |
| `node tools/verify.mjs --only typecheck` | exit 0, `verify: pnpm typecheck ok in 73.1 s` |
| `node tools/verify.mjs --only lint` | exit 0, `verify: pnpm lint ok in 9.6 s` (its 93 warnings are not in files of this step: `biome check` on them reports none) |
| `node tools/verify.mjs --only check` | exit 0, `verify: pnpm check ok in 120.5 s` |

The first run of `--only check` was killed when the session shut down; the result above is of a complete second run. The full
`pnpm verify` was not run: it is the track session's (section 1).

Rule 14: no search on the registry: this is platform-specific code (the record store, permissions, our configuration). Used from
`main`: `restrictStore`, `rolesOf`, `buildServicePolicy`, `grantsOf`; in tests `principalOf`, `publishedConfig`, `scheduleTenant`,
`purgeTenant`, `readTemplate`. Nothing was copied or ported.

Provides:

- `packages/server/src/advertising/results/binding.ts`
  - `type PersonWay`, `interface LeadShape`, `interface ResultBinding` as in section 5
  - `type SaleIssue = 'lead_type_gone' | 'no_sale_type' | 'two_sale_types' | 'two_won_fields' | 'two_value_fields' | 'two_references' | 'two_email_fields'`
  - `findSale(schema: SchemaView, lead: LeadShape): { ok: true; binding: ResultBinding } | { ok: false; issue: SaleIssue }`
  - `bindingFits(schema: SchemaView, lead: LeadShape, binding: ResultBinding): boolean`
- `packages/server/src/advertising/results/role.ts`
  - `type RoleIssue = 'role_gone' | 'role_too_wide' | 'role_cannot_read'`
  - `roleFits(config: EffectiveConfig, roleId: string, binding: ResultBinding, lead: LeadShape): { ok: true } | { ok: false; code: RoleIssue }`
  - `roleFor(config: EffectiveConfig, binding: ResultBinding, lead: LeadShape): string | null`
  - `type ResultReader = Pick<RecordStore, 'get' | 'getMany' | 'history'>`
  - `resultReader(store: RecordStore, binding: ResultBinding, lead: LeadShape): ResultReader`
  - `resultLister(store: RecordStore, binding: ResultBinding): Pick<RecordStore, 'list'>`
  - `class ResultTypeNotBoundError` (`code: 'result_type_not_bound'`; names neither type nor record)
- `packages/server/test/advertising/results/support.ts`: `schemaOf`, `configOf` (the short form of the attack cases), `crmTemplate`,
  `countingStore`, `STORE_METHODS` and builders of fields and types

For later steps (09c, 09d, 14b):

- `personTypeId` is set only for the way `person`. For `self` and `lead` the person is the lead, and `emailFieldId` and
  `phoneFieldId` are those of the `LeadShape`; for `own` they are fields of the sale type.
- `resultReader` and `resultLister` cut the store they are given. They cannot see whose store it is: the caller passes the one of
  `principalOf` with the bound role, after `bindingFits` and `roleFits` on the same published configuration.

Deviations:

- `findSale` gives `issue` as a union of codes, narrower than the `string` of section 5.
- `roleFits` also counts a grant that `grantsOf` does not know as too wide: attack case shape-12 uses `export`, which is no key of
  `GRANT_KEYS`, and `grantsOf` alone would let it pass.
- The lines for `docs/DECISIONS.md` stand below and not in the file, because this is a worktree (brief, "Mark").

Lines for docs/DECISIONS.md:

- TADCS06: a sale type that refers to its own type (a renewal, a part) finds no person by that reference: the e-mail there is that of another sale's customer. The next way counts.
- TADCS06: two references of the way `person` are settled only when there are exactly two and one type refers to the other by a single reference while the other does not refer back, not even by a field of many references. Three references are a tie.
- TADCS06: two phone fields of the person type are no tie, as Q41.1703 does not list them: the phone stays null and the e-mail finds the person.
- TADCS06: a type with `won` whose own way or fields are a tie still counts as a sale type, so that it never makes another type the only one.
- TADCS06: `findSale` answers `lead_type_gone`, and `bindingFits` false, when the lead type or a field of its shape is gone or has another type: the role has to read that type in every run.
- TADCS06: `bindingFits` is false when a binding of the way `self` or `lead` names other e-mail or phone fields than the lead shape, when one names an id its way has no use for (a person type there would open a further type to the reader), and when `own` or `person` has neither e-mail nor phone.
- TADCS06: "the order of the published configuration" for roles is the one the configuration lists them in: by `order` (absent counts as 0), then by id.
- TADCS06: any grant of a role that is not `false` makes it too wide, also a key this version does not know.

Skipped: none; the step has no live check.

UI deferred: none; the step has no screen.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
