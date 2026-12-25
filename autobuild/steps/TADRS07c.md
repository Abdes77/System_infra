# TADRS07c · [after TADS, TADM] KAD28: limits and funds hold with a real wire

Brief to be corrected from TADRS04.

## Outcome

TADS's proof KAD2 runs over a kit's wire: no history spends past a limit or the funds, and the planted mistakes of a binding are found.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1508 Q41.2205`; the row KAD28 of A3; `autobuild/specs/TADS/SPEC.md` Q41.1191 (`grep -n`)
- the merged `tools/kpi/ads-server.mjs` and its run file (how KAD2 makes a history, what it compares); `KB/kad26.mjs`, `KB/run/`, `PS/connect.ts`

## Owns

- `KB/kad28.mjs`, `KB/run/*.ts`, `tools/kpi/test/ads-bindings-histories.test.ts`, `PS/sample/**`
- `tools/kpi/ads-server.mjs` (an export, only when it is needed), `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Interfaces and what is settled

- KAD2's histories and invariants are used through what `tools/kpi/ads-server.mjs` exports. If it exports nothing of use, the smallest export is added there in this step and named in the report; its behaviour does not change, and TADS's own test of the tool stays green.
- 200 histories; 0 violations; raising changes allowed in at least 80 % and refused in at least 50 % of the histories, else the run says too little and fails. **The fee:** in a tenth of the histories the platform bills a fee and a tax on top; what is booked against the customer is the figures' amount and nothing more.
- Planted, each found: `raise_not_last`, `raise_in_create`, `unknown_budget_as_zero`, `answer_of_another`. `facts_ignored` and `facts_hold_pause` come with TADRS09; the tool names them as not there yet, and `--plant all` runs those that are.
- Time: as TADRS07b says.

## Done when

- `node tools/kpi/ads-bindings.mjs --platform sample --only KAD28 --gate` and `--plant all --gate` end with exit 0; lines and seconds in the report
- when `tools/kpi/ads-server.mjs` was touched: `node tools/kpi/ads-server.mjs --only KAD2 --gate` in full, once, by the builder, with nothing beside it
- `C quick tools/kpi/test PS/`, `C needs`, `C scope TADRS07c` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Seconds:`

## Out of scope

- The two faults of the money facts (TADRS09).
