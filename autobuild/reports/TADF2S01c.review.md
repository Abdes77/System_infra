# Review of TADF2S01c

One problem found and repaired. No frozen contract file was changed by the step or by this review.

## Found and changed

1. **Medium (money): own figures not known at the look after a first cap were taken as 0.**
   The test's rule for `judge` read `ownSpentMinor: null` as 0, and no case of `cap.json` had a null with `first: true`. S04d could therefore end the change `done` at once. The figures can become unknown between the request and the look (a day is missing), and a count that starts anew up to 14 minutes later would then allow the old amount once more. Q41.1548, 1 says that a null is never taken as 0. The brief does not name this state.
   - `cap.json`: new cases `first_own_unknown` (wait 15 minutes), `first_own_unknown_at_15` (`done`), `second_of_first_own_unknown` (wait 15 minutes).
   - `judgments.test.ts`: only own figures of exactly 0 need no second look. The same in the line `wait` of `order.test.ts`; no case of `order.json` changes by it.
   - `judgments.ts`: a comment at the member. `docs/DECISIONS.md`: one line.

## Looked at, not changed

- **Reason in `docs/DECISIONS.md` for `atMost`.** It says that the first request left one unit or more above what was spent. After rounding that is not always so (TWD: 1.50 spent plus 1.00 is written as 2). The result still holds, because Meta counts what was spent in its own units: 2 less 1 is one whole unit. S04d should generate Meta's numbers in Meta's units.
- **`lookAgainMs` in the last minute** (point 5 of the builder's report): `cap.json` follows the brief, and no case of `order.json` lies in that minute.

## Checked

- **The map, measured again** with own code (all countries; edges cut to 0.5 km, points on the WGS 84 ellipsoid, a search in cells of 50 km). In km, mine and the file's: DM 27.9 / 27, LC 33.4 / 33, DZ 21.4 / 21, TN 70.2 / 70, LY 258.8 / 258, IM 83.2 / 83 (Chicken Rock; 86.5 from the main island), AG 60.4 / 60, LB 160.9 / 160, SR 0 / 0, and of my choice EH 98.4 / 98. All other distances under 300 km agree too, and no further country is within 80 km.
- 250 codes; what `Intl.DisplayNames` knows besides are groups, retired codes and parts of countries.
- **The cap on paper**, six cases, all as in the file: share 0.99 with 480.00 spent: `share_used_up`; share 1.00: 480.00 plus 1.00; 1,100.00 spent, change 200.00, share 50.00: plus 50.00; second request with 940.00 spent and at most 1,000.00: plus 60.00; BHD asked 6.230, there 5.230 right and 5.220 not; start with a share of 100.00: 104.99 left yes, 105.00 no.
- All rows of `cap.json` and `names.json`, `raising.json`, and every case of `set_account_cap` and `set_status` in `order.json` were read against the brief. The named corrections stand there; the changed checks of `order.test.ts` are not looser.

## Commands after the repair

- `tadf2-checks.mjs tests` with `judgments.test.ts` and `order.test.ts`: ok, 1,157 passed
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S01c`: ok each
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again: only files below `PT` and `docs/DECISIONS.md` changed (`TADF2-common.md`, section 3).
