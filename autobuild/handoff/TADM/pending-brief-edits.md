# TADM: what the briefs still have to take in

Everything up to 25 December 2026, 10:10 UTC, is in (`autobuild/PLAN_REVIEW.md`, last section). Since then, to be put in BETWEEN two steps:

- TADMS20d, from the build of TADMS18d: contract section 7 names no function that writes `transfers_read_at` and `transfers_long_read_at`, and TADMS20d does
  not own `deposit-store.ts`: give 18d that function, or 20d the file. `applyReading` passes the result of `balanceWithRows` to `correctLosses`,
  else `noteReading` can refuse the reading. `balanceWithRows` gets its line in section 7.
- TADMS18d: its money review runs on Opus with a line in `autobuild/FABLE_OWED.md` (order 871), whatever contract section 1 says of Fable; again on
  Fable after the reset. The scripts it still needs are in `TADMS18d/` here; they belong in `.tmp/` of its lane.
- TADMS01: TADS has closed its step 07b, the binding (c9d81c07d on `claude/final-build-tads-e`, not in `main`): names in
  `packages/server/src/advertising/binding.ts` there, table in `autobuild/reports/TADSS07b.prepared.md`. Nothing may be built on `capCounter`, `capTraits`, `CapReading`,
  `facts.cap`, its `limitMinor` or `waits: 'funds'`: the rule about caps is not proven.
- At the next merge of `main`: `tenant.ads_advertisers` (a save counter named `version`) goes into `packages/server-admin/src/restore/versions.ts` (order 810).
