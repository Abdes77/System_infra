# Review of TIMPL1S06: Harden, the independent review

One repair in code with a test, and two corrections of the threat model. I found no way from one workspace to the data of another.

Verify after the review: exit 0, 1688.3 s

## Found

1. **Low, repaired. A phone number in the name of a profile still passed beside another number.** The step's repair F5 judged a run of digits as a whole, so a year or a version next to the number hid it. By reading, a number written with a long dash was cut in two and hidden as well. `Known system 2024 +46 70 123 45 67` was published with 200. Every workspace that uses a profile reads its name. `holdsPhone` in `packages/server-admin/src/procedures/intake-profiles.ts` now asks each row of neighbouring words of a run. Test: `packages/server-admin/test/intake-profiles/procedures.test.ts`, "case 38: a phone number beside another number, or written with a long dash". It failed before the repair (on its first name, so the other four were not each seen to fail) and also asserts that names with several years and versions stay possible.
2. **Low, text corrected.** The new row `CF-8 (TIMPL1S06)` of `docs/THREAT_MODEL.md` said that a name with more than four digits is refused. Only a header is; a name is refused for a phone number.
3. **Low, open, not named before; now in the same row, points 6 and 7.** All of it follows from the design (L9 against L7) or from `newId()`, so nothing was changed in code.
   - A workspace that offered a profile itself can tell that some other workspace offered the same system: the profile is still answered after its own withdrawal, or has another text or a higher version than its own offer. It does not learn which one or how many.
   - The id of a profile holds the time staff first published it (UUID version 7), though the row of S03 says that no time reaches a caller. It is not the time of an offer.
   - A phone number in digits of another script passes in a name, which staff type.

`docs/DECISIONS.md` has one line for the choice made in 1.

## Checked, by reading unless a run is named

- **4031 against 4030.** Same signature, owner, `search_path` (`pg_temp` last), checks in the same order, same codes and grants. The only difference is the count: open and all offers of this tenant in one statement, taken after the lock on the tenant's row, so two offers of one tenant cannot both pass the limit. Remembered withdrawals are not counted and keep their own limit of 200. The limit is asked after "this id is there already", so an offer sent again is not refused. The owner, settings and grants of all seven functions were read from the catalog of `erp_test`.
- **4032.** The partial index fits the two statements of the withdrawal that look up by `profile_id`; it is valid in `erp_test` and stands in the Drizzle schema. If the build breaks off halfway, the invalid index must be dropped by hand before the migration runs again, as with 1100 and 1101.
- **From one workspace to another.** Offer, list and withdraw are keyed by the tenant id; an id of another workspace changes nothing and answers nothing. Lock order is the same in withdrawal, publishing and deletion: shelf, then rows.
- **Publishing.** The stored body is the parsed one, the template is the newest published version, the offer's own list is checked by `listedIssue`, and `confirmHeaders` is redacted in the staff audit.
- **The format.** The normalized form of every single Unicode character normalizes to itself (run over all of them), so the stored form is stable.
- **Tests of the step.** They assert what their titles say; none was weakened. The one changed K1 input swaps more than before.
- No duplicate of `@erp/intake` or `@erp/server`, no stub, no screen, no copied file (no row in `THIRD_PARTY.md` due), `packages/intake` unchanged.

Not repeated: the step's runs with a repair taken out, and its measurement of a page of large offers.

## Checks run after the last change of code

- Full `pnpm verify`: 64,551 tests passed, 48 skipped, none failed, 1,635 files. Log and JSON replace the builder's under `.tmp/timpl1/`.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2,562 cases. `pnpm kpi:k2 --gate`: exit 0, 13,003 of 13,003.
- `pnpm test packages/server/test/intake packages/server-admin/test/intake-profiles`: 143 passed.
- `timpl1-checks.mjs` `static`, `verify`, `kept` and `report`: ok. The line in `autobuild/FABLE_OWED.md` is there.
- `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing.

Frozen files changed: none.
