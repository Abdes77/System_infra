# TADYS06a · Foundations: dependencies, charge rows, customer, currencies, test rig

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS06a > .tmp/run-TADYS06a.out 2>&1 &   # log: .tmp/tady-TADYS06a.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS06a.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS06a packages/server/test/advertising/funds/charges.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

The parts every later step uses exist and are tested: `deps.ts` (dependencies, `FundsError`, `changeFunds`, the points for crashes and races), `charges.ts` (rows of `ads_charges`, period, floor, a charge of 0,
`applyPaid`), `currencies.ts`, `customer.ts` (a customer that two organisations share is never charged; which card), the text module with its catalog, and `support.ts`, the rig of all later tests of the folder.
A charge of 0 takes effect at once: its budget is in force and the event is written, because no invoice will ever announce it.

## Read

- autobuild/SPEC.md: Q41.509 (floor, currencies), Q41.510, Q41.511
- autobuild/steps/TADY-contract.md sections 0, 4, 5, 6 (`fee.ts` to `customer.ts`), 8 (budget in force) and 14
- packages/server/src/billing/store.ts (`tenantOfCustomer`, `customerOfTenant`), types.ts, advance-job.ts lines 125 to 165 (system actor)
- packages/server/src/connectors/text.ts
- packages/money/src/currencies.ts (`currencyDigits`)
- packages/server/test/billing/support.ts, packages/server-admin/test/credits/support.ts lines 35 to 80 (tenant with a customer)
- docs.stripe.com/currencies.md (zero- and three-decimal currencies, minimum amounts; `grep`)

## Owns

- packages/server/src/advertising/funds/deps.ts, charges.ts, currencies.ts, customer.ts, text.ts, locales/en.json, index.ts
- packages/server/test/advertising/funds/support.ts, charges.test.ts, customer.test.ts

## Do not change

`packages/server/src/billing/**`; the stand-in.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Provides contract section 5 (`deps.ts`) and section 6 from `charges.ts` to `customer.ts`, and `inForce(funding, now)` of section 8 (in `charges.ts`, used by `applyPaid`).
- The rig's `deps(at)` lets a test throw at a point or wait there until the test goes on (races).
- Currencies: read Stripe's list; a currency whose Stripe minor unit differs from `currencyDigits` is left out, and the test proves the rule over the whole list.
- The check `no-crm-code` refuses `company`, `contact` and `deal` in strings of `packages/*/src`.

## Done when

- `charges.test.ts`: `charges: rows` (fee, period with `#n` after a void and for raises, floor), `charges: zero` (paid without an invoice, budget in force, event, for all three purposes), `charges: budget in force` (a paid renewal for next month changes it only when the month begins; every other paid charge at once; `applyPaid` refuses a void one), `charges: currencies`
- `customer.test.ts`: `customer: whose` (none, one shared by two organisations, another tenant's), `customer: which card` (customer, subscription, none)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS06a packages/server/test/advertising/funds/charges.test.ts` passes

## Out of scope

Invoices (S06b); booking (S07a); errors and tries (S08).

## Review

Check the rig as well: does its clock reach the stand-in, does a wait at a point really let the other call run, does a tenant of one file ever meet another file's?

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS06a:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
