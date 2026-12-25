# TAS10S02a · The test world, the fixtures, and the proof that server and blocks agree

## Outcome

Everything TAS10S02b, S03, S04 and S06 prove themselves with, and no product code: a small invented workspace with six roles
and a hand-written list of what each may see, two files of example blocks, and a test that keeps the server's knowledge of
the blocks (the generated catalogue) and the blocks' own schemas from drifting apart. The lists are written by hand on
purpose: a later test that asked the code what a role may see would agree with every mistake of that code.

## Read

- `packages/server/src/assistant/screen-refs.ts`, `packages/api-contract/src/schemas/screen.ts`, `packages/server/test/assistant/screens.test.ts` (TAS10S01)
- `packages/config/test/views-resolve.test.ts` lines 1 to 130 (how roles and a resolved configuration are made in a test)
- `packages/server/src/context.ts` lines 245 to 330 (`accessFor`: the policy is `effectivePolicy(...)` of the built one; do the same), `packages/server/src/middleware/context.ts` lines 122 to 135 (`TenantContext`)
- `packages/records/src/contract.ts` lines 8 to 118 (field types, `SYSTEM_FIELDS`), 223 to 263 (`SchemaView`, `TypePolicy`); `packages/records/src/store/get.ts` lines 304 to 320 (`getMany`)
- `packages/blocks/src/blocks/{figure,chart,list,board,calendar,detail,text,tabs}/settings.ts`, and `form/settings.ts` lines 14 to 60 (`sectionsSchema`): the blocks' own schemas with their cross-checks
- `packages/blocks/test/layout/layout.test.tsx` lines 1 to 60 (`createRegistry`, `registerStandardBlocks`)

## Owns

- `packages/server/test/assistant/screens-support.ts` (new: the world), `packages/server/test/assistant/screens.test.ts`: `describe('screen world')`
- `packages/server/test/assistant/fixtures/screens/every-block.json` and `settings-rules.json` (new)
- `packages/blocks/test/screen-settings.test.ts` (new)

## Do not change

- Any product code (`packages/*/src`) but `screen-refs.ts`: a disagreement you find between the table of TAS10S01 and the blocks goes into the report with the correction for TAS10S02b, or, when a fixture shows it, is repaired in `screen-refs.ts` alone and named in the report. No existing test.

## Interfaces

**The test world** (`screens-support.ts`; no database): a stack resolved with `effectiveConfig`, `resolveConfig`, `toSchemaView`, `buildAccessPolicy` and `effectivePolicy`, at least 4 record types covering every value of `FIELD_TYPE_KEYS`, a computed field that reads a field hidden from one role, a reference from one type to another, two views, and **6 roles**: sees everything; one with hidden fields (money, choice, date, the input of the computed field); one without one type; one that may create but not read a type; one that reads a type only under a condition; one that reads nothing. What each role sees is a table **written by hand** in this file (`SEEN: role -> type -> field ids`), and tests compare it with the resolved configuration and the policy. A second hand-written table `READABLE: role -> type -> record ids` feeds a stand-in `store` whose `getMany(typeId, ids)` answers like the real one (only readable ids, `[]` for a type the role may not read, it counts its calls); its other functions throw. The file exports for each role a `ctx` of the shape `Pick<TenantContext, 'config' | 'policy' | 'schema' | 'features' | 'store'>`, and the two tables.

**The fixtures** are read as files by the server tests, by the test below and by TAS10S06.

- `every-block.json`: `{ recordTypes, screens }`: a small list of record types (the shape of `ResolvedRecordType`), and for each of the eight types one screen whose block sets **every** path the table allows, on ids of that list.
- `settings-rules.json`: at least 14 cases `{ type, settings, ok, why }`: a good and a bad one for each of the five cross-checks the catalogue's JSON Schema does not hold (`sum` or `avg` without a `field` in figure and chart; a field in two columns of a list; a field twice in `cardFieldIds`; a field in two places of a detail's sections; a tab id used twice) and for number and length limits. **It holds only cases in which server and block must agree.** A screen is stricter than the blocks on purpose (unknown members, language keys, `recordId.var`): those refusals belong into the server's own tests (TAS10S02b), never into this file.

`packages/blocks/test/screen-settings.test.ts` compares, for every case of both files, the block's own schema (`registry.get(type).settings.safeParse`) with the file's `ok`. It stands here, before `checkScreen` is written, so that a wrong fixture is found by the step that can correct it.

## Done when

- `pnpm test packages/server/test/assistant/screens.test.ts` passes with `describe('screen world')`, at least 5 tests: `SEEN` against `config` and `policy` for the six roles; the create-only type is in the configuration and not in `SEEN`; the computed field over a hidden one is hidden; every value of `FIELD_TYPE_KEYS` occurs; the stand-in `getMany` for a readable, an unreadable and an unknown id; `every-block.json` passes `screenSchema` and its settings use each path of `SCREEN_REFS` but the refused one.
- `pnpm test packages/blocks/test/screen-settings.test.ts` passes: `describe('screen settings')`, at least 16 tests (one a case).
- `pnpm verify` exits 0 (last section).

## Out of scope

- `checkScreen` (TAS10S02b), generated screens (S03).

## Rules for this step

- **Existing code first** (rules 14 and 15 of `autobuild/RULES.md`). The check of a block's settings, the filter check and the policy code exist and are named above. Copy nothing from n8n or from the projects `docs/SPEC.md` section 4 names; allowed licences: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. Your report has a line `Rule 14:` (what was looked for and used, or why nothing had to be) and a line `Reuse:` (the existing functions you used).
- **No change of a frozen file** (`packages/*/test/contract/**`, `docs/contracts/**`), no migration, no table, no new dependency. No code may read an environment variable at start-up: nothing here may stop a hosted app from starting.
- **Other tracks run at the same time.** TAS8 owns `packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `packages/server/src/middleware/gate.ts` and `tools/checks/assistant-actions.mjs`; TAS9 owns everything named `assistant-files` or `assistantFiles`, `packages/runtime/src/assistant/files.ts` and the word `export` before `neutral` in `packages/server/src/knowledge/model.ts`. Touch none of them. New files, keys and test names of this track carry the word `screen`.
- Never weaken, skip or loosen a test, a check or a limit. Ids come from `newId()` of `@erp/db/id`. Never write a value, title, caption or filter of a screen into a log or an error text.
- Each choice this brief leaves to you becomes one line `- TAS10S02a: ...` in `docs/DECISIONS.md`, under the heading `## Final build, track TAS10` (TAS10S01 adds it as the last heading of the file; do not read the rest of that file).
- Start PostgreSQL with `pg_ctlcluster 16 main start` before any test. Last of all run `pnpm verify` once to its end (10 to 27 minutes: in the background, output to a file) and write the line `Verify: exit 0 in <s> s` in your report. When it exits with another code, repair the cause and run it again; the gate refuses a report without that line.
- **For the reviewer of this step:** run the full `pnpm verify`, `pnpm kpi:k1` and `pnpm kpi:k2` only if you changed code; then run `pnpm verify` once and write your own line `Verify: exit 0 in <s> s`. If you changed nothing, say so and name the builder's run: the gate runs the step's checks after you.
