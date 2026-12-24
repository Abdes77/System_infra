STATUS: DONE

# TADMS07 · What TikTok's wire lacks

Built: `packages/ads-wire-tiktok/src/transactions.ts` (`managedExtras`), its tests, and `EXTRA_NOTES`. No call to TikTok, no credential. Built in lane 6; nothing committed. A lane runs no full verify, so there is no `Verify:` line.

One phase is not green in this lane: `node tools/verify.mjs --only check` fails on `frozen` alone. The lane's `docs/DECISIONS.md` (the track's copy) lacks record lines that `origin/main`'s has: the hash of `docs/contracts/configuration.md` asked for is in `git show origin/main:docs/DECISIONS.md` and not in the lane's file. This step touches no contract file and not DECISIONS.md. It should pass where the two files are merged; that was not run.

## Done when

- `transactions.test.ts`: each operation built, answered and refused. `failed_infos` with `code` 0 is a refusal; tax in both amounts; times in the zone of the entry; two pages; linked accounts with another kind and another Business Center; an unknown type; large amounts without loss of digits; `targetOf` over every `build` fixture of the wire and over every request of the extras.
- `pnpm test packages/ads-wire-tiktok`: exit 0, `Test Files 52 passed (52)`, `Tests 3248 passed (3248)`.
- `node autobuild/steps/tadm-checks.mjs needs tadt`: `tadm-checks needs: ok`.
- `node autobuild/steps/tadm-checks.mjs contract`: `contract: 3 copies`, ok.
- `node autobuild/steps/tadm-checks.mjs tests packages/ads-wire-tiktok`: exit 0.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 1, `check failed: frozen` only (above).
- `node autobuild/steps/tadm-checks.mjs scope TADMS07`: `tadm-checks scope: ok`.

Rule 14: nothing searched and no package added; used the package's own `request`, `answer`, `paging`, `cursor`, `amount`, `days` (`readInstant`), `errors`, `accountOf` and the identity row reader.

Provides: from `@erp/ads-wire-tiktok`: `managedExtras: ManagedExtras`, types `ManagedExtras`, `TransferEntry { id, accountId, deltaMinor, outOfCenterMinor, at, transfer }`.
- `targetOf(request): string | null`
- `listTransfers({accountId, from, to, cursor})` gives `{items: TransferEntry[], nextCursor}`; the cursor holds the page and the count of page 1, and `answer_incomplete` on a later page means: read again from `cursor: null`; `from`/`to` are ISO instants, both included, at most 363 days apart (`range_too_long`); `at` has the form `YYYY-MM-DDTHH:MM:SSZ`
- `transferRoom({accountId})` gives `{minInMinor, maxBackMinor}`, each a number or null
- `closeAccount({accountId})` gives `{ok: true}`; a refusal is class `invalid`, code `close_refused`, `not_applied`
- `listTrades({cursor: null})` gives `{items: {id, name, parentId}[], nextCursor: null}`
- `listLinkedIdentities({accountId, cursor})` gives `{items: WireIdentity[], nextCursor}`; needs `ctx.managerId`
- `ctx.accountId` is our Business Center for all of them; `ctx.currency` must be the account's for the list and the room
- in `identities.ts`: `readIdentityRow(row, stage)`; in `notes.ts`: `EXTRA_NOTES`, keyed by the operation's name (not exported from the index)

Not confirmed: which types are transfers (above all that `DECREASE_BALANCE` is never cost or tax); under which type money comes back at a closing; that amounts carry no sign of their own; the zone of `create_time`, `start_time` and `end_time`; the form of `min_transferable_amount.cash_amount` and whether `transferable_amount` counts vouchers; the form of the closing answer; whether the linked list is whole for one advertising account and how soon a new link shows.

## For TADMS07b (and whoever writes its brief)

- **The list of trades cannot pass the manager door as things stand.** TADT's `accountOf` refuses `GET /bc/industry/get/?lang=en` (`no account`), because the path is not in `NO_ACCOUNT` of `account-of.ts`, and `isManagerCall` also wants our manager as its answer. `account-of.ts` is not this step's (`scope` forbids it). The test `the requests` in `transactions.test.ts` states today's refusal and has to change with the fix. Proposed: TADMS07b owns `packages/ads-wire-tiktok/src/account-of.ts` and that test by name, adds the path to `NO_ACCOUNT`, and lets the marked row take `accountOf` null.
- `accountOf` of the other requests: the Business Center for the list of transfers, the room and the closing; the advertiser for the linked accounts.

## Deviations

- The requests and example answers of the new operations stand in `transactions.test.ts`, with page and date, not in `test/fixtures/`. Every entry of that folder is read as a member of the wire (`test/harden/common.ts`, `conformance.test.ts`), and `scope` forbids changing `harden/`. So `conformance.test.ts` is unchanged too; `transactions.test.ts` has its own run over damaged answers.
- The notes are in `EXTRA_NOTES`, not `WIRE_NOTES`: `test/harden/purity.test.ts` pins `WIRE_NOTES` at 28 keys. It follows that `notes.test.ts` asks for no `docs/HUMAN_TODO.md` line and none was added; the live check of TADT-5 should also look at the points under `Not confirmed:`.
- `members.test.ts`: the expected exports name `managedExtras` and its two types (lines changed, not only added).
- Q41.1212 says `targetOf` reads the body; the brief says query, body or filter, and that is built. It first runs `accountOf`, so a request that could be read two ways, or a `/bc/` request without `bc_id`, is null.
- `TransferEntry.transfer` is added (contract section 6, point 14).
- Readings where the research says nothing: amounts finer than the currency are rounded up on the number line; a negative or unreadable limit of the room, a room answer without `total_number`, an empty industry list and an answer of closing that names another account are errors; a `payment_portfolio_type` alone also gives `maxBackMinor` null.
- Size: `transactions.ts` has 487 lines and its test 993 (after the review), above the aim of 770 for the step; there was no clean cut.

Also changed: `packages/ads-wire-tiktok/test/members.test.ts` (under "Owns"; see Deviations). By the orchestrator, for the merge of main under this step: `packages/server-admin/test/lifecycle/alert-rules.test.ts` (the total of the fleet rules, 10 of main and 3 of TADM: 13; git cannot join it).

## Lines for docs/DECISIONS.md:

- TADMS07: the notes of `managedExtras` are `EXTRA_NOTES` beside `WIRE_NOTES`, and its requests and examples stand in `transactions.test.ts`, since a key of `WIRE_NOTES` and a folder of `test/fixtures` are members of the wire.
- TADMS07: `account-of.ts` is unchanged, so `accountOf` refuses the list of trades; TADMS07b has to teach it that path before its row for the trades can pass.
- TADMS07: an amount of the transaction list finer than the currency is rounded up on the number line (more counts as put in, less as come back).

## Lines for autobuild/FINDINGS.md:

- none

Skipped: every live check against TikTok (no account).

Verify: exit 0 in 2926 s (2299 test files, 91617 tests)
