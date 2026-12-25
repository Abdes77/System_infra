# TADRS07c · [after TADS, TADM] KAD28: limits and funds hold with a real wire

Brief to be corrected from TADRS04.

## Outcome

TADS's proof KAD2 runs over a kit's wire: no history spends past a limit or the funds, and the planted mistakes of a binding are found.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1508 Q41.2205`; the row KAD28 of A3; `autobuild/specs/TADS/SPEC.md` Q41.1191 (`grep -n`)
- the merged `tools/kpi/ads-server.mjs` and its run file (how KAD2 makes a history, what it compares; planned: `tools/kpi/ads-server-run.ts` exports a history, its invariants and the crash points); `KB/kad26.mjs`, `KB/run/`, `PS/connect.ts`

## Owns

- `KB/kad28.mjs`, `KB/run/*.ts`, `tools/kpi/test/ads-bindings-histories.test.ts`, `PS/sample/**`
- `tools/kpi/ads-server.mjs` (an export, only when it is needed), `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Interfaces and what is settled

- KAD2's histories and invariants are used through what `tools/kpi/ads-server.mjs` exports. If it exports nothing of use, the smallest export is added there in this step and named in the report; its behaviour does not change, and TADS's own test of the tool stays green.
- 200 histories; 0 violations; raising changes allowed in at least 80 % and refused in at least 50 % of the histories, else the run says too little and fails. **The fee:** in a tenth of the histories the platform bills a fee and a tax on top; what is booked against the customer is the figures' amount and nothing more.
- Planted, each found: `raise_not_last`, `raise_in_create`, `unknown_budget_as_zero`, `answer_of_another` and `group_abroad_ignored` (a managed campaign with a group abroad is started). **Not confirmed, see TADRS02g:** `cap_from_live_counter` (at a kit with `capCounter`: more leaves than was received). `facts_ignored`, `facts_hold_pause` and, not confirmed either, `cap_leaves_unconfirmed` come with TADRS09; the tool names them as not there yet, and `--plant all` runs those that are.
- Time: as TADRS07b says.

## Done when

- `C start TADRS07c sample-KAD28 sample-KAD28-plant` ends with exit 0 for both; lines and seconds in the report
- when `tools/kpi/ads-server.mjs` was touched: KAD2 in full, once, by the builder: `C start TADRS07c KAD2`, recorded with this step's id
- `C apart tools/kpi/test PS/`, `C needs`, `C scope TADRS07c` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Seconds:`

## Out of scope

- The faults of the money facts (TADRS09).
