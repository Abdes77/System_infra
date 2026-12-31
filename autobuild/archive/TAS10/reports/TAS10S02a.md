STATUS: DONE

# TAS10S02a · The test world, the fixtures, and the proof that server and blocks agree

## Done when

1. `pnpm test packages/server/test/assistant/screens.test.ts`: 1 file, 52 tests passed, 21 of them in
   `describe('screen world')`:
   - `SEEN` against `config` and `policy`, one test for each of the six roles (the views against `SEEN_VIEWS` too);
   - the create-only type is in the configuration and not in `SEEN` or `READABLE`;
   - the computed field over a hidden one is hidden, and its id is nowhere in that role's configuration;
   - every value of `FIELD_TYPE_KEYS` occurs, there are 4 record types, and `stackIssues` finds nothing;
   - the condition of the role `conditional`, and that it reads only some jobs;
   - `getMany` for readable, unreadable, unknown, foreign-type and malformed ids, 201 ids, and an unknown type;
   - `every-block.json`: its types are the world's; each of the eight screens passes `screenSchema`, sets each path of
     `SCREEN_REFS` but the refused one, and names only types, fields and records that exist, of the field types the table asks;
   - `settings-rules.json` against the generated catalogue (see below).
2. `pnpm test packages/blocks/test/screen-settings.test.ts`: 1 file, 51 tests passed in `describe('screen settings')`:
   8 screens, 42 cases (17 good, 25 bad) and one count. Each bad case gives exactly one issue in the block's own schema, so
   none is bad for another reason than the one it names.
3. `pnpm verify`: 1578 test files passed and 26 skipped, 62370 tests passed and 48 skipped; typecheck, lint and check ok.
   None of the skipped are of this step. No code changed after this run.

Verify: exit 0 in 1836 s

## Findings

- **The table of TAS10S01 and the blocks agree**; `screen-refs.ts` was not changed.
- The catalogue lets through nine bad cases, all of them the five cross-checks TAS10S02b has to repeat, and agrees with every
  other case. The server test lists the nine by name.

**For TAS10S02b:**
- `config.views` of a role that may create but not read a type **holds the views over that type** (configuration.md 5.11 keeps
  a view when its type is kept). A *view* reference must therefore pass the check of its unit's type (`read.allow`) first;
  being in `config.views` is not enough. `SEEN_VIEWS` and the role `createOnly` show it.
- The world is used through `contextOf(role)`; each call has a new store whose `calls` holds the arguments of every `getMany`.
  Configuration, schema and policy are frozen: spread them to make a changed one.
- A new case of `settings-rules.json` that only a cross-check refuses must also be added to the list in the server test.

Rule 14: nothing had to be looked for outside; the world and the cases are specific to our configuration format. Nothing was
copied, no dependency added.
Reuse: `effectiveConfig`, `resolveConfig`, `rolesOf`, `toSchemaView`, `stackIssues`, `conditionFields` (`@erp/config`);
`buildAccessPolicy`; `effectivePolicy`; `screenSchema`; `settingsSchema` (`builder-help.ts`); `parseExpr`; `deepFreeze`
(`packages/config/test/gen.ts`); `createRegistry`, `registerStandardBlocks`; `newId` made every fixed id.

Deviations:
- A `ctx` for each role comes from the function `contextOf(role)`, not from six constants, so that call counts are not shared.
- Added beyond the brief: the table `SEEN_VIEWS`, and the comparison of `settings-rules.json` with the catalogue.
- `getMany` of the stand-in throws `NotFoundError` for a type no configuration has, as the real store does.
- A type check of the new test files (the server's `tsconfig` leaves tests out) found no error in them. It named two in older
  code, not touched: `packages/config/test/gen.ts` line 404, and the cast in `settingsOf` of `screens.test.ts` (TAS10S01).
- The choices are five lines in `docs/DECISIONS.md` under `## Final build, track TAS10`.

Skipped: none.

UI deferred: none; this step has no screen or UI part.
