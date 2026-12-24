STATUS: DONE

`templates/crm/intake/concepts.json` binds the seven types that take imports to the concepts of the dictionary. `tools/seed/template-intake.ts` has `readIntake(folder)` and `targetsOf(folder)`, on `readTemplate`. Four lines in `docs/DECISIONS.md`.

## Done when

**`pnpm verify` exits 0**: run in the background to its end with this step's code in the tree; only this report was written after it. Last lines: `Test Files  1490 passed | 26 skipped (1516)`, `Tests  56979 passed | 48 skipped (57027)`, `verify: ok in 1455.0 s`, `exit 0`. No skipped test is in this step's files.

Verify: exit 0
Verify time: 1455 s

**`template-intake.test.ts` passes**: the step's own check (`pnpm exec vitest run tools/seed/template-intake.test.ts tools/seed/crm-seed.test.ts` with the title counter, `'concepts:#4' 'loader:#4' 'headers:#2'`) gave `20 tests, every label counted`, exit 0. The file has 14 tests: 4 `concepts:`, 8 `loader:`, 2 `headers:`. After the restart vitest also printed `close timed out after 10000ms` in that run (its servers were slow to stop); the exit code was 0, and the full verify had no such line.

**`matchHeaders` gives the fields a person would choose**: the 2 `headers:` tests, each with the seven types, English and Swedish headers, compared column by column. They include columns that must stay without a field (a mobile number, a status beside a stage, a city). The tables were made up by the builder of the bindings, so they show that the rules work as meant, not how well a real unknown file is mapped.

**`tools/` and `templates/` typecheck**: `tsc -p .tmp/timpp-tsconfig.json` as in the plan's check, exit 0.

## Notes

- `zod` does not resolve from `tools/`, so the shape of `concepts.json` is checked by hand. The loader checks only the shape; that every concept, type and field exists is held by the test.
- No field type is left out today: `TargetField` knows every field type of the record store. The filter is there, and a test names each field that would be left out; the leaving out itself cannot be exercised with a valid template.
- `readIntake` also refuses a profile whose id is not its file name. A missing `concepts.json` is an error; other files of `intake/` (`setup.json`, a README) are not looked at.
- The template has English labels only, so Swedish headers match through the concepts alone.

## For the chain session:

- `packages/server` reads nothing from `templates/` today. How it gets the bindings and profiles at run time (TIMPS1, TIMPVW) is not settled here.
- A file of persons with only a full name (`Full name`, `Namn`): a contact's required `last_name` gets nothing, because a binding cannot say "the last part of". The plan has `name_part`; `proposePlan` could split a column of `person.full_name` between the fields of `person.first_name` and `person.last_name`.
- `record.name` holds both `Name` and `Deal name`/`Affär`. As a link to a deal it is bound in an interaction and a note, not in a task, where `Namn` may be the task's title. So a Swedish task file's `Affär` stays open, and a column `Name` in an interaction or a note is proposed as the deal. A concept of its own for the name of a sale would settle both.
- Concepts missed: when an activity took place (`Date`, `Activity date`), done/completed, direction, channel, last message, the author of a note (`Created by`).

## Rule 14

Nothing was searched or copied: the bindings are data about our own template and the loader is small glue over existing functions. No new dependency.

Deviations: none.

Skipped: none.
