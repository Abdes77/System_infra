VERDICT: PASS. No changes needed: the merge lost nothing of either side and itself changes nothing in tenant isolation, sign-in or permissions.

# Independent review of 09d48500e (main 1d977f9e2 into claude/final-build-tas8-f, base 6dac108cf)

Reading only. No test, build or KPI was run by the reviewer, so the exit codes and counts in `TAS8closing.md` are not confirmed here.

## Findings

None is a MUST or a SHOULD. Four notes:

1. **NOTE, `tools/accept/suites.json:23` with `docs/acceptance/suites.json:13`: `test:e2e` has no room.** The recorded entry is 212 passed; the floor is 216. The track adds no file under `e2e/`, so the joined tree should have main's 216 tests, exactly the floor. Main ran them in 2179.7 s; the track's machine needed 2354.4 s for 212, and the limit is 2400 s. Failing case: at the track's pace 216 tests take about 2399 s, so a green suite can be recorded as failed on time, and one skipped test is under the floor. Correction: record the run now in progress with `pnpm accept:run --only test:e2e` and keep the floor. A stop at 2400 s is the time limit, not a merge fault.
2. **NOTE, `packages/server/test/assistant/rules.test.ts:97`: two addresses are taken on trust.** The test reads every `routeOf('...')` of `data-in-pages.tsx`, but asserts only for `importsRouteOptions` that the router takes it. Failing case: a later `never` row names `/settings/currencies` and somebody drops `currenciesRoute` from the router; the test stays green. No row names `/settings/currencies` or `/settings/legal-entities` today, and the router takes both. Correction, with the first such row: assert the options of that page too.
3. **NOTE, `autobuild/archive/TAS8/reports/TAS8closing.md`, "suites.json": the list of entries is not complete.** It says every entry it does not name is the same on both sides. `frozen:reviewed` and `e2e-gate:reviewed` differ as well. The merge holds the track's, which are the newer ones, so the file is right and only the sentence is wrong.
4. **NOTE, `packages/server/src/assistant/rules/types.ts:208`: the comment on `page` is out of date.** It says a page is a route of `router.tsx`; three addresses now stand in `data-in-pages.tsx`. Text only.

## What was checked

- **Nothing lost.** All paths of both sides were compared with base, track, main and merge. 288 files changed on the track, 493 on main, 21 on both. Every file changed on main only equals main's. Every file changed on the track only equals the track's, except `rules/importSchedules.ts` and `rules.test.ts`, edited by hand. In the 21 shared files a three-way count of lines misses only replaced readings in `autobuild/kpi.json` and `docs/acceptance/suites.json`; added are the two decision lines, four KPI rows and the new readings.
- **`docs/DECISIONS.md`, `autobuild/FINDINGS.md`, `docs/security/findings.json`.** Decisions of both sides are there; the lines that are gone were changed by one side itself. `FINDINGS.md` changed on main only and equals main's. `findings.json` and its lock changed on the track only: 109 findings, as `docs/BUILD_REPORT.md` says.
- **`docs/acceptance/suites.json`.** For each entry that differs, the merge has the one with the later time. Main's reading of `test:e2e` (216, 09:36) gave way to the later 212 (12:24), which the report and the decisions say openly.
- **`tools/contract-frozen.json`.** 54 hashes, recomputed from the committed files: all equal. No frozen file is missing from the list and none is listed that does not exist.
- **Feature keys.** `assistant.core`, `assistant.autosave` and `lifecycle.auto_delete` are each there once, in one order in `features.ts` and its test. `testing.ts` leaves out both the `assistant.` prefix and `lifecycle.auto_delete`.
- **Sign-in.** `packages/server/src/auth`, `packages/server-admin/src/auth`, `sso`, `scim` and `network.ts` equal main's. The track uses none of the functions whose signature main changed. The rule of the seats is set inside `inviteMember` and `addOrganizationMember`, so an invitation through the assistant's door is counted the same way.
- **Gate.** Main changed nothing in `packages/server/src/middleware`, `context.ts` or `api-keys`, so no check of main's old `rpc.ts` is missing in `gate.ts`. Main's changes on the request path are inside handlers (`billing`, `builder.rollback`, `csv-import`, `me.get`, `members.invite`, `money.rates.set`), which run behind the gate through both doors. `builder.rollback` takes the features from the request's context, which `callAsUser` passes on, so `feature_off` is answered to the assistant too. The webhook of email events is no procedure; its new check of an active tenant only refuses more.
- **Contracts.** The client contract got only a comment from main: no new procedure, no missing row. In the staff contract main's optional `staffId` (three procedures) and the track's `assistantSwitch` do not touch.
- **`files/table.ts`, `screen-refs.ts`** equal main's; the track did not change them. `convertMoney` is a plain setting and names no field or type.
- **Rows of `importSchedules`.** `create`, `update`, `resume`, `runNow` and `preview` are still `never`; only `page` was added. `offeredAction` refuses the class before anything else. The route `/settings/imports` is in the route tree, and its page asks for the same feature and grant as the procedures.
- **`rules.test.ts` is not weakened.** Every old assertion stands, two were added, and the addresses it accepts grew by three pages that exist. See note 2.
- **Migrations.** Main brings none; the track's are `4600` and `4601`.

## Frozen contract files

The merge edited none by hand. Against the track, `docs/contracts/configuration.md` changes (main's version, unaltered). Against main, `docs/contracts/permissions.md` changes (the track's version, unaltered). `tools/contract-frozen.json` holds the hashes of both.
