# Spec of track TFIN7: links to outside accounting systems

Part 53 (`docs/design/part-53.md`; read D24, section 3 (TFIN7), 4.0, 4.10 and 5). A company that keeps its books elsewhere gets each journal entry of our ledger there exactly once, after a test posting that agrees. Needs: T18A, TBUY6 (the stop). **Built and off**: whether this link falls under the owner's pause of exports is question C53-6; until it is answered the keys are switched on for nobody. Migrations 5375 to 5384. Feature keys `accounting.links`, `connectors.fortnox`, `connectors.visma_eaccounting`. Branch `claude/final-build-tfin7`.

It is named in the owner's plan of 23 December 2026 (B 12.08, 12.09) and uses no code of the paused export (question C16).

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Posted journal entries: `rt_ledger_entry`, `rt_ledger_line` with account, debit, credit, tax code (T18L); every automatic posting comes from T18A with one entry per source. Entries never change; a correction is a new entry.
- Connections: `defineConnector`, OAuth in `packages/server/src/connectors/oauth/` with platform clients `OAUTH_<VENDOR>_CLIENT_ID/SECRET`, token refresh under a lease, `callConnector` (body at most 5 MB). A connector where the tenant types which account of the vendor is used must not use the platform's client (`docs/DECISIONS.md`, 3302).
- SIE files for every other Swedish system: T18S.
- The check on `tenant.connector_calls.source`; migration 5379 re-creates it with the full list of `tools/checks/connector-call-sources.mjs`, value `module`.

## Reuse

The ledger, connections, OAuth, outbox. Looked at on npm: `fortnox` 1.1.4 and `fortnox-wrapper` 0.2.4 (MIT, last changed 2022), `@waltermedia/fortnox-client` 0.15.2 (MIT, 2026, young): each brings its own HTTP and token handling, which our gate for outgoing calls and sealed secrets replace. Four calls per system are written.

## Requirements

- **Q53.160 A link** per legal entity: connection, start day, voucher series, account map; states `testing`, `active`, `paused`.
- **Q53.161 The account map.** `accounting.map.propose` matches by equal number and marks closed or missing accounts; a person confirms. A changed account of an active link is used for later entries only.
- **Q53.162 Test before switching on** (12.08). `accounting.links.test` sends one voucher of 1.00 and its reverse, reads both back, compares day, accounts and sums, and stores `tested_hash` over the map and settings. `.activate` refuses without a passed test of exactly this map (`test_needed`).
- **Q53.163 The test leaves nothing**: both vouchers stand outside and cancel each other; both are named in the result.
- **Q53.164 What is sent**: every posted entry with a day on or after the start day, in the order of posting, with day, our reference, the document's number and lines per external account. A customer's name is sent only when the admin switched `sendNames` on (off). Entries before the start day are never sent. Settings decide which entry kinds are left out; what is left out is listed.
- **Q53.165 Exactly once** (12.09). One row per link and entry; `sending` is committed before the call. After a lost answer: `unknown`, then `findByRef` not earlier than 60 seconds later and once more 5 minutes after that (once for an adapter with `findIsImmediate`), then again only if both found nothing. Test with a stand-in that loses an answer and whose search shows a voucher 90 seconds late: one voucher outside, not two; with the waits taken out the test finds two. A system that cannot search leaves it to a person.
- **Q53.172 A second link** of a legal entity cannot start on or before the last day an earlier link of it sent (`start_before_last_sent`); with the same outside company `findByRef` is asked before every first sending. A test switches the system twice: no entry stands outside twice.
- **Q53.166 Blocked and replayed** (12.09). Reasons and `accounting.postings.replay` as in design 4.10; correcting the map and replaying a hundred entries sends each once. `accounting.postings.settle` closes one by hand with the outside number.
- **Q53.167 Comparison.** The adapter gives `balances(month)` where the system can (`canReadBalances`). `accounting.links.compare` `{ month }`: sums per account on both sides, differences named; else `not_supported`, and `accounting.postings.check` `{ month }` asks for each voucher by its reference.
- **Q53.168 Changed outside.** A voucher somebody changed or deleted in the other system is found by the comparison, or by the check per voucher, and reported, never repaired by itself.
- **Q53.169 Fortnox and Visma eAccounting**, against recorded answers. The step reads the official pages for vouchers, series, search, sums per account, limits per minute and closed periods, and records what they say; `canFindByRef` and `canReadBalances` are set from that.
- **Q53.170 Limits.** The adapter names its limit per minute; the job stays under it and waits as told by the system.
- **Q53.171 Who may**: admin for links and maps; `post` on the ledger entry type for replay; the lists, the comparison and the check per voucher need reading of journal entries **and** lines, because they show accounts and sums (attack case 6). Stop for all: `accounting`, and `supplier.<key>`.
- **Q53.173 Screens.** Link: connect, propose and confirm the account map, test with its result, switch on, pause. Vouchers: blocked with reasons, replay some or all, settle by hand, month against month with differences. Both are tabs of one route of Settings, `/settings/accounting-links`, beside the ledger and the SIE file.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `accounting.send` waits: nothing is sent to the outside system while the account is not open; the rows stay `waiting` and go out in order afterwards. Test: the account goes `restricted`, then `shut`, then open again; three entries posted before `restricted` are sent once each after the account is open, none meanwhile.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN7 10,000 entries with kills and lost answers at each point | one voucher per entry, sums per account equal | `pnpm test packages/server/test/accounting-links/once.test.ts` |
| Entry posted to sent | at most 5 min at p95 with a working system | the same |
| Sweep over 5,000 tenants, 50 with a link | under 60 s, no query over 50 ms | `pnpm kpi:sale-money --scale` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off.

## Independent review

S12, on Opus at high effort: no money moves, no right changes; it looks for a second voucher, a wrong legal entity and secrets in logs.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `accountingLinks`, with a `- CONTRACT` line.

## Out of scope

Reading entries, customers or invoices from the other system; sending invoices to it (Fortnox can take them, but would post them again by its own rules); an export for Visma Control (its users take our SIE file, T18S); attachments; payroll; QuickBooks, Xero and others (one later step each); tax returns.

## Decisions taken by default

- Our ledger is the source; the other system is a copy.
- Vouchers are sent one per entry, not one per day, so that a difference can be found.
- The order of sending follows posting; one blocked entry does not hold up the others.
- `tools/kpi/sale-money.mjs` is written here if no other track has.

## What this track uses of part 48

Nothing: its screens are a route of Settings and need no module (design D30). No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Link: connect, map, test, switch on | `accounting.links.*`, `accounting.map.*` | S10 |
| Vouchers sent, blocked, compared | `accounting.postings.*`, `accounting.links.compare` | S11 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03; S04; S05; S06; S07; S08; S09; S10; S11; S12; S13.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN7S01 | Tables and keys | build | 5375 to 5377, 5379, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.160 |
| TFIN7S02 | Interface and stand-in | build | `AccountingAdapter`, a stand-in with closed periods, limits, lost answers, and with and without `balances`. `pnpm test packages/server/test/accounting-links`; the stand-in can lose an answer and find a voucher only 30 or 90 seconds after it took it | sonnet, medium | opus, high | Q53.165, Q53.170 |
| TFIN7S03 | Links and maps | build | Procedures, proposals. The same suite | sonnet, medium | opus, high | Q53.160, Q53.161, Q53.171 |
| TFIN7S04 | Sending once | build | The job, the states, KFN7. `once.test.ts`; the account rule | opus, high | opus, high | Q53.164, Q53.165, Q53.170, Q53.172 |
| TFIN7S05 | The test before switching on | build | Q53.162, Q53.163. The same suite | opus, high | opus, high | Q53.162, Q53.163 |
| TFIN7S06 | Blocked, replay, settle | build | Q53.166. The same suite | opus, high | opus, high | Q53.166 |
| TFIN7S07 | Comparison | build | Q53.167, Q53.168. The same suite | sonnet, medium | opus, high | Q53.167, Q53.168 |
| TFIN7S08 | Fortnox | build | Connector with OAuth and adapter, recorded answers. `pnpm test packages/server/test/connectors packages/server/test/accounting-links` | opus, high | opus, high | Q53.169 |
| TFIN7S09 | Visma eAccounting | build | The same for the second system | sonnet, medium | opus, high | Q53.169 |
| TFIN7S10 | Screen: the link | build | Block `accounting.link` on the route `/settings/accounting-links`, hook member `accountingLinks`. One path in `e2e/accounting-links.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.173, Q53.161, Q53.162 |
| TFIN7S11 | Screen: vouchers | build | Block `accounting.postings`, second tab of the route. Component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q53.173, Q53.166, Q53.167 |
| TFIN7S12 | Independent review | review | A second voucher, a wrong entity, secrets. `node tools/checks/findings.mjs --closed TFIN7S12` | opus, high | opus, high | all |
| TFIN7S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add an accounting system"), `docs/RUNBOOK.md` (blocked entries) | sonnet, medium | sonnet, medium | all |
