# TADRS12b · [after TADS, TADM] The alert before a platform is full, and KAD48

Brief to be corrected from TADRS04.

## Outcome

Staff hear of a platform that fills up at 80 %, and one command proves the capacity rule: one place, one taker, nothing lost for good, nobody who runs is held.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.2213 Q41.2214`; B4 of `autobuild/SPEC.md` (`grep -n "^### B4"`)
- `packages/server-admin/src/fleet/ads-capacity-rules.ts`, its test; `CAP/{ask,settings,limit}.ts`; `KB/selftest.mjs`, `KB/kad29.mjs` (kills), `tools/kpi/ads-bindings-lib/`

## Owns

- `packages/server-admin/test/lifecycle/alert-rules.test.ts` (only the number of rules the fleet tick runs and the list in the comment above it, when this step adds a fleet rule)
- `packages/server-admin/src/fleet/ads-capacity-rules.ts`, `packages/server-admin/src/fleet/alert-rules.ts`, `packages/server-admin/src/fleet/locales/en.json`, `packages/server-admin/test/fleet/ads-capacity-rules.test.ts`, `packages/server-admin/test/fleet/alert-rules.test.ts`
- `KB/kad48.mjs`, `KB/run/*.ts`, `tools/kpi/test/ads-bindings-capacity.test.ts`
- `packages/server/src/index.ts` (one line), `docs/RUNBOOK.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json`

## Settled

- `ads_capacity_near` (warning, platform, every 300 s): live routes of kind `account` at 80 % of `accountLimit`, or live routes of kind `form` at 80 % of `forms`; params: platform, `what` (`accounts`, `forms`), the count, the limit. Forms are never blocked; the text says that leads come later. With `on: false` it still warns.
- **KAD48** (platform `none`), all rows of B4: 200 rounds of 50 callers at the last place, connections and managed requests mixed: exactly one gets it, 0 rounds above the limit; 5,000 live accounts, one call at most 20 ms (p95); a place renewed at a full and at a lowered limit always `taken`; 200 killed runs: 0 places lost for longer than the hold, 0 taken twice; a limit below what runs: 0 requests held, every pause leaves; `on: false` and `passes` with
  the next call. Two planted faults: a count without the lock, a renewal that asks the limit.
- The rounds run in parallel children with databases of their own; the 20 ms are read alone, after the children have ended: this is the one place that asserts them. Rounds and runs are the spec's and are not lowered.

## Done when

- `C start TADRS12b KAD48 KAD48-plant` ends with exit 0 for both; the reading is recorded with this step's id (`C kpis TADRS12b KAD48`); seconds in the report
- `ads-capacity-rules.test.ts`: one below, at and above 80 % for accounts and forms, managed and connected together; released and closed routes not counted; it resolves
- `C apart packages/server-admin/test/fleet tools/kpi/test/ads-bindings-capacity.test.ts tools/kpi/test/ads-bindings.test.ts CT/`, `C needs`, `C scope TADRS12b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`, `KAD48:` (each row with its number), `Seconds:`

## Out of scope

- Raising a limit or a pace. TADO's daily limit of a platform.
