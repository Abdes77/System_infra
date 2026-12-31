# TIMPCOS02 review

One problem found and repaired. The five test files are otherwise right and match the brief of TIMPCOS03.

## Found and changed

1. **A guard that is skipped under the system policy passed every test (should fix; repaired).** The design refuses whatever policy the store holds, but no test had a person (`userId` set) with `systemPolicy()` on a record that is not theirs: the system policy was only tried with actors without a user, or on own records. A function with "a policy with `all` needs no owner check" passed all 1,415 tests, and these files are frozen in TIMPCOS03. Server code that acts for a person with a system store is where this would matter.
   Added to `packages/records/test/owner/rights.test.ts`, on both storage settings: `refuses a person under the system policy what is not theirs in both ways: no policy opens the owner rule`. It tries a colleague's record, one made but not owned, one owned but not made, and one of nobody, each to the actor and to a third person; nothing stored changes; the control hands over an own record under the same policy. It takes under 0.2 s and fails on that wrong form.

No other file changed. No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Checked

I wrote a throw-away `setRecordOwner` of my own, without the builder's, and took it out again (`write.ts` and `index.ts` put back from copies; `git status --short -- packages/*/src` prints nothing).

- Right form: 3 files, 1,417 of 1,417 pass; in the old layout (`RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1`) 1,417 of 1,417 too, 23.33 s.
- Wrong forms W1 to W9 (run before the test above was added): failures 115, 52, 248, 164, 5, 30, 12, 1, 2. These are the numbers of the builder's report, and the tests it names are among them.
- Further wrong forms, with the number of failing tests:
  - no guard when the new owner is the present owner: 130
  - a record without a maker counts as one's own: 64
  - a record without an owner counts as one's own: 32
  - no new-row check when the `update` rule has link branches: 10
  - any staff id passes the guard: 4
  - the kept totals are not forgotten: 1
  - no guard under a policy with `all`: 0 before, 2 now
- Without the function: `rights.test.ts` 104 of 105 fail, `part-40-settings.test.ts` 1,296 of 1,297, `record-owner.test.ts` 14 of 15. The message of every failure is `setRecordOwner is not exported by @erp/records yet`. The three that pass are the two tests of the counts and case 43, which do not call it.
- Read against the brief: cases 40 to 43 and 71 to 74, their controls and the "nothing kept" checks, the actors, the independence of the oracle, the generator's classes, the order of refusals. No `skip`, `only` or `todo`.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0, run after the source was restored.
- Slowest test in my run: 1,291 ms, case 74 (lists, files and comments).

## Not run

- `pnpm verify`: the brief rules it out for this step, because these tests must fail until TIMPCOS03.
- `under-load.mjs`: not repeated. The slowest test did not change, so the builder's `5/5 passed` was taken as it stands.

The counts in the builder's report (103 tests in `rights.test.ts`, 1,415 in all) are from before this review; they are now 105 and 1,417.
