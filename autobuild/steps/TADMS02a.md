# TADMS02a · Attack cases first

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1284. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1284`.
- Beside: one at a time of TADMS02b, TADMS01a, TADMS03, TADMS18a, TADMS18b. Beside a database step (TADMS03, TADMS04, TADMS05): no
  full run while that one is open (contract section 3).

## Outcome

Every way we could think of to give a tenant another tenant's account, Page or money is written down as a case with the answer that
must follow, before the code. Later steps run the cases; at acceptance none may be left unrun.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- docs/design/part-41.md lines 919 to 956 (10.1)
- with `req`: Q41.1284, Q41.1210, Q41.1211, Q41.1216, Q41.1220, Q41.1223, Q41.1224, Q41.1226, Q41.1227, Q41.1230 to Q41.1234,
  Q41.1253, Q41.1260, Q41.1265, Q41.1266
- `packages/server/test/isolation/part-14.test.ts` (how a suite of numbered attack cases reads)
- `autobuild/plan.json`: ids and titles of the steps

## Owns

- `packages/server/test/advertising/managed/attacks/{foreign-ids,hand-accounts,pages,swapped-ids,lying-platform,greedy-tenant,leaks,people}.json`
- `packages/server/test/advertising/managed/attacks/cases.ts`, `packages/server/test/advertising/managed/attacks/cases.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- One file per point of Q41.1284, in its order: `foreign-ids`, `hand-accounts`, `pages`, `swapped-ids`, `lying-platform`,
  `greedy-tenant`, `leaks`, `people`. Each `{ group, cases: [{ id, title, given, attempt, expect, step }] }`. `id` is
  `M<point>-<n>`. `given` and `attempt` are concrete (tenants T1 and T2, platform, ids, instants), so that a builder can set them up
  without asking. `expect` can be checked: answer code, rows, requests sent, task or alarm code.
- `step` is the first step that can really run the case and whose checks in `autobuild/plan.json` have `attacks --step <its id>`;
  `attacks --complete` refuses any other. A case that needs only a database function goes to TADMS04 or TADMS05; a rule without a
  platform to TADMS11a, TADMS12a or TADMS13a; one with a platform to a step after TADMS08b; the proof of a Page to TADMS16b;
  invoices to TADMS25.
- The five and the three further cases at the end of Q41.1234 ("Who connects it") need TADI too. Write them in `pages` as cases
  about what `pageProof` answers at each time, which TADMS16b can run alone; the test through both tracks is not one of these cases.
- `cases.ts` exports `managedCase(id): ManagedCase` (an unknown id throws) and the type. A test runs a case by calling it with the
  **literal** id.
- At least 45 cases, each half sentence of the eight points at least one. Add from what the reviews found: two tenants that enter
  one account at once; staff give T1 the account made for T2; a Page `granted` before we asked and one still `pending`; a slot whose
  tenant was deleted and whose id comes back; a marker of ours in an account of another manager; a list that answers another account
  beside the one asked for; a transfer back whose answer names another account; `force` on an account in doubt; a tenant that
  changes its trade after `allow`; `deposits.*` with `manage` only; a name with brackets that looks like a marker.

## Done when

- `cases.test.ts`: ids unique and well formed, each group present, every member filled, `managedCase` throws for an unknown id
- `node autobuild/steps/tadm-checks.mjs attacks --complete` passes
- the report lists per group what was left out and why (`Left out:`)
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/attacks/cases.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --complete`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS02a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS02a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Left out:`

## Out of scope

- Worked amounts, tenants for the choice of accounts, money timelines (TADMS02b).
- Any product code.

## Review

By an agent that did not see the work, on Opus at high effort. Do not start from the builder's list: write ten attacks of your own
first, then compare, and add what is missing. Check that every `step` can really run its case. A reviewer does not run the full
`pnpm verify` (contract section 1).
