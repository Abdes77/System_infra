# TPREP1S03 review: Templates

Two problems found, both repaired. The code changed after the builder's full verify: one file of the server (11 lines) and two test files, named below with what I ran for them.

## Found and changed

1. **Tests that proved nothing about "at once" (serious for the proof, no fault in the code behind them).** The first write of a new tenant makes its row in `hosting.tenants`, and every other write of that tenant waits for it (`hosting.enter`). `storeTenant()` gave a tenant that had never written, so the eight calls of "is written once by eight" and "eight at once make one template" followed each other and never met at the unique index. Shown: with the `on conflict` of `writeOrigin` pointed at the wrong index, all 23 cases of `origins.test.ts` (with my new one) stayed green on the old support.
   - Changed: `packages/server/test/checklists/support.ts`, `storeTenant` writes once before it answers. With the same fault put in, both cases are now red; with the real code they are green, so the "Done when" item does hold.
2. **`takeOrigin` could overwrite a draft nobody saw (minor, a narrow race).** With `expectedVersion: null` it looked for the template, found none, and waited at the insert for another change that was writing it. When that change, or one right after it, had left a draft, the draft was replaced without a conflict, against the contract ("only when no draft and no version of the company's own is there").
   - Changed: `packages/server/src/checklists/origins.ts`. When there was no row at first, the row is read again under its lock after writing, and a draft, a changed or archived template or another version is a conflict.
   - Test: `origins.test.ts`, "nor a draft somebody writes while the template is being taken". It waits until the call is really blocked; it is red without the repair.

## Commands I ran

- `node autobuild/steps/tprep1-checks.mjs report TPREP1S03`, before my changes: exit 0.
- On the final code, `node autobuild/steps/tprep1-checks.mjs both 'pnpm test <the paths of "Done when", with packages/api-contract>'`: tests exit 0 in 195 s (126 files, 4532 tests passed), typecheck, lint and check exit 0.
- `pnpm test packages/server/test/checklists/` three more times with the repairs: 53 of 53 each time.
- No whole verify (`TPREP1-common.md`, "For the reviewer"). `tools/test/count-baseline.json` does not hold the one new test yet; nothing of it is lost, and the next step's full run writes it.

## Checked, no change

- Draft, publishing, archiving, limit, commands and locks in `templates.ts`: the order of locks, `sameKeys` against every published version, the same document without a second version, `changed_at` as migration 5000 says, the limit under its lock for new and brought back templates.
- Rights: the contract names the feature on all six procedures and `customize` on the four changing ones; the matrix and its oracle, which imports nothing; the inputs for tenant isolation, with another tenant's template and record type.
- Keys of other modules: the handle holds the module's name; `pack.` and `neutral.` are open to every module, as the brief says.
- Audit rows, events and errors hold ids, keys, numbers and codes only. The three limits asked for by the review of S02 are there, each with a test.
- The builder's decisions and deviations: agreed. `CONFLICT` answers `reason: 'version'` without the number, so "with the present version" holds in the store and by reading again, not in the API's answer itself.
- No frozen contract file and no path under "Do not change" was changed, by the step or by me. No copied file, no secret, no stub.

## For later steps

- S04 and every later test of calls "at once" on a new tenant: let the tenant write once first (`storeTenant` does it now), else the calls run one after the other.
- TPREP2: one source with a wrong template makes `templates.list` and `.get` fail for the whole workspace, its own templates too. The pack's section has to be judged before it is registered.
- Not covered by a test: the line of the limit in the staff's plan tab (`plan.tsx`), type-checked only, as the builder says.
