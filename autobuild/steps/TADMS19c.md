# TADMS19c · No managed spending while nobody compares the bills

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1273, Q41.1241. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1273 Q41.1241`.

## Outcome

At a managed account nothing is launched, switched on or raised as long as no comparison of the platform's bills with our books is
registered, whoever asks for it, and everything that lowers, stops or reads goes on as before.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.36 6.37
  6.38 8`
- with `req`: Q41.1273, Q41.1241
- `packages/server/src/advertising/managed/{spending-gate,deposit-job}.ts` (TADMS25b, 19b)
- `packages/server/src/advertising/changes/claim.ts` (TADS): the one list of checks that may only refuse, after `guardChanges` has
  allowed; how it says that a change raises; the states and reasons of the journal. TADS plans the list as `changes/checks.ts`,
  `CLAIM_CHECKS` (its TADSS07d); then that file is meant wherever this brief names `claim.ts`
- docs/HOWTO.md: "Read a failing KAD2 history" (TADS)

## Owns

- `packages/server/src/advertising/changes/claim.ts` (one line in that list), `packages/server/src/advertising/changes/journal.ts`
  (the reason, where the list of reasons is closed)
- `packages/server/test/advertising/managed/gate-asked.test.ts`, `packages/server/test/advertising/changes/` (the stand-in is
  registered where a test launches at a managed account)
- `packages/server/src/advertising/locales/en.json` or where TADS keeps the text of a reason (one text)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- One line: a change that **raises** at an account of origin `managed`, by the claim's own word for raising, asks
  `managedSpendingRefusal()` under the locks. Refused: the change is `waiting` with `no_invoice_comparison` and is judged again as
  every waiting one; it is not `refused`, so the launch goes on by itself when the comparison is there. No new hook, no option and
  no second list.
- TADS's kernel calls a cap, a new campaign, a bid and new ads neither raising nor lowering. So the check is asked for
  **everything but what lowers**, and a cap that lowers must pass: when the list hands it over all the same, this check lets it
  through itself (`moreMinor` 0 or below what stands).
- Raising is a first launch, a campaign made or switched on, a budget or an end day raised, a cap raised, an undo that does one of
  these: basis `plan`, `policy`, `staff`, `undo`, `test` or `runner`, all the same. A pause, a removal, a lower budget, a cap with
  `moreMinor` 0 and every read are never asked, also at an account that runs already.
- A connected account never asks: the customer pays the platform itself.
- The tenant sees "we are preparing the payment of your advertising", staff the reason itself (TADMS26: `spendingRefused`).
- TADS's own tests and KAD2 that launch at a managed account register the stand-in in their frame; no test of TADS is weakened for
  it.

## Done when

- **red first:** `gate-asked.test.ts` is written and shown to fail without the line (`Red first:` in the report): the first
  launch, a later one, each raising change with each basis at a managed account waits with `no_invoice_comparison` and nothing is
  sent
- `the gate opens and the launch goes on`: the stand-in is registered, the same rows are claimed, none twice
- with the gate shut: a stop, the watchdog, a removal, a lowered budget, a cap of 0 and money back pass in the same minute; a
  connected account launches
- `the gate removed turns a test red`: with the line of this step taken out, and with that of TADMS19b taken out, one test each
  fails; the report names both
- attack cases: a change claimed while the registration comes; a second worker process without it; an account that became
  `managed` after the change was written; a raise hidden in a joined change
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/gate-asked.test.ts packages/server/test/advertising/changes
  packages/server/test/advertising/managed/deposit-claim.test.ts`, `node autobuild/steps/tadm-checks.mjs proof KAD2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS19c` exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS19c` (the full `pnpm verify`, contract
  section 1) ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Red
  first:`

## Out of scope

- Registering the real comparison (track TADM2). Opening accounts: no spending.

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Launch at a managed account by every way TADS has, with the gate
shut. A reviewer does not run the full `pnpm verify` (contract section 1).
