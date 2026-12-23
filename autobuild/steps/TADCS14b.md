# TADCS14b · Procedures for staff

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1726. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1726`

## Outcome

Staff see why results wait, say which option means "won" and which role reads, choose a target and set when bidding may count on
results, and never see a person or an amount.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.22 4.25 4.32` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1726, Q41.1724
- TADI's and TADS's staff procedures as the pattern: `packages/api-contract-admin/src/advertising/`,
  `packages/server-admin/src/procedures/advertising/`, `procedures/index.ts`, `src/audit.ts` and their tests
- `packages/server/src/advertising/results/staff.ts`, `packages/server/src/advertising/results/settings.ts`

## Owns

- `packages/api-contract-admin/src/advertising/results.ts`
- `packages/api-contract-admin/src/advertising/index.ts`
- `packages/api-contract-admin/src/{contract,index}.ts`
- `packages/api-contract-admin/test/*.ts`
- `packages/server-admin/src/procedures/advertising/results.ts`
- `packages/server-admin/src/procedures/advertising/index.ts`
- `packages/server-admin/src/procedures/index.ts`
- `packages/server-admin/src/audit.ts`
- `packages/server-admin/test/advertising/results.test.ts`
- `packages/server-admin/test/overrides/no-record-data.test.ts`
- `packages/server-admin/test/coverage.test.ts`
- `packages/server-admin/test/{staff-roles,gate}/*.ts`
- `tools/contract-frozen.json`
- `packages/server/src/advertising/results/staff.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Router `admin.advertising.results` with five procedures: `list`, `setup` (`advertising.read`); `setBinding`, `setBidding`,
  `chooseTarget` (`advertising.manage`). Inputs and answers as the table of Q41.1726. None waits for a platform; each that
  changes leaves the tenant's and the staff audit row; every id is looked up **under the named tenant**, another tenant's is
  "not found".
- `list` (with the `reason` of `sent` rows too: `untied`, `changed_after_sent`): no amount, name, address, record id or hash,
  also not in an error or an audit row. `setup`: binding by field names, role, targets with `choices`, at LinkedIn how many ties
  wait or were refused, last scan, counts by state for 30 days, `unmatched` by reason, the two numbers for bidding.
- `setBinding`: `expectedVersion`; type, field, option, qualified options, value field, way, reference and person fields, role;
  a role with a grant: `role_too_wide`. Sales already in rows keep them: one result of each kind for ever, also under a new
  binding.
- `setBidding { minSent, minShare, expectedVersion }`: for all tenants, bounds of 4161, staff audit row only. `chooseTarget {
  tenantId, accountId, kind, platformId }`: one of the stored `choices` or `new`; the route decides. `setup` says which
  connected Google accounts wait for this choice.
- **There is no "send again" and no override of consent**: no input, setting or right turns a `skipped` for consent into
  anything else; the test tries each procedure.
- What the repository wants of every staff procedure: mounted in `procedures/index.ts`, `list` and `setup` in
  `READ_ONLY_PROCEDURES` of `src/audit.ts`, an input for each in `no-record-data.test.ts`. A list under `test/contract/` or
  `docs/contracts/` that must grow: its DECISIONS line, `pnpm contract:record`, and the reviewer lists the path.
- Screens are left out (rule 16): the two lines of the spec's "Screens for later" go to TADCS17b.

## Done when

- `results.test.ts`: each procedure, a stale version, both audit rows, ids of tenant B in every member
- each without its permission, with `read` only, as a non-admin (the staff matrix and K2)
- every answer searched for a person's data, an amount and a hash
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server-admin/test/advertising/results.test.ts`, `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm
  kpi:k2 --gate`, `node autobuild/steps/tadc-checks.mjs attacks TADCS14b`, `node autobuild/steps/tadc-checks.mjs scope TADCS14b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Any screen; a procedure for the tenant.

## Review

By an agent that did not see the work, **on Fable at high effort** (the plan prints opus; section 6 says when it is Opus, with
its line in `autobuild/FABLE_OWED.md`). You get the question, the files and the attack cases, not the whole diff. The report
starts with `Reviewed on: fable` (or `opus`).

The question: can staff with `read` only, or with the id of another tenant's type, role, account or target, change where a
tenant's results go or what is bid on? Files, and no others: `packages/api-contract-admin/src/advertising/results.ts`,
`packages/server-admin/src/procedures/advertising/results.ts`, `packages/server/src/advertising/results/staff.ts`
(`setResultBinding`, `chooseResultTarget`), `chooseTarget` in `packages/server/src/advertising/results/targets.ts`, and their
tests.

Do not run the full `pnpm verify` (section 1).
