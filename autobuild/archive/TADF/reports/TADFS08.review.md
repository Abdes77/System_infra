# TADFS08 review: Status, budget, end day, bid, cap

No changes needed.

## Checked

- **Unit, rounding and the 0 of the cap.** Twenty amounts in USD, JPY, HUF, TWD and JOD worked out by hand from the offsets on Meta's page of
  currencies (`currencies.txt`: 100 for USD and JOD, 1 for JPY, HUF and TWD), each as budget, bid and cap, then compared with the code: no
  difference. Among them 2,350 cents as `"23.50"`, 600.99 TWD as 600, 0.99 TWD refused as budget and bid but `"1"` as cap, 1.999 JOD as `"1.99"`,
  and 0 and 0 as `"1"` in yen. `ad-account.txt` confirms that `spend_cap` is written in whole units and that 0 means no cap.
- **Other paths to `spend_cap`, a budget or a bid.** Search of all of `packages/ads-wire-meta/src`: `spend_cap` is sent by `setAccountCap` only,
  a budget by `createCampaign` and `setBudget`, a bid by `createCampaign`, `createAdGroup` and `setBid`. Everywhere else these names are only
  read. `spend_cap_action` stands nowhere in `src`.
- **End day.** One ad set only; an empty, impossible or past day throws in `futureEnd` before a body exists.
- **Answers.** A 200 without `success` true gives `unknown`, `unknown` for all five; a bad status wins over the body.
- **The tests prove what they say.** Seven faults put into `src/change.ts` one at a time (parts of the cap unchecked, the 0 of the cap let through,
  a cap on a campaign, two ad sets, `DELETED`, `success` ignored in each of its two places) each turned `test/change.test.ts` red. The file
  was restored after each.
- **Scope.** No fixture, runner file, shared module or frozen contract file was changed by the step. The builder's full verify log ends with
  `TADF-EXIT 0`.

## Known limits, for the binding (TADF2) and the live check

- `setBid` on an ad set cannot see the campaign's strategy or goal, so the caller must match them. Recorded in `docs/DECISIONS.md`.
- The cap keeps to what is already spent only while `spentMinor` is fresh, as the brief says.
- Not confirmed by a page: the cap as text in JSON, the smallest cap, what `bid_amount` counts. The fixtures say so.

## Commands run

- `pnpm test packages/ads-wire-meta`: 22 files, 1,375 tests passed
- `tadf-checks.mjs` `cases s08`, `open s08`, `fixtures all`, `scope TADFS08`, `drift TADFS08`, `package`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok
- No full `pnpm verify`, as `autobuild/steps/TADF-common.md` says for reviewers: no code was changed.

Fixture corrections: none

Shared ground changed: none
