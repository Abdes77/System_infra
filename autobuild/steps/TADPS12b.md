# TADPS12b · [after TADS] Staff procedures and the switches [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs of TADS the staff permission `advertising.manage` (4116), `advertising.read` of TADH, and the routers
`admin.advertising` in both staff packages.

Requirements: Q41.1311, Q41.1328, Q41.1329. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1311 Q41.1328 Q41.1329`

## Outcome

Staff with the right to do so can read, set, switch and take back rules without a deployment; everybody else is refused, and every
change has its audit row.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1311, Q41.1312, Q41.1328, Q41.1329
- packages/api-contract-admin/src/advertising/ and packages/server-admin/src/procedures/advertising/ (one procedure of TADS with
  its tests); packages/server-admin/src/audit.ts
- packages/server-admin/src/procedures/setting-presets.ts
- packages/server/src/advertising/policies/{rules,preview}.ts
- the permission matrix of the staff procedures of TADS

## Owns

- packages/api-contract-admin/src/advertising/policies.ts, packages/server-admin/src/procedures/advertising/policies.ts
- packages/server-admin/test/advertising/policies.test.ts
- added lines: the two routers, READ_ONLY_PROCEDURES, the matrix, the recorded contract if a check asks
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Another permission or role; packages/server-admin/src outside the named files
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- The table of Q41.1328, name by name. **The matrix rows are written first** and fail; then the handlers.
- Thin: every rule is checked and stored by functions of `@erp/server`. The staff audit row always (the rules themselves shortened
  to number and hash when they are large); the tenant's audit row for `setTenant`.
- `expectedVersion` differs: `CONFLICT`, `stale_version`, nothing stored. `setTenant` with `remove: true` deletes the row through
  `commitChange`.
- `clearPlatformRule` writes `meta_data_rule` (date, note, person); only then does the check accept `move_between_platforms`.
- `switch` is one row, read at the start of each job and in each claim; nothing keeps it in memory.
- No screen here: track TADU4 builds the staff's Rules screen on these procedures. No row goes into autobuild/UI_DEFERRED.md (the
  spec's text there is out of date since 23 December 2026). The report has a section "For the screens": what each procedure gives.
- One call gives what the screen shows: `get` returns each rule with its default, the tenant's override and who set it, **the staff
  member's name beside the id**; the same for each numbered set. The name comes from the platform side, no join with a tenant schema.
  Each procedure names its feature key.

## Done when

- each procedure with: no session, a tenant's admin, staff without the right, staff with `advertising.read` only, staff with
  `advertising.manage`
- switched off for all and for one: within a minute of the test's clock nothing is decided, a waiting raise ends `rules_off`, a
  proposed cut is carried out; the pace stays
- two staff at once with one `expectedVersion`: one `CONFLICT`
- a bad rule set: `VALIDATION` with all problems, nothing stored
- `move_between_platforms` on before `clearPlatformRule`: refused, for the set and for a tenant
- `node autobuild/steps/tadp-checks.mjs tests packages/server-admin/test/advertising/policies.test.ts
  packages/server-admin/test/coverage.test.ts packages/api-contract-admin/test/contract.test.ts` passes, and so do `pnpm test
  packages/server-admin packages/api-contract-admin`, `node autobuild/steps/tadp-checks.mjs proof K1`, `node
  autobuild/steps/tadp-checks.mjs proof K2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS12b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS12b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- `platforms.setOrder` (TADA). A page.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required for a change to permissions. Look at:
permissions: who of the staff may read, set and switch the rules, for one tenant and for all. Both report files and the line
`Reviewed on:`: contract section 2. A reviewer does not run the full `pnpm verify` (contract section 1).
