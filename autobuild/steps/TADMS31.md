# TADMS31 · Fable review 4: permissions, leaving, the proof

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief. Nothing
  here needs TADY: the real comparison has a review of its own in TADM2.
- Requirements: Q41.1250, Q41.1253, Q41.1260, Q41.1262, Q41.1266, Q41.1271, Q41.1281, Q41.1282. Print them in full: `node
  autobuild/steps/tadm-checks.mjs req Q41.1250 Q41.1253 Q41.1260 Q41.1262 Q41.1266 Q41.1271 Q41.1281 Q41.1282`.

## Outcome

Someone who did not see the work has tried the staff procedures without the right, made a customer leave at the worst moment, and
tested whether the proofs would notice a real mistake.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.15
  6.23 6.24 6.25 6.26 6.30
  6.36 6.37 8`
- with `req`: Q41.1240 to Q41.1273, Q41.1281, Q41.1282
- every change to `packages/server/src/advertising/managed/deposit-*.ts`, `packages/server/src/advertising/managed/held.ts` and
  `packages/server/src/advertising/limits/guard-input.ts` since review 3: `git log -p --grep '^TADMS22r' -1 --format=%H` and `git
  diff <that commit> HEAD -- <these files>`
- `packages/server/src/advertising/managed/{leave,idle,force,daily-check,watch,sweep,invoice-rules,spending-gate,tasks}.ts`,
  `packages/server/src/advertising/transport/{own,index,managed}.ts`;
  `packages/server-admin/src/procedures/advertising/{managed,deposits}.ts`, `packages/server-admin/src/advertising/invoices.ts`,
  `packages/server-admin/src/procedures/tenants.ts`, `packages/server-admin/src/lifecycle/delete.ts`
- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-*.ts`

## Owns

- `packages/server/test/advertising/managed/review-4.test.ts`, `packages/server-admin/test/advertising/review-4.test.ts`
- `packages/server/test/advertising/managed/attacks/` (added cases)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **You report; you change no product code.** Own cases first; those that hold go into the two files `review-4.test.ts`, one that
  does not becomes an attack case with `step` `TADMS31r` and a finding (MUST or SHOULD).
- **Plant a fault of your own**, one the runner does not know, in the working tree, see whether KAD17 or KAD22 finds it within 200
  runs, take it out again and prove with `git status` that it is gone. One that is not found is a finding on the proof.
- **Can a closed tenant's account spend unseen?** (contract section 6, points 23 to 26) Every platform, every way to `closed`,
  billing's among them: a campaign made at the platform a week later, a reading that fails each day, a list that lies, the last
  tenant of a platform gone, the seal on. Say plainly for Google and Microsoft what is left between new spending and staff hearing
  of it, in hours.
- The three closing rules: `tenants.close`, `deleteTenant`, `force`, each at a moment of your choice; money and accounts afterwards
  against the simulator's truth.
- **An invoice that is wrong**, on the stand-in ledger (TADMS25a, 25b): make a difference of 2 % of a month pass unseen: behind a
  country fee, behind tax, in the ledger, over two accounts, in a line put twice. Then look for a way in which fee or tax reaches
  the customer's money.
- **The gate** (contract section 6, point 37): spend managed money without a comparison: the first deposit, a later one, the first
  launch, a raise, a campaign switched on, by staff, job, policy or undo; two copies of the module; a worker that starts before
  the registration. Then take the two lines that ask it out, one at a time: which test turns red? None is a finding of severity
  MUST.

## Done when

- the two files hold at least twelve cases of your own and pass
- the report has `Findings:`, `Looked at:`, `Planted:` (the fault, the command, what happened)
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed
  packages/server-admin/test/advertising`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS31`
  exit 0; the report has the lines `Findings:`, `Looked at:`, `Planted:`. **You do not run `save`**: the orchestrator runs the full
  `pnpm verify` after you have ended (contract section 1)

## Out of scope

- Mending (TADMS31r).

## Review

None of its own: this step is the review. The orchestrator starts it on Fable at high effort (contract section 1), by an agent that
did not see the work. What it finds is mended and reviewed in the next step.
