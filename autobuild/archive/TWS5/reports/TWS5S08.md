STATUS: DONE

TWS5S08, procedures: the audience of a fact, and the profile.

`knowledge.items.*` answer `audience` and `takenAt`, and `create` and `update` take `audience`. New: `knowledge.profile.get` and
`knowledge.profile.update` (feature `knowledge.core`, scope `tenant`, grant `customize`, effects `read` and `change`). `knowledge.search` is unchanged.

## Done when

1. `Verify: exit 0`: the line at the end of this report, from the third full run. The first two each failed in one test outside this track
   (see "Full verify").
2. `pnpm test packages/server/test/procedures/knowledge.test.ts packages/server/test/procedures/knowledge-profile.test.ts packages/server/test/isolation packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test`:
   `Test Files 57 passed (57)`, `Tests 2669 passed (2669)`. Only comments and `autobuild/FINDINGS.md` changed after it; the last full verify ran on the final code.
   - Feature off is 404. A member without the grant gets 403 on both procedures, sees nothing and writes nothing (also in `TKNW attack 14`).
   - A stale version, null when a profile exists, or a number when none exists is 409 and writes nothing.
   - A wrong value of each of the twelve fields is 422 at `fields.<name>`, and the valid field beside it is not written either.
   - An input naming `from`, `url`, `at`, `tenantId` or an unknown field changes nothing for it: the value is stored as `person`, with no
     address and the time of now, in the caller's workspace only. A field given as `{ value, from }` is refused (400).
   - `saveProfile` with `from: 'website'` leaves a person's value, and a field a person cleared, as they are.
   - Facts: internal, then public, then internal again; a change, pin or archive that names no audience keeps it; an unknown audience is 400;
     the search still answers four fields.
3. `pnpm check:contract`: `contract ok: 10 exports in range (30 days, 365 for -public) of 2026-12-23, 660 procedures compared`.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: `verify: ok` each.

## Full verify

- Run 1, exit 1 in 2133 s: `tools/db/prune-test-tenants.test.ts` timed out at 120 s. It passes alone (40 of 40). A known finding.
- Run 2, exit 1 in 1961 s: `packages/server-admin/test/plans/billing-policies.test.ts` saw a plan another test file had added. It passes alone (9 of 9). A known finding.
- Run 3, exit 0: 1585 test files passed, 26 skipped; 62702 tests passed, 48 skipped.

Both failures are rows in `autobuild/FINDINGS.md` (`TWS5-TWS5S08-1` and `-3`). `-2` settles the note of TWS5S06 on the header comment of the handlers' file.

Reused: `readProfile`, `saveProfile`, `createItem`, `updateItem`, `guarded` and the helpers of the procedure tests. No outside code was
searched: the step is specific to this platform.

Deviations:
- The compile-time check that the profile's shapes equal `BusinessProfile` stands in `packages/api-contract/test/types.ts`, not in the server's
  test: no program compiles the tests of `packages/server`, so a check there would prove nothing. I tried it with four wrong contracts (a day
  missing, an origin missing, a field missing, a nullable phone); `tsc` refused each. A line in `docs/DECISIONS.md` says so.
- `docs/ARCHITECTURE.md` section 10 has a row for `knowledge.profile`: `packages/api-contract/test/contract.test.ts` fails without it.

Limits:
- A value of the wrong type (a number as phone, six days of hours) is refused by the contract itself: 400 `BAD_REQUEST`, not `VALIDATION`.
- An unknown field is dropped without an error, as in the other inputs of that contract file. Both are a line in `docs/DECISIONS.md`.
- `update` does not check that `logoId` names a picture of the workspace, and `get` answers it as stored. `readKnowledge` leaves out a logo whose picture is not there.

Skipped: none.

Lines for `autobuild/UI_DEFERRED.md`:
- TWS5, TWS5S08: a fact's audience (public or internal) beside its text, to see and to change; `knowledge.items.list`, `.create`, `.update`.
- TWS5, TWS5S08: the business profile field by field, each with where its value came from, its address and its time, to change and to clear; `knowledge.profile.get`, `.update`.
- TWS5, TWS5S08: what goes to the AI (the setting `ai.sends`); `settings.module.get`, `settings.module.set`, module `knowledge`.

Verify: exit 0 in 1652 s
