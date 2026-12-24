STATUS: DONE

# TADMS06a · Rules per platform, settings, trades

Built in lane 7: no `save` and no line about the full run; both are the orchestrator's (`/var/tmp/tadm-lanes/RULES.md`). The work is
uncommitted: `rules.ts`, `settings.ts`, `trades.ts`, `trades.json` in `packages/server/src/advertising/managed/` and
`rules.test.ts`, `settings.test.ts`, `trades.test.ts` in `packages/server/test/advertising/managed/`.

## Done when

All run in lane 7 on the final code (`lane.sh run 7 ...`).

- `rules.test.ts` (8 tests): every cell of the table, `later` at LinkedIn; `slots` and `reusable` equal the constants read out of the
  text of 4121, the platforms those of its check.
- `settings.test.ts` (35 tests, a scratch database, read as erp_client): each key unset, set, broken and unset again; a change is read
  at once; `ourLegalName` with 0, 1, 512 and 513 characters.
- `trades.test.ts` (6 tests): 60 trades, unique keys, exactly the held ones of the spec, no free trade under a held one's name, `microsoft` one of the 20 values, a trade
  without a number gives null.
- `tadm-checks.mjs free`: ok. `contract`: ok. `tests` on the three files: 49 passed, ok.
- `autobuild/steps/phases.sh`: typecheck: exit 0, lint: exit 0, check: exit 0. `tadm-checks.mjs scope TADMS06a`: ok.
- Attack cases: none names TADMS06a.

Rule 14: used the installed `zod` for the schemas; Microsoft's `Customer.Industry` values from its own page (learn.microsoft.com,
read today: 21 values, `Internal` is Microsoft's own, the other 20 are the wire's). The table and the trades are ours; nothing else is
generic.

Provides: from `managed/`:
- `rules.ts`: `PLATFORM_RULES` (frozen), `type PlatformRule` = `{ identity: 'none'|'before_creating'|'after_creating'; readBack: boolean; billingBy: 'staff'|'staff_unless_billing_id'|'deposit'; passesBillingId: boolean; extra: 'smart_plus'|null; closes: 'api'|'staff'|'leave'|'later'; reusable: boolean; slots: { active; perWeek } }`, `type ManagedPlatform`
- `settings.ts`: `managedSetting(key, api = platformApi()): Promise<ManagedSettings[K]>`, `settingSchemas` (zod, one per key, for writes), `type SettingKey`, `type ManagedSettings`. `tiktokTrades` is `Record<trade, digit string> | null`; `ourAddress` is `{ street, city, region, postalCode, country } | null` (region and postalCode may be empty); `opening` has `all` and all five platforms, and a platform counts only when `all` is true too
- `trades.ts`: `trades(): readonly Trade[]`, `tradeOf(key): Trade | null`, `isHeld(key, heldTrades): boolean` (true also for a key that is no trade), `tiktokTradeOf(key, tiktokTrades): string | null`, `type Trade` = `{ key; label; held; microsoft }`

Deviations:
- `tiktokTradeOf` answers a digit string, not a JavaScript number: TikTok's ids are longer than a number holds (its wire takes text).
- `PlatformRule.passesBillingId` carries the sentence under the table of Q41.1203 (false at TikTok and Microsoft, the two it names; the
  Google and LinkedIn wires have no field and drop it).
- A stored `slots` is read number by number, the default where one cannot be read, as `ads_slot_take` counts (else the display could
  say more places than the database gives).
- A broken `heldTrades` reads as the default trades plus every known trade it names, so a broken list never holds fewer.
- The held trades are broad entries (`health` covers doctor, dentist, therapist, optician, pharmacy; `alcohol` covers bar and brewery;
  `legal_claims` is "Lawyer and legal claims"), so that no narrower, unheld entry stands beside them.
- Vendor pages in `rules.ts`: all were fetched and read on 24 December by the review, which corrected several (see
  `TADMS06a.review.md`). `smart_plus` rests on TikTok's page 1853452461203458, not on the page the spec's table names. "ours" marks
  what no page says.

Also changed: none.

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS06a: `tiktokTrades` holds TikTok's industry ids as digit strings, and only for keys of `trades.json`: the ids are longer than a JavaScript number.
- TADMS06a: `ourAddress` is `{ street, city, region, postalCode, country }` with the lengths of Microsoft's wire; TADMS11a sends it.
- TADMS06a: a broken `heldTrades` holds the default trades and the known ones it names; a broken `slots` falls back number by number as migration 4121 does.
- TADMS06a: a trade key that is not in `trades.json` is held; a key removed from the file later is therefore held, not free.
- TADMS06a: health, alcohol and lawyers are one broad held trade each, so nobody avoids the check by a narrower word.

Lines for autobuild/FINDINGS.md: none

Verify: exit 0 in 1624 s (1568 test files, 59963 tests)
