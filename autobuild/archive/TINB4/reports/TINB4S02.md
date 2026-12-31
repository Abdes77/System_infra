STATUS: DONE

# TINB4S02: the lead binding (`bindLeads`) and the qualification settings schema

Verify: exit 0 in 1654 s

## Done when

- Full `pnpm verify`, one run to its end: 1502 test files and 57702 tests passed, 26 files and 48
  tests skipped (as many skips as the baseline of TINB4S01); typecheck, lint and check ok. In it:
  - `packages/server/test/inbox/leads/binding.test.ts`: 18 of 18 passed, 0.8 s. The CRM template's
    `lead-map.json`, read as a file, binds on the published CRM schema; refused at its key: a missing
    field, a field of another type, a reference to another type, a status value that is no option, an
    invalid map, an unbound inbox; nothing written on a refusal (row, audit and outbox compared); the
    version goes from 1 to 2 in one bind; the audit row and the event hold ids only; a field removed
    from the published configuration makes `readLeadBinding` stale at that key.
  - `packages/server/test/inbox/leads/settings.test.ts`: 48 of 48 passed, 0.1 s. The defaults of `{}`;
    each section's bounds; a bad currency and an unknown state refused; 16,384 bytes accepted and
    16,385 refused, counted against PostgreSQL's own `octet_length`; a bad stored value reads as the
    defaults with issues.
  - Still passing: `packages/server/test/inbox/binding.test.ts` 20 of 20,
    `packages/server/test/inbox/ai/settings.test.ts` 90 of 90,
    `packages/api-contract/test/contract.test.ts` 18 of 18, and, because it shares `by-keys.ts`,
    `packages/server/test/schedule/binding.test.ts` 13 of 13.
- The two new test files take 0.9 s together in that run (limit 20 s).
- `pnpm check:no-crm-code`: "no-crm-code ok: 1424 files".

## Reuse

- `by-keys.ts` stays the only resolver. It gained the settings column (`BindingSettings.column`), and
  its read and write of that column became `readStored` and `storeBinding`, used by the inbox, the
  schedule and the lead map. `leads/binding.ts` gives it the bound lead type with the assessment keys as
  field keys, so type, reference and stale checks are the shared ones.
- No package search: rule 14 does not apply (platform code).

## Choices a later step should know

- Issue keys are the assessment key (`score`), a key of the map (`statusField`, `closedValues.1`),
  `lead` (the type, or the inbox not bound) or `map`.
- Lead binding reads as stale at `lead` also while the inbox's own binding is stale.
- The map refuses one field or one status option named twice; a computed field counts as missing.
- `issuesOf`, `US_STATES` and the lists (`QUALIFICATION_FACTS`, `LEAD_REQUIREMENTS`, `FIT_ACTIONS`,
  `URGENCY_LEVELS`) are exported. `US_STATES` is built when the module loads: the pack registry takes
  about 35 ms once per process (measured with plain node).
- For TINB4S05: the source's timelines beyond one month all map to `low` (as TINB4S06 maps them), and
  `urgency.acceptable` starts as `['low']`. A ported case with the timeline `later` (earned 0 in the
  source) needs `acceptable: []` to keep its number; a case with `one_to_three_months` keeps it as is.
  Unknown-answer credit (50 %), minimum confidence (0.5), adjustments and automatic disqualifying are
  not settings here.

## Deviations:

- `inbox/ai/settings.ts`: five `export` words, not four. The fifth is `issuesOf` (zod issues to
  `ValidationIssue`); without it `leads/settings.ts` would hold a second copy.
- The schema has two lists the brief does not name: `serviceArea.excludedPostalCodes` and
  `services.notOffered`. The source's rules read both for facts that are kept, and its test cases use them.
- The brief describes "phone or email" as the source's contact criterion. The source has no such
  criterion and never holds a lead back for contact details, so `phone_or_email` can be chosen but is
  not in the defaults, which are the source's required criteria: `address`, `service`, `urgency`.
- 2,000 postal codes do not fit in 16,384 bytes (about 1,700 do). Both limits are kept as the brief
  states them; the size limit answers first.
- `radius.km` goes to 805 (the source's 500 miles); `radius.center` is a five-digit postal code.

## Skipped:

None.

## UI_DEFERRED

None: this step has no screen in its brief; the procedures are TINB4S08's.
