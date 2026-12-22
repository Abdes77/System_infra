# TADMS31 · Fable review 4: permissions, leaving, the proof

- Mark: after TADS, TADH, TADT, TADY. All of them must be in `origin/main`, and `main` merged into this branch, before this step
  starts. Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1250, Q41.1253, Q41.1260, Q41.1262, Q41.1266, Q41.1271, Q41.1281, Q41.1282. Print them in full: `node
  autobuild/steps/tadm-checks.mjs req Q41.1250 Q41.1253 Q41.1260 Q41.1262 Q41.1266 Q41.1271 Q41.1281 Q41.1282`.
- Beside: nothing; it is built alone.

## Outcome

Someone who did not see the work has tried the staff procedures without the right, made a customer leave at the worst moment, and
tested whether the proofs would notice a real mistake.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1240 to Q41.1273, Q41.1281, Q41.1282
- every change to `packages/server/src/advertising/managed/deposit-*.ts`, `packages/server/src/advertising/managed/held.ts` and
  `packages/server/src/advertising/limits/guard-input.ts` since review 3: `git log -p --grep '^TADMS22r' -1 --format=%H` and `git
  diff <that commit> HEAD -- <these files>`
- `packages/server/src/advertising/managed/{leave,idle,force,daily-check,sweep,invoices,tasks}.ts`;
  `packages/server-admin/src/procedures/advertising/{managed,deposits,invoices}.ts`,
  `packages/server-admin/src/procedures/{tenants,delete}.ts`
- `tools/kpi/ads-managed*.{mjs,ts}`; the rows of TADMS09b in `packages/server/src/advertising/transport/accounts.ts`, if review 3
  did not read them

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
- The three closing rules: `tenants.close`, `deleteTenant`, `force`, each at a moment of your choice; money and accounts afterwards
  against the simulator's truth.

## Done when

- the two files hold at least twelve cases of your own and pass
- the report has `Findings:`, `Looked at:`, `Planted:` (the fault, the command, what happened)
- `proof KAD17` and `proof KAD22` pass on the code as you leave it
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh tadt tady`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed
  packages/server-admin/test/advertising`, `pnpm kpi:k2 --gate`, `node autobuild/steps/tadm-checks.mjs proof KAD17`, `node
  autobuild/steps/tadm-checks.mjs proof KAD22`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS31`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS31` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Findings:`, `Looked at:`, `Planted:`

## Out of scope

- Mending (TADMS31r).

## Review

None of its own: this step is the review, by an agent on Fable that did not see the work. What it finds is mended and reviewed in
the next step.
