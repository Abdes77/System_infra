# TADRS08b · [after TADS, TADM] KAD30 and KAD31: how many tenants our pace carries, and what a binding costs at the start

Brief to be corrected from TADRS04.

## Outcome

The tool counts the requests of one account in seven simulated days and works out how many tenants a platform's pace carries, with and without lead forms; and it measures what loading a binding costs.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1514 Q41.1516 Q41.2205`; the rows KAD30 and KAD31 of A3
- `packages/server/src/advertising/transport/pacing.ts` lines 20 to 50; `CAP/{defaults,limit}.ts`; `KB/kad28.mjs`, `KB/run/`

## Owns

- `KB/kad30.mjs`, `KB/kad31.mjs`, `KB/run/*.ts`, `tools/kpi/test/ads-bindings-size.test.ts`, `PS/sample/**`

## Interfaces and what is settled

- **KAD30**: one account, seven days of the set clock: three campaigns with two ad groups of three ads each (one ad group where the kernel allows no more), 20 keywords where the platform has them, one change a day. It prints the requests for each account and day by kind (`changes`, `structure`, `figures`, `leads`, `results`), and:
  `tenants = floor(pace × 86,400 × 4/5 × 1/2 / requests of reading a day)`, the half that is kept for changes, leads and results named beside it; the same with lead forms polled every `pollMinutes`; and a daily limit of the platform apart, where `CAPACITY_DEFAULTS` has one. Each factor is a named constant with its reason.
  `cost` of a step counts as that many requests.
- Pass: at least 1,000. Below 5,000 the detail says which higher limit to ask for. The line ends with the row a binding writes into `CAP/defaults.ts`.
- **KAD31**: the server is started with and without the entry, 20 times each, in turn; median of the difference at most 50 ms, memory after a forced collection at most 20 MB. `alone: true`.
- The sample's numbers prove the tool; they say nothing about a platform, and the output says so.

## Done when

- `C start TADRS08b sample-KAD30 sample-KAD31` ends with exit 0 for both; a planted reader that asks one object at a time is below 1,000 and fails; one that loads 30 MB fails KAD31
- the arithmetic of `tenants` is checked in the test against two sums worked out by hand in the test's comment
- `C quick tools/kpi/test/ads-bindings-size.test.ts tools/kpi/test/ads-bindings.test.ts PS/`, `C needs`, `C scope TADRS08b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- Changing a default in `CAP/defaults.ts` (each binding's closing step).
