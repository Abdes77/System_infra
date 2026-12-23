# TAS8S07ar · Grounds proven on data

## Outcome

An answer of the assistant is later shown again only while the user may still read every record it drew on, so each `read` row must name the records its output holds. A test runs **every** `read` row on seeded data and fails when an id of a record stands in the output and the row did not name it.
Rows that are wrong are repaired here.

`packages/server/test/assistant/grounds.test.ts` uses the isolation world (`createWorld`, `refresh` of `packages/server/test/isolation/world.ts`) and its inputs (`entryOf(path)` of `test/isolation/registry.ts`, with `prepare`), as the owner of tenant A, through `runAction(…, 'none')`:

1. Every `read` row must answer `ok: true` with an output that is not empty (no empty list, no `null`): an empty answer proves nothing. Exceptions stand in **one list in the test**, by path, each with its reason; the test fails for an exception that no longer applies. Where a small seed of the test's own
   (a comment, a run, an approval) fills an output, seed it instead of listing it.
2. Collect every UUID in the output (keys too), keep those that are ids of records of A (read as the test's superuser from the record tables), and compare with `result.grounds`: each must be named under its own type, and every named id must be a record. `'none'` allows no record id. `'overflow'` allows any.
   One known case (docs/DECISIONS.md, TAS8S03): the value of a **link field** of a record is the id of another record whose type the output does not say. The test may leave such an id unnamed only where it finds it as the value of a field that the type's schema calls a link field, in a record that is itself named; the same id anywhere else must be named. Count these ids and print the number. If a row's handler can name the type cheaply from the schema (a link field knows its target type), name it instead and drop the case for that row.
3. A row that holds a record's **values** without naming every record is `overflow` (totals, rendered pages, a title made of a record's name). Check this by hand for every `none` row and write the list into the report.
4. The test asserts the number of rows it ran against the registry, never a number written by hand.

## Read

- `packages/server/src/assistant/rules/{types,registry,grounds}.ts`, `assistant/run.ts`; `packages/server/test/assistant/support.ts`
- `packages/server/test/isolation/world.ts` (heads of `createWorld`, `refresh`), `test/isolation/registry.ts`, `test/isolation-inputs/types.ts`; an output schema or handler only for a row that fails

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/test/assistant/grounds.test.ts`; `grounds` in `packages/server/src/assistant/rules/*.ts` and `rules/grounds.ts`

## Do not change

- The class, `about` or `repeat` of a row (a wrong class goes into the report); `test/isolation/**`, `test/isolation-inputs/**`; frozen files.

## Done when

- `pnpm test packages/server/test/assistant` passes; `grounds.test.ts` takes 20 to 30 s at most (one world, calls in groups of 8; the seconds stand in the report)
- taking one id out of the grounds of `records.list`, and turning `records.totals` into `none`, each makes the test fail (tried by hand, put back, said in the report)
- the report lists the rows whose `grounds` changed, the exceptions with reasons, and the `none` list
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S07ar.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S07ar.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Look for an output that leaks a record without grounds: values, names in a title, ids inside a composite string, an id of another type; and for an exception whose reason is only convenience.

## Out of scope

- Cards (TAS8S07br); writes (their grounds are always `overflow`, TAS8S06r).
