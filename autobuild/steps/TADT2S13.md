# TADT2S13 · The money at TikTok with the real wire

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1582, Q41.1576, Q41.1512. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1582 Q41.1576 Q41.1512`.

## Outcome

TikTok's money runs through the real requests: what TADM decided about deposits holds when the real wire and TikTok's own way of answering stand
between it and the simulated Business Center.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.8 5.10 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/src/advertising/managed/{extras,door}.ts` and the deposit job (as merged); TADM's `packages/server/test/advertising/managed/sim/`
  (`startManagerSim`), its KAD22 in `tools/kpi/ads-managed.mjs` (the six timelines, the histories, the counts of Q41.1282)
- `packages/ads-wire-tiktok/src/transactions.ts` and its fixtures; the fixtures `packages/ads-wire-tiktok/test/fixtures/manager.*/`;
  `docs/research/advertising-managed-tiktok.md`
- `tools/kpi/ads-bindings/` (how a KPI registers), `packages/server/test/advertising/platforms/tiktok/{speaker,speaker-types,speaker-request}.ts`,
  `packages/server/test/advertising/platforms/tiktok/attacks/transfers.json`

## Owns

- `packages/server/test/advertising/platforms/tiktok/speaker-manager.ts`,
  `packages/server/test/advertising/platforms/tiktok/{speaker-manager,transfers,portfolio-account}.test.ts`, one line in
  `packages/server/test/advertising/platforms/tiktok/speaker.ts` (in `newParts()`; `PARTS` is made from it), added lines in
  `packages/server/test/advertising/platforms/tiktok/unheard.json`
- `tools/kpi/ads-bindings/kad22.mjs`, `tools/kpi/ads-bindings/kad22-run.ts`

## Do not change

- `managed/**`: its rules of money are not changed, and a history that breaks one is a finding, reported with its seed; `tools/kpi/ads-managed*.mjs`
  (imported, not copied)
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `managerParts`: hears and says the wire's four manager operations (`manager.createAccount`, `.findAccounts`, `.readBalance`, `.moveBalance`) and
  TADM's five extras (`managedExtras.listTransfers`, `.transferRoom`, `.closeAccount`, `.listTrades`, `.listLinkedIdentities`). Twin: `findAccounts`
  without a marker and `listAccounts` of a managed context. Same rules as TADT2S03a: no code of the wire, types only, strict reading, the fixture
  check.
- It speaks both sides of a transfer: `/bc/transfer/` `RECHARGE` in, `REFUND` back; the entry in the list from the account's side and, as a trait, a
  second entry of the same transfer from the BC's side; tax taken from the balance; 40050 and 40202; `failed_infos` with code 0.
  `listLinkedIdentities` shows every TikTok account linked to our BC, of all tenants.
- The cases go through TADM's `askManager` and its deposit job, never past them: in and back; `accountOf` answers the BC, `targetOf` the customer's
  account, equal to the row or nothing leaves; the answer lost before and after TikTok did it: **sent once**, found by `listTransfers`, never
  repeated, also after 30 minutes and although TikTok would know the `request_id`; 40050 and 40202 are doubt; a refusal with a certain answer moves
  nothing; a list 5 days late; below the smallest amount; above the largest back; inside the 3 hours; an account with a portfolio.
- **An account with a payment portfolio** (Q41.1576 point 5) spends without any deposit of ours: read before `open` and daily, also with `deposits.on`
  false; not opened; stopped when open; an unclear reading ends nothing. Proven, not built.
- attack-162 to attack-164 also swap the id in the built request of a **read** (`readBalance`, `transferRoom`, `listTransfers`); TADM's Q41.1211 asks
  for that refusal. They never ran against a door. When the merged door does not see the id in one of them, that is a finding about the door, for the
  chain session: the case stays as it is, `STATUS: BLOCKED` with the exact need.
- `transfersPassed` is false here too: the tests run in the local environment, where `targetOf` exists; one case runs as production and nothing
  leaves.
- **KAD22 with the real wire**: TADM's 200 histories and six timelines, its fault names `resend_lost`, `trust_balance`, `silence_is_proof`,
  `target_not_checked`. Registered in a file of its own (contract 5.10), only for `tiktok`; the seed is printed.

- **Tax** (`docs/research/advertising-wire-tiktok.md`, "Fees and taxes on top of a budget"): one case where TikTok takes 8 % tax from the balance by
  the day while `spend` stays without it. Expected: nothing is counted as spending of a stranger, no money without a row, and no deposit above the
  tenant's limit makes up for it. When TADM's merged rules answer it otherwise, name it under `For the chain session:`; do not change them. Contract 5.26: when the funds hold nothing back
  for tax and TADM and TADY have not settled who bears it: `STATUS: BLOCKED` with the exact need. The default of contract 5.26 (our cost, `absorbed`)
  counts as settled when TADY's merged code books it so.
- **Places** (contract 5.27): one managed history whose plan names Canada beside the United States: 0 creates, 0 starts, no deposit for it.
- Read `autobuild/archive/TADK/reports/TADKS19.md`, "Ready message", points 8, 12, 15, 19, 20, 21 and 24, before the cases are written.

## Done when

- `cases --step TADT2S13` passes: every case of `attacks/transfers.json`
- `speaker-manager.test.ts`: the fixture check over the nine operations; five broken speakers found (one side of a transfer missing, the wrong sign,
  tax left out, a wrong zone, another account's entry shown as ours)
- `transfers.test.ts` and `portfolio-account.test.ts` as above; per case the count of `/bc/transfer/` requests is exact
- `node tools/kpi/ads-bindings.mjs --platform tiktok --only KAD22 --gate`: 0 made twice, 0 more sent than paid in, 0 money without a row; `--plant all
  --gate`: each of the four found
- the same histories give the same counts with TADM's own simulated wire and with the real one
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/speaker-manager.test.ts packages/server/test/advertising/platforms/tiktok/transfers.test.ts
  packages/server/test/advertising/platforms/tiktok/portfolio-account.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S13`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD22`, `node autobuild/steps/tadt2-checks.mjs proof KAD22-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S13` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S13` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`, `KAD22:`

## Out of scope

- Changing when and how much money moves (TADM); the live transfer (18).

## Review

By an agent that did not see the work, on Opus at high effort. Follow one transfer whose answer is lost, from the row to its end, and count what
TikTok holds at each moment. Try to make the deposit job send twice. A reviewer does not run the full `pnpm verify` (contract section 1).
