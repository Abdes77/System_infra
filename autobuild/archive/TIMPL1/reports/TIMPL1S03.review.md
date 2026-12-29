# Review of TIMPL1S03: Tables and functions

No changes needed.

## What was checked

- **Migration 4030, read whole against the brief, L7, L9 and `docs/HOWTO.md` (definer functions).** Limits, null handling, order of the checks, codes, grants by name, `pg_temp` last, owner. The grants and settings were also read from the catalog of `erp_test`: `erp_client` may execute the four functions only, not the lock, not the two check helpers, and holds nothing on the tables.
- **Odd inputs, tried in rolled-back transactions:** arrays that do not start at index 1 are taken as they are; a null element, a null and a two-dimensional array in `intake_profiles_by_signature` give no error; a refused offer carries `INVALID_OFFER` and nothing of the arguments sent.
- **Locks, by reading (no new race test written).** `deleteTenant` takes the shelf's lock late in its transaction. That closes no ring: nothing before it in that transaction locks the row of `platform.tenants` (no key, cascade or trigger leads there, checked in the catalog), and `intake_profile_offer` never waits for the shelf's lock. An offer and a withdrawal under one id from two tenants wait one way only.
- **Withdrawal:** every read of state comes after the lock in a later statement; the comparison is with the profile's body and asks for another tenant; a retired profile is included; the other offers go back to `offered`.
- **`deleteTenant` and `RESTORE_OUTSIDE`:** the two lines and the one line are where the brief puts them. Their behaviour is not tested in this step; S05 proves it, as the brief says.
- **Types, wrappers, schema, isolation inputs, `world.ts`, fingerprint, THREAT_MODEL row, decisions:** they agree with the migration and the brief.
- **Tests:** the 19 cases assert outcomes in the database, and the waiting ones fail when a call ends without waiting. No attack case of S02 was changed.
- **Rules:** nothing copied, no secret, no screen, no stub.

## Known, low, left as they are

- With 50 open offers `intake_profile_offer` answers `TOO_MANY_OFFERS` for a free id and nothing for a taken one. It is the same small tell the builder's report names for `withdraw` at 200, needs a random UUID the caller already holds, and follows from the order the brief sets. The THREAT_MODEL row covers it ("learns at most that it is taken").
- Offers that were made and then withdrawn are not limited in number, so a tenant can add small rows without text for ever. The brief limits open offers and remembered withdrawals only.
- `intake_profile_offers.profile_id` has no index, so a withdrawal of a published offer reads the whole table while it holds the shelf's lock. The brief names one index; with few offers it does not matter.

## Checks run

No code or test changed, so the full verify was not run again; the builder's run stands (its kept JSON: 64,137 passed, 21 failed, all in `packages/server-admin/test/intake-profiles/attack.test.ts`).

All ten checks of the step's gate were run here and exit 0:

- `report`, `verify`, `kept`, and the search for a tenant in the block of `platform.intake_profiles`: ok
- `static`: typecheck, lint and check ok
- `pnpm db:migrate`: 0 files to apply (4030 was applied already)
- `packages/server/test/isolation/intake-profiles.test.ts`: 17 cases passed
- `packages/db/test/intake-profiles-tables.test.ts`: 19 cases passed
- `pnpm test packages/db`: 108 files, 2,991 tests passed
- `platform-api`, `client-functions`, `definer-temp-types`, `restore/outside`: 4 files, 609 tests passed

Not run: `pnpm kpi:k1 --gate`, which `docs/HOWTO.md` names and this step's gate does not.

`git status --porcelain autobuild/steps autobuild/plan.json` prints nothing.

Frozen files changed: none.
