STATUS: DONE

# TUP5S04 · The caller: personalCaller, personalReader, and the attack from the next desk

Built: `packages/server/src/personal/caller.ts` (`allowedParts`, the one judgement of what is on; `callingMember` and `readingMember`, the rules behind the two makers; `logReaderFailed`), `personalCaller` and `personalReader` in `packages/server/src/personal/makers.ts`, the matrix (`packages/server/test/personal/matrix.test.ts`, `rows/types.ts`, `rows/load.ts`, `rows/tup5.ts`) and `caller.test.ts`. No procedure calls the two yet: the group `personal` is empty until TUP1 to TUP4, and `personalReader` is TUP5S05's.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/matrix.test.ts 'matrix other tenant:=1' 'matrix colleague:=1' 'matrix support session:=2' 'matrix preview:=2' 'matrix part off:=4' 'matrix offFor:=1' 'matrix stop:=4' 'matrix coverage:=2'`, twice in a row
   -> both times `tup5 cases: 21 cases of packages/server/test/personal/matrix.test.ts passed; ...` with every minimum met
2. `... cases packages/server/test/personal/caller.test.ts 'caller=8' 'reader=5'`, twice in a row
   -> both times `tup5 cases: 18 cases of packages/server/test/personal/caller.test.ts passed; caller=8, reader=5` (11 `caller`, 7 `reader`)
3. `pnpm test packages/server/test/settings-module`
   -> `Test Files 4 passed (4)`, `Tests 30 passed (30)`
4. `node autobuild/steps/tup5-checks.mjs surface`
   -> `tup5 surface: 88 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`), and `... verified TUP5S04` after the full verify, which ran once: 2,249 test files and 90,526 tests passed, none failed.

The point from the report of TUP5S03 (ids in `off_for` stored as sent) is held by `matrix offFor: a member whose id stands there in capitals ...` and `caller: a member in off_for is refused in whatever letters either id is written`.

Faults planted in the code, one at a time, and restored (files compared byte by byte after it); the number is the red cases of the two files:
- `change` let through in a support session: 3. A live preview let through, as `readOnlyPreview` does: 3. The preview header alone taken for a preview: 1.
- `off_for` not asked: 4; compared with regard to case: 3. The switch not asked: 7. The settings' three booleans not asked: 4. The feature keys not asked: 2.
- The staff id returned as the user: 3 in `personalCaller`, 1 in `personalReader`.
- An API key let through: 2. A visitor of the portal who is given a user let through: 2.
- The part judged before the support session: 1. A refusal with a reason: 21. The message of the error in the log: 1.
- A failed read of the settings taken for allowed: 2. The settings read with the features off: 1.
- Spoiled rows (a control that is always true or never, a state that sees nothing, a colleague who is served) stand as a case of their own in `matrix coverage`.

Rule 14: nothing here is generic enough to search a package for. Reused: `previewOptions`, `moduleSettingsFor`, `personalSwitch`, the contract walk of `packages/server/test/isolation/registry.ts` (`tenantProcedures`), `errorResponse` for the expected bodies, `crmWorkspace`, `supportSession`, `overrideFeatures`, `countStatements`, `setTenantValue`. No second reader of any of them.

Deviations:
- `packages/server/test/personal/support.ts` is new and not under "Owns": the world (two members of one role, a support session, another workspace) and the probe, which both test files need. TUP2's canary can use it.
- The direct rows ask `personalCaller` over HTTP through a probe that replaces `me.get` in the test's app only; so sessions, headers and error bodies are real. `caller.test.ts` calls the makers directly with contexts the request path made.
- A context without a session is `FORBIDDEN` too (the brief names tenant, user and API key): the session says whether staff act as the member.
- The procedures come from `tenantProcedures`, which walks the same contract as `contractToJson` without building the JSON Schemas. A row's part and kind must be the contract's `feature` and `effect`.
- `control(answer, ids)`, `state(world)` and the exceptions: `differs` exists for `colleague` and `otherTenant` only, each with its reason; the other five cases allow none.
- `rows/*.ts` may export `features`, further feature keys the track's procedures need, since `matrix.test.ts` is not edited.

For the reviewer:
- A control that is always true fails, because it must not hold for the answer to a wrong id; with a `differs` too.
- A stored setting that is not valid is skipped and logged by the settings registry, and the default holds (parts on, `off_for` empty). The store refuses such a value, so it can only be written behind it. That is the registry's rule for every module; I did not make another one here.

Skipped: none.

Verify: exit 0 in 2346 s
