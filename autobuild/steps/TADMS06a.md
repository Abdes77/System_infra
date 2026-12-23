# TADMS06a · Rules per platform, settings, trades

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1203, Q41.1204, Q41.1205. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1203 Q41.1204
  Q41.1205`.
- Beside: nothing

## Outcome

What differs between the platforms, what staff can set and which trades a customer can name stand in one place each, and without a
setting nothing opens and no money moves.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.23 7.rules
  8`
- with `req`: Q41.1203, Q41.1204, Q41.1205
- `packages/db/migrations/platform/4121_ads_slots.sql` and `ads_managed_setting` in `packages/db/src/platform-api.ts` (TADMS04)
- Microsoft's documentation of `Customer.Industry` (learn.microsoft.com, Customer Management service) for the 20 values; when it
  cannot be reached, `git show origin/claude/final-build-tadb:packages/ads-wire-microsoft/src/manager.ts`, the constant `TRADES`
  (read only)

## Owns

- `packages/server/src/advertising/managed/{rules,settings,trades}.ts`, `packages/server/src/advertising/managed/trades.json`
- `packages/server/test/advertising/managed/{rules,settings,trades}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `rules.ts`: `PLATFORM_RULES`, the table of Q41.1203 as data, with the vendor's page in a comment beside each value, frozen;
  `ManagedPlatform` is derived from its keys. **One cell differs from Q41.1203** (contract section 6, point 23): `closes` of
  `linkedin` is `later`, not `leave`. No list of platforms is written a second time; TADMS06b ties it to the kernel's type.
- `settings.ts`: `managedSetting(key)`, typed by key with the defaults of Q41.1204, through `platformApi().ads_managed_setting`; a
  zod schema per key; a stored value of the wrong form reads as the **closed** default (`opening` and `deposits.on` false) and is
  logged by its key only. Never cached. `settingSchemas` is exported for TADMS26. **Also `ourLegalName`** (TADF2, Q41.1547, reads
  it: who pays for an advertisement in Europe), which Q41.1204 lacks: trimmed text of 1 to 512 characters; unset or broken reads
  null.
- `trades.json`: 40 to 70 trades of small firms, `{ key, label, held, microsoft }`, `label` a language map with `en`. Held: the
  trades Q41.1205 names and `other`. No trade carries a TikTok number: that is `tiktokTrades`, set by staff. `trades.ts`:
  `trades()`, `tradeOf(key)`, `isHeld(key, heldTrades)`, `tiktokTradeOf(key, tiktokTrades)` → the number or null, never a guess.
- This is not TADA's file of the same name (Q41.1205).

## Done when

- `rules.test.ts`: every cell of the table, `later` at LinkedIn; `slots` and `reusable` equal the constants in 4121
- `settings.test.ts`: each key unset, set and broken, `ourLegalName` with 0, 1, 512 and 513 characters; read again after a change
  without a restart
- `trades.test.ts`: count, unique keys, every held trade of the spec, `microsoft` one of the 20 values, a trade without a number
  gives null
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/rules.test.ts
  packages/server/test/advertising/managed/settings.test.ts packages/server/test/advertising/managed/trades.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS06a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS06a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `extras.ts` and the tie to the kernel's types (TADMS06b).
- Changing a setting (TADMS26).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the table with the spec cell by cell. Look for a way in which
a broken or missing setting opens something. A reviewer does not run the full `pnpm verify` (contract section 1).
