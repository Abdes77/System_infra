# TADPS06b · [after TADS] Rule sets by number; the rules in force
Mark: after TADS. It needs of TADS `accounts/rows.ts` and `adsNow` (one version a day is counted in the account's day), and our
tables of TADPS03a and TADPS03b, which wait for TADS.

Requirements: Q41.1312, Q41.1313. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1312 Q41.1313`

## Outcome

One function gives the rules of a tenant, one stores a set under a number, one puts a stored number in use. A set that the
stricter code no longer accepts is not used.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1308, Q41.1312, Q41.1313, Q41.1329
- packages/server/src/advertising/policies/{types,format,defaults}.ts
- packages/server-admin/src/procedures/setting-presets.ts (how staff writes are done, `authDb('admin')`);
  packages/db/src/platform-api.ts, the methods of TADPS03a

## Owns

- packages/server/src/advertising/policies/rules.ts, packages/server/test/advertising/policies/rules.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/{format,defaults}.ts
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Signatures of Q41.1312. `PlatformWriteTx` is the transaction type of `authDb('admin').transaction`. `rulesFor` gives
  `RulesInForce`; `platform` is taken and not used yet (decision 11).
- `storeRuleSet` checks with `checkRuleSet`, takes an advisory lock or a serial insert so that two sets stored at once get two
  numbers, and returns the present number for content with the same hash.
- A tenant's rule wins over the set; its `rule` null means the set's rule with the tenant's switch. A stored set or rule that no
  longer passes the check: `on: false` and the log line `rule_set_invalid` with the number, nothing else.
- `rulesOfDay(db, { platform, day })`: the number of the first `_day` row of that date for the tenant, else the one in use
  (Q41.1313).
- Read at the start of each job and in each claim, never kept in memory: the switch must work within a minute.

## Done when

- 20 sets stored at once: 20 numbers, no gap that hides one, no error; the same content twice: one number
- a set put in use at noon is used by a tenant that decided this morning only from its next local day; by one that did not, at
  once
- a tenant's rule, a tenant's switch, an older number again, a set made invalid behind our back
- tests that change the set in use run in a scratch database
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/rules.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `needs`, `attacks --step TADPS06b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS06b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Staff procedures (TADPS12b). Anything of part 44.

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
