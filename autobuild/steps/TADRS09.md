# TADRS09 · [after TADS, TADM] No raise on an unconfirmed fact about money

Brief to be corrected from TADRS04.

## Outcome

While a fact about money at a platform is unconfirmed, nothing there raises spending: the claim lets a raise wait, a deposit into TikTok waits, and staff get one alert for the platform. Whatever stops, lowers or pays back passes always.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1502 Q41.2208 Q41.2213`
- `packages/server/src/advertising/changes/checks.ts` (whole) and where `claim.ts` in the same folder asks it; `effectOfChange`; `P/facts-rule.ts`; `packages/server/src/advertising/managed/deposit-job.ts` (whole); `P/index.ts`; `PS/facts-cases.ts`, `PS/cases-facts/claim.json`
- `packages/server-admin/src/fleet/ads-capacity-rules.ts` and its test; `KB/kad28.mjs`

## Owns

- `packages/server-admin/test/lifecycle/alert-rules.test.ts` (only the number of rules the fleet tick runs and the list in the comment above it, when this step adds a fleet rule)
- `packages/server/src/advertising/changes/checks.ts` (one line in the list `CLAIM_CHECKS`), `packages/server/src/advertising/changes/money-facts.ts` (the check), `packages/server/src/advertising/managed/deposit-job.ts` (one question)
- `packages/server/test/advertising/changes/money-facts.test.ts`, `packages/server/test/advertising/managed/deposit-facts.test.ts`
- `packages/server-admin/src/fleet/ads-capacity-rules.ts`, `packages/server-admin/src/fleet/alert-rules.ts`, `packages/server-admin/src/fleet/locales/en.json`, `packages/server-admin/test/fleet/ads-capacity-rules.test.ts`, `packages/server-admin/test/fleet/alert-rules.test.ts`
- `KB/**`, `tools/kpi/test/ads-bindings-histories.test.ts`, `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/RUNBOOK.md`

## Settled

- **The check** is one `ClaimCheck` with `asks: 'all_but_lowering'` (planned names of TADS; so it is asked after `guardChanges`, the funds and the stops, never for a pause, a removal or what lowers) and can only hold: `{ state: 'waiting', reason: 'account', nextAt }`, one hour later. What waits says `heldByFacts` (TADRS02a, frozen cases): `set_status` `active`, and `set_budget` and `set_end_day` that do not lower. The word is the `effect` the check is given; never worked out here a second time. **Not confirmed, see TADRS02g** (this sentence and the next): every `set_account_cap` waits, a lower one too, and the core itself must say unknown while the facts are open (`effectOfChange`, by `registerCapUnits`, which TADRS05b filled), because this check is never asked for what the core calls `lowers`; if the merged one says `lowers` then, this step is `STATUS: BLOCKED` with that need, and nothing is built around it. A joined change counts as its own kind; without a word of its own it has null.
- Pauses, lower budgets, nearer end days and creates pass; the watchdog's pause, the stop switch and `endPlan` pass with the facts gone.
- **The deposit**: `moneyFactsHold('tiktok')` before money in is claimed; false: asked again an hour later. Money back is never held. A deposit in doubt is still looked up and never sent twice.
- **The alert** `ads_money_unconfirmed` (critical), `subjectKind` `platform`, key by platform, every 300 s: open while a *registered* platform's facts do not hold. Its text names the way out: a live check and a commit (HOWTO). It reads code, no table; the staff process asks `registeredAdsPlatforms()` and `moneyFactsHold()`, which `@erp/server` exports since TADRS05b.
- There is no switch for the rule.
- Tests set the facts with `setMoneyFactsForTests`.

## Done when

- every case of `claim.json` through the real claim, and of `PS/cases-facts/caps.json` (not confirmed, see TADRS02g: Meta's first, read back `2350`, to write `100.00`, facts open: it waits and no request is heard, also with a truly lower cap, with `confirmed` throwing and with it not filled); 5,000 waiting changes (rows planted) give one alert; the order of the locks is unchanged (TADS's test of it passes)
- **the watchdog's pause, the stop switch and `endPlan`, each through its real entry point** with `setMoneyFactsForTests(platform, false)`: every campaign reads back paused; a planted check that holds a pause turns this red
- KAD28 has two more faults, `facts_ignored` and `facts_hold_pause` (not confirmed, see TADRS02g: `cap_leaves_unconfirmed` too), and 100 histories in which the facts go away in the middle: 0 raising requests afterwards (not confirmed: 0 caps), 0 pauses held: `C start TADRS09 sample-KAD28 sample-KAD28-plant`
- KAD2 and KAD3 in full: `C start TADRS09 KAD2 KAD3` (long: TADS allows KAD2 45 minutes), recorded with this step's id; the gate asks for the runs and the readings (`C kpis TADRS09 KAD2 KAD3`)
- `C apart packages/server/test/advertising packages/server-admin/test/fleet tools/kpi/test/ads-bindings-histories.test.ts`, `C needs`, `C scope TADRS09` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `Diff:` (the diff of `checks.ts` and `deposit-job.ts`), `Seconds:`

## Out of scope

- The guard, the funds, the exposure; a second place where a change is judged.

## Review

By an agent that did not see the work: find a raise that passes with the facts gone (joined, read back, undone, approved by hand; for caps what TADRS02g confirmed), and anything lowering that is held.
