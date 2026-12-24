# TADPS06b · [after TADS] Rule sets by number; the rules in force; the feature key
Mark: after TADS. It needs of TADS `accounts/rows.ts`, `adsNow` (one version a day is counted in the account's day) and the way
its claim reads features and stops, and our tables of TADPS03a and TADPS03b.

Requirements: Q41.1312, Q41.1313, Q41.1329. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1312 Q41.1313 Q41.1329`

## Outcome

One function gives the rules of a tenant, inside a transaction or outside; one stores a set under a number; one puts a stored
number in use. The feature key exists, and rules are off without it.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1308, Q41.1312, Q41.1313, Q41.1329
- packages/server/src/advertising/policies/{types,format,defaults}.ts
- packages/server-admin/src/procedures/setting-presets.ts (how staff writes are done, `authDb('admin')`);
  packages/db/src/platform-api.ts, the methods of TADPS03a
- packages/config/src/features.ts; docs/HOWTO.md "Add a feature key"

## Owns

- packages/server/src/advertising/policies/rules.ts, packages/server/test/advertising/policies/rules.test.ts
- packages/config/src/features.ts: `advertising.policies`, off, with a line saying what it does
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/{format,defaults}.ts
- packages/server/test/advertising/policies/cases/**
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Signatures of Q41.1312. `PlatformWriteTx` is the transaction type of `authDb('admin').transaction`. `platform` is taken and not
  used yet (decision 11).
- **The claim has only `tx`**, and platform and tenant tables are never in one statement. So: `rulesInUse(tenantId)` reads the
  platform side on its own connection (switch for all, set in use, whether the tenant has the key); `rulesIn(tx, { platform,
  inUse, version? }): Promise<RulesInForce>` reads the tenant's rules in the caller's transaction and joins them; `rulesFor(db,
  …)` is these two and nothing more. TADPS05c uses `rulesIn`.
- **`on` is true only when all three hold**: the switch for all is on, the tenant has the feature `advertising.policies`, and the
  set and the tenant's rules pass the check. An invalid one gives the log line `rule_set_invalid` with the number.
- `storeRuleSet` checks with `checkRuleSet`, takes an advisory lock or a serial insert so that two sets stored at once get two
  numbers, and returns the present number for content with the same hash.
- A tenant's rule wins over the set; its `rule` null means the set's rule with the tenant's switch.
- `rulesOfDay(db, { platform, day })`: the number of the first `_day` row of that date for the tenant, else the one in use
  (Q41.1313).
- Read at the start of each job and in each claim, never kept in memory: the switch must work within a minute.

## Done when

- a text in a condition that holds the character U+0000 is a problem of the check (`when`), not a database error when the set is
  stored: PostgreSQL refuses it in `jsonb` (TADPS06a.review.md); a test through `storeRuleSet`
- 20 sets stored at once: 20 numbers, no error; the same content twice: one number
- a set put in use at noon is used by a tenant that decided this morning only from its next local day; by one that did not, at
  once
- `on` for the eight combinations of switch, key and valid set
- `rulesIn` in an open transaction sees a rule that transaction wrote, and opens no second tenant transaction (counted)
- a tenant's rule, a tenant's switch, an older number again; tests that change the set in use run in a scratch database
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/rules.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS06b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS06b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Staff procedures (TADPS12b). Anything of part 44.

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
