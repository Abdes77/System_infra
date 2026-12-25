# Independent reading of the merge 54c47459f (main c235e15c7, Airtable, Jobber)

25 December 2026, on Opus, by an agent that did not see the work; read only, nothing run. **Safe once M1 is repaired.**

- MUST M1: `intake / ai.sends` had no words in the assistant's card (`assistant.card.settingModules`, `settingTexts`), so the card for sending whole rows to the AI provider showed raw keys. Two cases of `setting-card.test.ts` were red for it. **Repaired**: the words of its screen, in both catalogs.
- SHOULD S1: `targetsFor` offered the fields and the tax rows that the system alone writes in main's invoice tables, which the CSV import refuses. **Repaired** (`packages/server/src/intake/targets.ts`), with a case in `packages/server/test/intake/plan.test.ts`.
- NOTE N1: the reason of two rows of `assistant/rules/intake.ts` was loose; reworded.
- NOTE N2: no run can reach Airtable or Jobber yet: only `files` has a collector, any other source ends `source_not_available`, as intended.
- The four lines of 98a974319c (`fleet/alert-rules.test.ts`) match the registry of our branch, in its order.

In order: the files both sides changed, `isQuiet` beside main's record reactions, the table counts, the 15 rows and that the assistant has no other way to staged data, the order of the restore hooks (`ai.sends` is never widened), migrations, export columns, the jobs' `account`.

Not read: the insides of the two sources, `intake-propose.ts`, most of `intake-sweep.ts` and `stage.ts`, the SQL of the migrations, main's deletion code. The repairs of M1 and S1 were made after the reading.

Found by the local tests of the join, not by the reading: `packages/server/test/assistant/parity.test.ts` knew no form for the id kind `intakeObjectKey` (the key of a staged table), so the whole file could not start. The form is added; nothing it compares is changed.

Found by GitHub on 113479728 (`tests (4)`): `recordTables()` gave the typed tables in the order of `TENANT_TABLES`, where main's invoice tables stand after `rt_sample`; the test compares by name. The code sorts them now; the test is unchanged. The tables were the right ones before, too.

Main 978601735 brought a third list of sign-in connectors (`oauth_vendor_away`) to `fleet/alert-rules.test.ts`; it names `airtable_signin` and `jobber` now, in the registry's order, as the two before it.

## The repairs after this reading

Read by chain F's chain session, which did not write them (its message of 25 December 2026, 21:44 UTC): 18b24318b, c46b73fd0 and 84363a697 are right; they only make the import stricter, and add the card's words and the test lists. Not in that list: the order of `recordTables()` (`packages/records/src/store/written.ts`, a sort of the same names, inside the merge 320d9d51a) and 46e14e5de (the hosting walk in slices of 32, one number in one test).
