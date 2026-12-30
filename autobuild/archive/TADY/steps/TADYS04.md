# TADYS04 · The fee: resolving it, and staff setting it

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS04 > .tmp/run-TADYS04.out 2>&1 &   # log: .tmp/tady-TADYS04.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS04.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS04 packages/server-admin/test/advertising/fees.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

Staff can set our percentage per plan and per tenant, and the server can say which percentage holds. `fee.ts` has `feeOf`, `resolveFee`,
`feeOfTenant`, `setFeeOverride` (contract section 6). The router `advertisingFunds` exists with `fees.list`, `fees.setPlan`, `fees.setTenant` as in the
table of Q41.524; each write leaves its `platform.staff_audit` row, the tenant override also the tenant's audit row with the staff id.
A change never touches a charge that exists (there is no code that would).

## Read

- autobuild/SPEC.md: Q41.506, Q41.524 (the three `fees.*` rows and the text below the table)
- autobuild/steps/TADY-contract.md section 6 (`fee.ts`) and section 0 items 4, 5
- packages/server-admin/src/procedures/setting-presets.ts (form: `authDb('admin')`, one transaction with `context.audit.record`), base.ts, and lines 30 to 75 of tenant-config.ts (staff actor, `getTenantDb`)
- packages/api-contract-admin/src/contract.ts: `settingPresets` and `adminContract`; src/meta.ts
- packages/server-admin/src/audit.ts lines 1 to 60
- packages/money/src/rates.ts (`roundHalfAway`)
- packages/server/src/index.ts lines 1 to 30

## Owns

- packages/server/src/advertising/funds/fee.ts, index.ts
- packages/server/src/index.ts (one export block from `./advertising/funds/index.ts`)
- packages/api-contract-admin/src/advertising/funds.ts; one import and one member `advertisingFunds` in src/contract.ts
- packages/server-admin/src/procedures/advertising/funds.ts; the import and the member `advertisingFunds` in procedures/index.ts
- packages/server-admin/src/audit.ts (`advertisingFunds.fees.list` in `READ_ONLY_PROCEDURES`)
- packages/server/test/advertising/funds/fee.test.ts, packages/server-admin/test/advertising/fees.test.ts
- Tests that pin exact lists, each by its new entries only: packages/api-contract-admin/test/contract.test.ts (the groups: list and title), packages/server-admin/test/coverage.test.ts (the refused permissions: `advertising.money`), packages/server-admin/test/gate/gate.test.ts (the handlers), packages/server-admin/test/overrides/no-record-data.test.ts (an input per procedure). T11E and T13E edit the last two as well

## Do not change

`roles.ts` and the migrations (S01 made the permissions).
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Contract, all by `adminProcedure`: `fees.list` `advertising.read`; `fees.setPlan`, `fees.setTenant` `advertising.money`. `feeBp` is an integer from 0 to 10,000 in
  the schema. An unknown plan: `VALIDATION` `unknown_plan`; a malformed tenant id: `VALIDATION` `invalid_id`; an unknown tenant: `NOT_FOUND`.
- `fees.list` gives every plan of `platform.plans`, with null where no fee is set.
- `setFeeOverride` writes `tenant.ads_funding` through `commitChange`, action `advertising.funds.fee_override`, and makes the row when it is missing.
- S13a adds `funds: {...}` beside `fees` in both files; TADS later mounts the router under `admin.advertising`.

## Done when

- `fee.test.ts`: title `fee: resolving` (override, plan, neither, 0 at either level, half cents both ways, the largest safe amounts by `bigint`)
- `fees.test.ts`: titles `advertisingFunds.fees` and `advertisingFunds.fees: refused` (each procedure without its permission, `support` can list and not set, bad numbers, unknown plan and tenant; a refused call writes no audit row and no value)
- the staff matrix, coverage, gate, no-record-data, contract and staff isolation suites pass; in them only the named lists grew
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS04 packages/server-admin/test/advertising/fees.test.ts` passes

## Out of scope

The agreement and the lower-fee rule (S08); every `funds.*` procedure (S13a); screens.

## Review

Check that no input reaches another tenant than the one named, that `support` cannot set a fee, and that 0 and null are never confused.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS04 | second look at the three fee procedures, their permissions and audit rows (independent review done on Opus at high) | git log --oneline --grep '^TADYS04' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS04:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
