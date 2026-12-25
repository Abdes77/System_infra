# TADPS10a · [after TADS] Storing a decision once and handing it over
Mark: after TADS. It needs of TADS `proposeChanges`, the journal's keys and `adsAlarm`, and `changeKey` and the type `Change` of
`@erp/ads`.

Requirements: Q41.1319, Q41.1323, Q41.1324, Q41.1325. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1319 Q41.1323
Q41.1324 Q41.1325`

## Outcome

An account day is decided once and stored before anything is handed over; whatever dies in between, the next run hands over the
same changes and no others.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1319, Q41.1321, Q41.1323 to Q41.1326
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/{read,decide}.ts, packages/server/src/advertising/refresh-port.ts,
  packages/server/src/advertising/changes/journal.ts and `proposeChanges`
- packages/ads/src/change.ts; packages/server/src/schedule/binding.ts (a small use of `commitChange`)

## Owns

- packages/server/src/advertising/policies/to-change.ts, packages/server/src/advertising/policies/store.ts,
  packages/server/src/advertising/policies/parts.ts (one member)
- packages/server/test/advertising/policies/to-change.test.ts, packages/server/test/advertising/policies/store.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/decide.ts and what it calls
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Missing figures give one row `_day` with outcome `figures_missing`: store nothing then. `bad_input` rows have no log line; the job
  writes it (TADPS13a.md, "Plan changes needed").
- `toChange(input, decision): Change`: `pause` is `set_status paused`, `start` is `set_status active`, `set_budget`, `block_term`
  is `add_negative_keywords` with one text; basis `{ kind: 'policy', policyKey, policyVersion, day }`, `policyVersion` the number
  of the rule set; key by `changeKey`; `reason.code` the rule's key; `reason.figures` the decision's figures with `ruleSet` and,
  when the tenant has its own rule, `tenantRule`.
- `decideAccountDay(db, actor, { accountId, now })` is steps 1 to 4 of Q41.1324, in that order. Step 3 is one `commitChange`: the
  `_day` row first; it exists already: nothing of this run is stored and the stored rows are used.
- Step 4: the rows of the day with outcome `change` whose `change_key` is not in the journal, oldest first, to `proposeChanges`,
  at most 20. A key it refuses as already known is no error.
- Then the refresher: `adRefresher()` null leaves `no_writer`; else it is called for the stored row. Rows are never updated, so
  the row is written as `asked` when a refresher is registered at the time of deciding. A repeat after a kill calls it again: the
  receiver knows the pair of ad and day.
- Alarms after the commit, only by the run that wrote `_day`, at most one: `rule_last_ad` before `rule_note`.
- Seams for the kill points as TADS's tests have them (a stop that throws), none that a setting could reach. `decideDay` is called
  through `policyParts()` (added to `parts.ts`).

## Done when

- a stop before step 2, inside step 3, between 3 and 4 and in the middle of 4, then again: one `_day` row, each change in the
  journal once, equal to the run without a stop
- two workers on one account day on real connections: one set of rows, one set of changes
- figures corrected between the stop and the repeat change nothing that was stored
- the mode `suggest` and `approve`: the journal holds proposals; this track reads no mode
- `toChange` of every proposal passes the check of keys in `proposeChanges`
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/to-change.test.ts
  packages/server/test/advertising/policies/store.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS10a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS10a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The job, its schedule, the real `SIGKILL` (TADPS10b).

## Review

By an agent that did not see the work, on Opus at high effort. Find an instant to stop it that no test names. A reviewer does not
run the full `pnpm verify` (contract section 1).
