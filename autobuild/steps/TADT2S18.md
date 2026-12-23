# TADT2S18 · The live check of a transfer

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1583, Q41.1582. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1583 Q41.1582`.

## Outcome

Staff can try one real transfer of the smallest amount, once in and once back, with a command that cannot send twice, cannot send to a customer and
never forgets that money is out.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 7` (the contract file: short names, gate, rules, what the plan settled)
- `tools/ads/live-tiktok.mjs`, `tools/ads/live-tiktok.ts` (TADT2S17); `packages/server/src/advertising/platforms/tiktok/start.ts`;
  `packages/server/test/advertising/platforms/tiktok/speaker-manager.ts`; `packages/ads-wire-tiktok/src/transactions.ts`; the marker's form in TADM
  (12 characters of `a-z2-7`)

## Owns

- `tools/ads/live-tiktok.mjs`, `tools/ads/live-tiktok.ts`, `tools/ads/live-tiktok-transfer.ts`
- `tools/test/ads-live-tiktok-transfer.test.ts`

## Do not change

- `transfersPassed` (a commit after the live check, never a step); the frame's closed list: the two flags are its named entries
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `--transfer <amount>` with `--send`: the only live command that moves money. Staff run it, never a step. It needs the sign-in of our Business
  Center.
- **Before it sends**, each a refusal of its own: a portfolio; TikTok names no smallest amount (`smallest_unknown`); below it; **above two times the
  smallest amount**; `targetOf` of the built request is not `--account`; our BC does not hold that account; the account's name ends with a marker of
  our form in brackets, as customers' accounts have; the list of the last 35 days shows money in that has not come back, or cannot be read to its end;
  the amount typed again differs.
- **It writes a file before it sends**, outside the repository, mode 0600, its path printed: `{ account, amount, direction, request_id, sentAt }`. If
  it cannot be written, nothing is sent. While it is open every command with `--send` refuses, for any account; only the looking one runs. It closes
  when the transfer is found, or by `--settle` with the amount typed.
- It sends **once, never again**, then looks at list and balance every 15 seconds for 10 minutes. Nothing found: it prints the command that only looks
  and ends with exit 2.
- It prints what arrived, what the BC paid with tax, and "`<amount>` must come back; not before `<time + 3 hours>`, and only if nothing was spent",
  with the second command.
- `--transfer-back <amount> --send`: the same checks but that of money still out, which it needs; not above TikTok's largest amount back; once; looks
  the same way. `transfer_back` is `confirmed` only when both balances show it and the full amount is there.
- Both refuse to run with each other or with any other point. In tests the clock and the typing are given; nothing waits really.

## Done when

- `ads-live-tiktok-transfer.test.ts`, against the speaker: each refusal alone; the answer lost in both directions: one request each; a kill before the
  send and after it: the next run does not send; each command while the file is open; a file that cannot be written; `--settle` with another amount; a
  customer's account; money in that is still out
- over 500 generated orders of kill, lost answer and repeated command: never two requests to `/bc/transfer/` for one file
- the first command of TADT2S17 still cannot move money
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests tools/test/ads-live-tiktok-transfer.test.ts
  tools/test/ads-live-tiktok.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S18` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S18` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- Running it (staff, TADT2-2); setting the lock to true.

## Review

By an agent that did not see the work, on Opus at high effort. You are tired staff at night with two terminals. Try to send twice, or to the wrong
account. A reviewer does not run the full `pnpm verify` (contract section 1).
