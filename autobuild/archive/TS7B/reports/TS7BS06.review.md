# TS7BS06 review

## Found and changed

1. **MINOR (missing test): the clean-up of `tenants.create` was proven for one of its two cases only.** The step deletes the
   `paid` signup when its region cannot be stored "closed in between, or any failure"; only the closing region was tested.
   Added a case to `packages/server-admin/test/tenants/region.test.ts`: a database failure of `signup_set_region` answers 500
   without the database's text, and leaves no signup and no tenant. The code already did this; no source file was changed.

## Seen, not changed

- If the clean-up delete fails too (the database is gone), its error replaces the first one in the log and the `paid` signup
  with region `eu` stays and holds the name. The call still fails and its answer names no signup. No automatic job
  provisions such a signup; only its owner's `signup.status` with its id would.
- When a region closes between the check and `signup_set_region`, `tenants.create` leaves the owner user made a moment before.
  The brief's order (user, signup, region) allows nothing else without a new database function. DECISIONS says so.
- `matrix.test.ts` has two added names, not the one the brief allows. The second is needed: the case "classifies the
  procedures the design names" expects `change` of every procedure its list of reads does not name. No assertion was loosened.

## Checked

- No way to a Checkout or a trial without the chosen region: `signup_create` is called by `signup.start` only (besides the
  seed and tests), and `signup_set_region` follows it before the funnel event, offer, code and Checkout; every failure of it
  ends the call. `signup.verify` and the Checkout of a refused trial (`signup.status`) use the same row and do not touch its region.
- An old client that sends no region: no call about regions, no further write, the same answers; the row's default is `eu`.
- One helper `regionsOffered` for the three procedures, no second implementation; the log line holds the region id only.
  `signup.regions` is refused to a signed-out visitor and names ids of open regions only.
- Catalog keys in `billing`, where `signup` is. No change in `apps/**`, no frozen contract file changed, nothing copied.

## Commands

- Together, exit 0, 83 tests: signup `region`, `signup`, `trial-cardless`; staff tenants `region`, `tenants`;
  `billing-stage/matrix`; `isolation/regions`; `packages/i18n/test`; `packages/api-contract/test/contract.test.ts`.
- After the new case: `pnpm test packages/server-admin/test/tenants/region.test.ts` exit 0, 6 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the change.
- Not run, as the brief says: the full `pnpm verify` and `pnpm kpi:k1 --gate`.
