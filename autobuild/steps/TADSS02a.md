# TADSS02a · Attack cases first

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1195. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1195`

## Outcome

Every way we could think of to spend for the wrong tenant, past a limit, twice, or without a right is written down as a case with
the answer that must follow, before the code. Later steps run the cases; at acceptance none may be left unrun.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 919 to 956 (10.1)
- autobuild/SPEC.md: Q41.1195, and with `req`: Q41.1108, Q41.1120 to Q41.1123, Q41.1137, Q41.1141, Q41.1151, Q41.1154, Q41.1165,
  Q41.1185
- packages/server/test/isolation/part-14.test.ts (how a suite of numbered attack cases reads)

## Owns

- packages/server/test/advertising/attacks/*.json, attacks/cases.ts (types and reader), attacks/cases.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- A file per group of Q41.1195: `routes`, `foreign-ids`, `claim`, `door`, `people`, `lying-platform`, `clock`, `others-money`,
  `leaks`. Each `{ group, cases: [{ id, title, given, attempt, expect, step }] }`: `id` `A<group>-<n>`, `given` and `attempt`
  concrete (tenants T1, T2, accounts, amounts, instants, zones) so that a builder can set them up without asking, `expect` checkable
  (answer code, rows, requests sent, alarm code), `step` the step of the plan that runs it, an id of autobuild/plan.json after this
  one. That step's gate asks for it (`attacks --step`), so give each case to the first step that can really run it: a case that
  needs only the database functions to TADSS05a, 05b, 05c, 10a or 11a, one that needs a platform to a step after TADSS08a.
  **`attacks --complete` accepts only a step whose checks in the plan have `attacks --step <its id>` and that stands no later than
  TADSS28**: a case anywhere else would never be asked for.
- `cases.ts` exports `attackCase(id): AttackCase` (an unknown id throws). A test runs a case by calling it with the **literal** id:
  `node autobuild/steps/tads-checks.mjs attacks --all` finds the calls and is part of TADSS32's gate.
- At least the nine groups of the spec, each item of a group at least one case, and at least 60 cases. Add from what the reviews of
  the plan and the running tracks found: two connects of one tenant at once in both commit orders; a route taken by another tenant
  right after its release, and the leads from before; a reading that overwrites a newer one; days nobody read after an outage; a
  change half done and then refused; a worker that wakes after its row was claimed again; a budget lowered on the 10th that must not
  open the breaker; Meta's 613/1487632 and 613/4841018 must not stop an account's pauses; two accounts in two months at a month's
  turn; an image larger than 262,144 bytes; a stop whose answer is `unknown`; spending at TikTok that no listed campaign explains;
  `getAccount` with `cap: null`; a route left behind by a crash; the breaker opened by one tenant; an exact exposure written while a
  claim raises it.
- Amounts and dates are worked out by hand in the case (`why`), not by our code.

## Done when

- `cases.test.ts`: ids unique and well formed, each group present, every member filled, `attackCase` throws for an unknown id
- `node autobuild/steps/tads-checks.mjs attacks --complete` passes: at least 60 cases, the nine groups, every `step` a later step of
  the plan that runs `attacks --step` and is no later than TADSS28
- the report lists per group what was left out and why (`Left out:`)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/attacks/cases.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS02a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`, `Left out:`

## Out of scope

- The expected guard inputs for 12 states of an account: their type is the kernel's, so they are TADSS02b.
- Any product code.

## Review

By an agent that did not see the work, on Opus at high effort. Do not start from the builder's list: write ten attacks of your own
first, then compare, and add what is missing. A reviewer does not run the full `pnpm verify` (contract section 1).
