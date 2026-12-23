No changes needed.

# TADIS07a, review

No problem found that a change in this step should fix. No code, test or frozen contract file was changed.

Run in this review:
- `pnpm test packages/server/test/advertising/leads/binding.test.ts`: 1 file, 43 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tadi-checks.mjs` `free`, `attacks TADIS07a`, `scope TADIS07a`,
  `report TADIS07a 'Rule 14:' 'Provides:'`: ok. (`scope` failed once on log files this review had put in the
  worktree; they were deleted and it passed.)
- Not run: `pnpm verify`, as the brief says.

## Checked

- **A fitting role that cannot read back what it writes.** Not found. `leadRoleFits` asks for `read` and `create` without
  `when` and without `via` in the policy of `buildServicePolicy`, the same function `principalOf` builds the run's store with.
  A condition that is refused or malformed becomes "not allowed", so it does not fit. Tried in the database with a temporary
  test (deleted): the narrowest role that fits (read and create on the lead type, every unbound field hidden) was chosen,
  created a record and found it by `get` and by `list` on e-mail and on phone, limit 2.
- **More than leads through `leadStore`.** Not found. All 11 methods of `RecordStore` go through `restrictStore`, and the test
  compares its list of methods with the store's own. On the lead type the store does what the role may do, update and delete
  included; the brief limits it by type only.
- **Grants.** `grantsOf` covers all seven keys, each is tested alone, and `customize` implies the builder ones.
- **Choice of the role.** Count, then lowest id (`rolesOf` sorts by id); names are never read. Rights with a condition count as
  "may change", which is recorded in docs/DECISIONS.md and is the careful reading.
- **Binding.** Types and optional fields as in the brief; `status` and `owner` are not bound; `sourceOption` compares the
  option's id, the only name an option has in the schema.
- **Attack cases** role-1 to role-5 and foreign-ids-16: each test makes the attempts of its case and expects its answers.
- **Tests, scope, secrets.** No weakened or empty test, no stub, nothing copied, no value of a lead in an error or a log; no
  server code reads `leads.json`; `templates/crm/objects/` is unchanged.

## For later steps (not faults of this one)

- TADIS07b: its brief requires only `name` in `storeBinding`, but `LEAD_SPEC` requires `email` and `phone` too, so
  `readByKeys` would read such a binding as stale. The builder's report says so as well. In addition: `leadRoleFits` answers ok
  for a binding that lacks `email` or `phone` (an absent field is not a closed one), so it does not catch this; the check of the
  binding has to come first.
- TADIS12a: a tenant can make the bound `name` a computed or numbered text field. The binding still fits, and the record store
  drops the sent value without an error (`dropComputed`, `dropNumbered`). Compare with the record as written, as step 5 of
  Q41.1627 says, so that the name goes to `left_box`. Read in the code, not run.
