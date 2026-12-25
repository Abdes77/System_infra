# TADMS15c · Made by hand, and the first whole

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1226. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1226`.

## Outcome

Staff can put in an account they made themselves, and only the right one is accepted; and a tenant on the simulated platforms goes
from "started" to an open account.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.2 6.39 8`
- with `req`: Q41.1226, Q41.1220
- `packages/server/src/advertising/managed/{find,create,request,job}.ts`
- `packages/server/test/advertising/managed/attacks/hand-accounts.json`

## Owns

- `packages/server/src/advertising/managed/by-hand.ts`, `packages/server/src/advertising/managed/job.ts`
- `packages/server/test/advertising/managed/{by-hand,first-whole}.test.ts`
- to mend a seam at its cause: `packages/server/src/advertising/managed/`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `holdRequest`, `enterAccount` write rows (the staff procedures of TADMS26 call them); the job accepts only by Q41.1226 and answers
  with its four codes, which name nobody. The place is taken with `by_hand`; `ads_slot_used` gets parent, currency and zone as the
  platform answers them.
- `first-whole.test.ts`: one tenant per platform that needs no Page (Google, Microsoft) and one made by hand, from
  `advertising.started` over the money to `open`, through the jobs only, with one lost answer and one kill at a seam; two tenants at
  once under one manager; counts at the end against the simulator's truth.
- `Plan changes needed:` for the briefs that follow.

## Done when

- `by-hand.test.ts`: each of the four refusals; entered while the machine creates; entered by two tenants at once: one gets it
- `an account made by hand waits while unpaid` (contract section 6, point 39; through the runner): entered in `ok`, the stage
  `restricted` before the job runs: not accepted for use, the request waits; `ok` again: accepted
- `first-whole.test.ts` passes
- `attacks --step TADMS15c` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/by-hand.test.ts packages/server/test/advertising/managed/first-whole.test.ts
  packages/server/test/advertising/managed`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS15c`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS15c`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS15c` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Plan changes
  needed:`

## Out of scope

- The procedures (TADMS26).

## Review

By an agent that did not see the work, on Opus at high effort. Give tenant A the account made for tenant B: by name, by id, by time.
A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS13a: a request that holds an `external_id` cannot be sent, and no move changes or clears that id. After `unclear` with an id in the row, the answer `again` must adopt that account, or first clear the id in its own write.
- TADMS13a (review): pass `sentAt` of your own claim with every answer of a call. It is optional in `moveRequest`, and without it a late answer can meet a later claim or round with the same number of `attempt`.
- TADMS00: `ads_slot_used` and `ads_slot_extra` throw (`23514`) for an id, parent, currency or zone of a wrong form. Pass null for what the platform did not say, never an empty text.
- Contract section 6, point 37: opening an account is no spending and never asks the gate; nothing here registers a comparison, and the account opens all the same.
