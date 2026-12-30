# TADYS02 · Expected results of the ledger, before the ledger

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it:

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
nohup node autobuild/steps/verify-proof.mjs run TADYS02 > .tmp/run-TADYS02.out 2>&1 &   # log: .tmp/tady-TADYS02.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS02.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS02 packages/server/test/advertising/funds/ledger.selftest.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the local test database (`pnpm db:setup`), run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.

## Outcome

The rules of the ledger exist as cases and properties that any implementation can be run against, and S03 may not change them.
They are functions that take the implementation (`LedgerApi`), in files that are no `*.test.ts`, so nothing is red or skipped until S03
adds its own test file. A self-test proves that they are right and sharp: a small, slow reference written only for the test passes
all of them, and each of at least eight wrong variants of it is caught.

- `types.ts` as contract section 3 (types and `LedgerError`; no logic).
- `ledger.cases.ts`: at least 40 named cases with numbers worked out by hand in a comment: receive, spend, correct up and down, refund,
  dispute lost and won, a refund that failed in full and one of which only the card part comes back, adjust up and down, `absorbed` made and taken back in parts, several charges at once,
  one dispute and one outside refund, each booked in two parts because the first did not fit (after a refund that failed), a gain above what was taken, the same key twice, a day with 0, a second currency, a loss above the rest in media, in fee and in tax, amounts at the
  limit of safe integers, −0. Each case: name, rows before, the entry or spend input, the rows expected or the error code, the
  view after. `export function ledgerCases(api: LedgerApi): { name: string; run(): void }[]`.
- `ledger.properties.ts`: `fast-check` generators of histories and one property per rule 1 to 7 of Q41.503 and per sentence of Q41.505,
  `export function ledgerProperties(api: LedgerApi, runs: number): { name: string; run(): void }[]`, seed fixed and printed on failure.
  Rule 7 holds only for histories in which no moment needed `absorbed`: the generator says so.
- `ledger.selftest.test.ts`: the reference (in `ledger.reference.ts`, at most 120 lines, by exact sums over all rows) passes; the wrong
  variants (for example: a new payment pays an old hole; `absorbed` not taken back; taken back twice; loss above the rest cut
  silently; a repeated key booked; a correction booked as the new total; 0 days forgotten; currencies mixed; a gain above `taken` accepted) each fail at least one case or property.

## Read

- autobuild/SPEC.md: "Words", Q41.503, Q41.504 (keys), Q41.505
- autobuild/steps/TADY-contract.md section 3
- pnpm-workspace.yaml (catalog), package.json (devDependencies), packages/server/package.json
- tools/checks/pins.mjs: the last entries of `allowedMajor`

## Owns

- packages/server/src/advertising/funds/types.ts
- packages/server/test/advertising/funds/ledger.cases.ts, ledger.properties.ts, ledger.reference.ts, ledger.selftest.test.ts
- pnpm-workspace.yaml (`fast-check` in the catalog), package.json and packages/server/package.json (devDependency `catalog:`), pnpm-lock.yaml
- tools/checks/pins.mjs: one entry `'fast-check': '5',` with its comment line (property tests, TADYS02; MIT, development only) among the companions of `allowedMajor`: the check refuses a catalog package it does not list

## Do not change

The migrations of S01.
Also protected in the plan: the frozen contracts, `tools/checks` (every file but `pins.mjs`), `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Consumes nothing but the spec. Provides the two test modules S03 runs and S14c reuses, and `types.ts` for every later step.
- `fast-check` 5.0.1 (MIT, development only; `autobuild/CHAIN_E.md` rule 10): rule 14 is settled. Track TADK adds the same lines; the later merged keeps one. Add it with `pnpm install`
  after the catalog line (the npm registry is reachable).

## Done when

- `ledger.selftest.test.ts` passes with `describe` titles `ledger expectations: reference` and `ledger expectations: wrong variants` (one case per variant, at least eight)
- at least 40 cases and at least 9 properties; the self-test asserts both counts; with 200 runs per property the file takes under 8 s, no case over 2 s
- one line changed in `tools/checks/pins.mjs` besides the comment; `node tools/checks/licences.mjs` and `node tools/checks/pins.mjs` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS02 packages/server/test/advertising/funds/ledger.selftest.test.ts` passes

## Out of scope

`ledger.ts` and everything that touches the database (S03).

## Review

Recompute at least fifteen cases by hand from Q41.503 without looking at the reference; read each property for a premise that makes it empty.

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.

Any report: `Rule 14:` what existing code was used or searched (contract section 1), and the choices of the step as `- TADYS02:` lines in docs/DECISIONS.md, section `## Final build, track TADY`.
