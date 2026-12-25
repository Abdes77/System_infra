STATUS: DONE

# TADHS13: pacing, stops and the alarm rule

- `packages/server/src/advertising/transport/pacing.ts`: `takeSlot`, `noteAnswer`, `noteRate`, `changedObject`,
  `setPaceScopeForTests`, the table of rates. Nothing calls it yet (TADHS14a).
- `packages/server-admin/src/fleet/ads-rules.ts`: `ADS_WRONG_ACCOUNT_RULE`, last entry of `FLEET_RULES`; its text in
  `fleet/locales/en.json`.
- Tests: `packages/server/test/advertising/transport/pacing.test.ts`, `packages/server-admin/test/fleet/ads-rules.test.ts`.
  In `alert-rules.test.ts` the pinned list got the sixth rule, and `rulesPart` with all rules now counts 6 units, not 5.

## Done when

1. `pnpm test packages/server/test/advertising/transport packages/server-admin/test/fleet packages/server/test/connectors/oauth-golden.test.ts`:
   `Test Files 21 passed (21)`, `Tests 547 passed (547)`.
2. `node tools/verify.mjs --only typecheck` exit 0 (`38 successful, 38 total`); `--only lint` exit 0 (after formatting
   `ads-rules.test.ts`); `--only check` exit 0 (`selftest ok: 203 fixtures of 37 checks`). The two new test files were
   also typechecked with a temporary config, removed again.
3. Full run, `.tmp/verify-TADHS13.log`, one run: `Test Files 1490 passed | 26 skipped (1516)`,
   `Tests 56548 passed | 48 skipped (56596)`, `verify: ok in 1314.8 s`, last line `exit 0`.

Verify: exit 0

## For later steps

- TADHS14a: `takeSlot({ platform, accountId, tenantId, cost, priority, object: changedObject(platform, request) })`
  answers `{ ok: true, streak, platformStreak }` or `{ ok: false, retryAfterMs }`; after the answer
  `noteAnswer({ platform, accountId, status, headers, streak, platformStreak })` with the same key and the header names
  in lower case. `takeSlot` throws when the database fails (nothing was sent); `noteAnswer` and `noteRate` never do.
  Amazon or an unbuilt platform is a `TypeError`.
- TADHS14b: discovery has no account, and `accountId` is required: pass a key of its own, such as
  `connection:<connectionId>` (at most 100 characters with the test scope).
- Wires and TADS: a `noteRate` after a `429` should carry the wait the answer named. With null it takes our own
  doubling, which can be longer than the `retry-after` that `noteAnswer` already stored.

## Deviations

- The brief has `noteAnswer` reset the streak when the answer is no `rate`. It resets it only after a 2xx answer: Meta
  and Microsoft name `rate` in the body of a 400 or 500, which is read after `noteAnswer`, so resetting there would keep
  every `noteRate` stop at 60 seconds against Q41.422's doubling. Still open: TikTok names it in a 200 body, which
  status and headers cannot show, so its `noteRate` stops stay at 60 seconds once the previous one has ended and a call
  was accepted.
- A usage-header hold on an accepted answer is cleared of its streak at once (one extra write beside the hold), and
  beside a `429` only a time the header names counts.
- `takeSlot` and `noteAnswer` take no null account (the brief gives no type); only `noteRate` does.
- Each choice has its line in `docs/DECISIONS.md`.
- Existing code (rule 14): the four database functions of migration 4100, `node:timers/promises`, the alert engine. No
  search on npm: the rest is small glue for these tables. No screen was left out: the alert shows in the existing list.

## Skipped

None: the step has no live check.
