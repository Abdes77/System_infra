STATUS: DONE

# TUP5S05 · The answer: the member personal of config.resolved, the parts and what is the user's own

Built: `personalSchema` (`packages/api-contract/src/schemas/personal.ts`) and the optional member `personal` in the output of `config.resolved`; `PersonalOwn` (`packages/config/src/personal/own.ts`) and `appIds` (`packages/config/src/personal/ids.ts`); `PERSONAL_PARTS` (`packages/server/src/personal/parts.ts`) with four empty parts in `packages/server/src/personal/parts/`; `loadPersonal` and `loadOwn` (`packages/server/src/personal/load.ts`); the handler in `packages/server/src/procedures/config.ts`; the clauses configuration.md 5.14 and permissions.md 5.8 with their record lines.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/load.test.ts 'load=12'`
   -> `tup5 cases: 18 cases of packages/server/test/personal/load.test.ts passed; load=12`. Also once with `--sequence.shuffle.tests`: 18 passed.
2. `... cases packages/config/test/personal-ids.test.ts 'app ids=4'` -> `4 cases ... passed; app ids=4`
   `... cases packages/api-contract/test/personal-schema.test.ts 'personal schema=3'` -> `3 cases ... passed; personal schema=3`
3. `pnpm test packages/api-contract packages/server/test/billing-stage packages/runtime/test apps/client/test`
   -> `Test Files 121 passed (121)`, `Tests 2041 passed (2041)`
4. `... record docs/contracts/configuration.md TUP5S05` -> `tup5 record: record line of docs/contracts/configuration.md`
   `... record docs/contracts/permissions.md TUP5S05` -> `tup5 record: record line of docs/contracts/permissions.md`
5. `... surface` -> `tup5 surface: 108 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`), and `node tools/checks/contract.mjs` (`contract ok: 14 exports in range ..., 1010 procedures compared`).

Statements: one warm `config.resolved` over HTTP, counted at the sockets with `countStatements` (begin, settings and commit of each transaction count too), the second to sixth call of each: (a) on the code of aaffa6cca, before config.ts was edited, features off: 20; (b) after, features off: 20; (c) after, features on, no row: 32; (d) after, features on, one row with one mark: 32 (the parts are empty, so a mark adds none). Before counting (a), `git diff --stat aaffa6cca -- packages/server/src/procedures/config.ts packages/server/src/context.ts packages/server/src/middleware packages/config/src/server` printed nothing. The counting test was temporary and is not in the tree.

Faults planted in the code, one at a time, and restored (hash of the source files equal before and after); each went red, the number is the red cases of load.test.ts and personal-ids.test.ts:
- `keep` answers the whole list: 1; ids compared with regard to case: 1; `appIds` without slots and deeper blocks: 2.
- `personal` put into `config`: 7; the handler answers a copy of `config`: 2.
- The error let through: 3; the original error given to the reporter: 2; no throttle: 1; the message in the log: 1; a part's malformed answer not judged: 1.
- A part loaded without its mark: 1 (fields), 1 (layout); without its `can`: 1; without a row: 2; the layout given an empty `own`: 2.
- The preview not refused: 1. A row with `gone_since` passed over: 1.

Not planted: `personal` in the kept answer of the loader (the loader is not touched). The case `load: two of one role ...` holds that both users get the one kept object and that it has no `personal`.

Rule 14: nothing here is generic enough to search a package for. Reused: `nodesOf` of `@erp/config` for the walk over blocks, `fieldOptionSchema` and `fieldTypeKeySchema` for own fields, `personalReader` and `allowedParts`, `moduleSettingsFor` (its rows are in memory after `can`, so `keep` sends no statement), `reportableError` and `throttledReport` of `@erp/jobs`, `ownRows`.

Deviations:
- `loadPersonal(ctx, config, { parts, report })`: the two injected things are one options argument.
- `personal_users` is read after the settings, not beside them: only `personalReader` makes the user, and it does so once it knows that something is on. I read "both side by side" as the settings and the preset, which the settings reader does already. If TUP5S08a misses the 3 ms of KUP4, this is one more place to look.
- `loadPersonal` judges its answer with `personalSchema` before it leaves. Without that a part's malformed answer would fail the output check of the contract, and the app would not open.
- The settings that cannot be read are logged by `personalReader` as `personal.reader_failed` and not reported, as TUP5S04 built it; clause 5.14 therefore says "logged".
- `packages/server/test/personal/support.ts` is changed though not under "Owns": its helper `mark` also takes the mark `fields`.
- In the stage `restricted` the configuration is a new object for each answer, as before the step (`readOnlyView`). The test holds there that its pages and navigation are the very ones of before and that the whole equals `readOnlyView(config)`; `toBe` on the whole holds in the other stages.
- The baseline is counted on aaffa6cca, as the brief's last section says; 5.7 of permissions.md is left free for TAS8.

Skipped: none.

Verify: exit 0 in 2524 s
