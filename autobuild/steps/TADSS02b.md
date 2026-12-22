# TADSS02b · Expected guard inputs, by hand

- Mark: needs TADK. Exactly: the types `GuardInput`, `GuardAccount`, `GuardItem`, `Change` and the functions `guardChanges`,
  `watchSpend` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the
  merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1135. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1135`

## Outcome

For twelve states of a tenant's advertising, the database rows and the `GuardInput` that must come out of them are written down,
worked out by hand from the rules.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: Q41.1135, Q41.1151, Q41.1153, Q41.1161
- packages/ads/src/guard.ts lines 1 to 140, item.ts, capabilities.ts (settle hours, periods)
- packages/db/migrations/tenant/411*.sql (the columns)
- autobuild/specs/part-41/NOTES.md section 8, "From TADK" and the TADK lines of "From the running tracks"

## Owns

- packages/server/test/advertising/fixtures/guard-input/*.json, fixtures/guard-input.ts (types, reader),
  fixtures/guard-input.test.ts

## Do not change

- Any code that builds the input.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Each file: `{ name, why, now, rows: { settings, accounts, limits, months, objects, budgetDays, figures, changes }, funds, expect:
  GuardInput }`. The arithmetic of `from`, `spentBeforeMinor`, `days`, `since` stands in `why`.
- At least these states: (1) one managed Google account mid-month; (2) the 1st of a month at Meta, `from` in the week before; (3)
  LinkedIn: budget and end day on the ad group, status on the campaign, zone `UTC`, id of the campaign; (4) Microsoft: end day from
  the ad groups, one without; (5) a closed managed account whose spending still counts; (6) a connected Microsoft account with a
  person's campaigns, one shared budget, one without an end day, one budget that cannot be read; (7) TikTok: the account's own
  figure higher than its campaigns: the rest as a figure of the id `account:<our id>`, which is no listed item; (8) a budget edited
  twice today, one still `unknown`; (9) Google after an end day moved: `since` with `endDayMoved: true`; (10) two accounts at
  Pacific/Kiritimati and Pacific/Pago_Pago on the 1st: two months at once; (11) a new plan: creates without ids, ads and keywords
  switched on as costless items; (12) no funds row, no rate, no figures ever.
- `platform` of every account and object comes from the account's row.

## Done when

- `guard-input.test.ts`: every file has its members; `guardChanges` and `watchSpend` accept each `expect` as computable, or, where
  the state is meant to be not computable, say so
- the report has `Worked out:` with one state written out in full, from the rows to each number
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/fixtures/guard-input.test.ts` passes, and so do the
  other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS02b` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`, `Worked out:`

## Out of scope

- The builder of the input (TADSS13).

## Review

By an agent that did not see the work, on Opus at high effort. Work out four of the twelve yourself from the rows before reading
`expect`. A reviewer does not run the full `pnpm verify` (contract section 1).
