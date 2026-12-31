# TINB4S02: review

Verify: exit 0 in 1479 s

One problem found and fixed. The full `pnpm verify` ran to its end after the last change to code,
tests and documents: 57703 tests passed, 48 skipped (as before the review), typecheck, lint and
check ok. The two test files of the step: 19 of 19 and 48 of 48, 0.8 s together.

## Found and fixed

1. **Medium, correctness: a numbered text field could be bound** (`packages/server/src/inbox/leads/binding.ts`,
   `leadTypeOf`). `name`, `address` and `service` accept any `text` field, also one with `autoNumber`.
   The record store drops a value sent for such a field (`dropNumbered`,
   `packages/records/src/store/numbering.ts`), so the assessment would be lost without an error, and
   by the rule of TINB4S07a the number would then look like a member's own value. Computed fields were
   already refused for this reason; numbered ones now are too: `inbox_leads_field_missing` when
   binding, stale when a bound field becomes numbered later.
   Tests in `binding.test.ts`: a numbered field is refused; a stored binding is stale when a field
   became computed or numbered (the computed case had no stale test either). One line in
   `docs/DECISIONS.md`.

## Checked, no change needed

- Binding: only the inbox's bound lead type of the same tenant is looked at, also when another type
  has the key `lead`; `mergedInto` must target it; a stale inbox binding refuses. A refusal writes
  nothing; one `commitChange`; audit and event hold ids only. The column name put into SQL is a
  constant of the code and checked by a pattern.
- `by-keys.ts`: the inbox and the schedule behave as before (their tests pass unchanged).
- Settings against the source's `qualification.ts`, `scoring.ts`, `criteria.ts` and `service-area.ts`:
  defaults, bounds and choices agree, apart from the differences the brief asks for or
  `docs/DECISIONS.md` names. Every string and list is bounded.
- Duplicates: the zod parts, `issuesOf`, `jsonbTextBytes` and the US states are imported.
  `parseLeadSettings` and `readLeadSettings` repeat the short parse and read frame of
  `inbox/ai/settings.ts`; the brief asks to follow that pattern and allows only `export` words
  there, so it was not made one helper.
- The fifth `export` (`issuesOf`) and the two extra lists (`excludedPostalCodes`, `notOffered`) are
  justified: the first avoids a copy, the source's rules read the other two.
- `inbox.ai.leads` starts off and stands in the asked place. `THIRD_PARTY.md` has the row.
- No frozen contract file changed.

## For later steps

- TINB4S07a: the binding checks that `urgency` is a choice field, not that it has the options `low`,
  `normal`, `high` and `emergency` (the brief has no code for it). The CRM template has all four; on a
  tenant's own field without one of them the store would refuse the write, so the write must leave out
  an urgency that is no option of the field.
- TINB4S05: whether each setting is really read can only be proven there; `serviceArea.radius` leads to
  `unverified` and is otherwise only named in the reason, as in the source.
