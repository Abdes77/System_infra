STATUS: APPROVED

Independent review of one frozen contract file, `docs/contracts/tenancy.md` (sha256 `46945d4e...`), at HEAD 525aa82635, by a reader who had no part in the code. The approval is for the contract text and for the clause and reason of its record lines. One thing outside the text still has to be put right before the pull request into `main`: finding 1.

## What was read

- `docs/contracts/tenancy.md` against 561b948cea and against a2562ec47d (main), word by word; its §1.2, §1.4, §1.5, §1.7, §3 and §10.
- `packages/db/migrations/platform/5997_closing_end.sql`, `5997_closing_end_idx.sql`, and the newest earlier bodies of what they replace: `billing_notices_take` (5991), `billing_end_follow` and `billing_end_wish_settled` (both 5995).
- Who writes the notes and the press: `packages/server-admin/src/lifecycle/closing.ts`, `packages/server/src/billing/closing.ts`, `packages/server/src/billing/cancel.ts`.
- `packages/db/test/platform/ended-closing.test.ts`, the frozen `client-role.test.ts` and the parts of `platform-api.test.ts` on notices, the changes of the isolation tests, the record lines, `docs/HOWTO.md`.

## 1. The row `billing_notices_claim`: true

- A diff of the bodies shows one change in `billing_notices_take`: the condition on an `ending` whose day is still to come. All else the row says is as 5991 left it.
- Tried in a database of my own (all platform migrations, dropped afterwards). No `ending` with the newest note `billing.closing_end`, with `cancel_at` as with `cancel_at_period_end`, also when another note of staff is newer, or when the customer pressed before a newer closing. It is claimed with no note, once settled, and after a press. `billing_notices_claim_region` does the same. An end that has come (`ending:<day>:open:<day>`) and `payment_failed` are not held back, as the row says by putting the exception only at the first key.
- A notice claimed before the closing is claimed again an hour later although a closing waits. The row says so: the condition stands with the notices that are inserted, not with those claimed again.
- Names, arguments, columns and rights of the two claim functions are unchanged.

New things the contract does not name:
- `platform_api.billing_end_pressed`, executable by `erp_client` and `erp_admin`. Its grant is in `packages/db/test/client-role.extras.json`, the place §1.2 gives for it. About a hundred functions, among them all of 5994 and the new ones of 5995, have no row in §3 either. No omission of this change.
- `tenant_billing.end_pressed_at`, `platform.billing_closing_waits` and the index: no grant to `erp_client` (tried: refused), described in `docs/ARCHITECTURE.md`. The row gives the rule itself, which is what a caller needs.
- `billing_end_follow` and `billing_end_wish_settled` have no row, and no row that exists describes what changed in them.

## 2. The joined text: whole

A three-way merge made by hand (base 07ecfa14fa, sides `c16e96c3...` and `1d5528df...`) has no conflict and equals the file byte for byte. Main's text (§1.4 and §2.5, the payments of invoices) and the track's (§1.3 and §3) are in different lines and speak of different tables; neither makes the other untrue.

## 3. What depends on it: compatible

No file under `packages/*/test/contract/` differs from either side, and none had to: the frozen test holds the signature, the rights and `INVALID_LIMIT` of this function, none of the kinds of notices. The clause is held by `packages/db/test/platform/ended-closing.test.ts` (waits, settled, pressed, already over). The isolation suite has the new function in its inputs and its verdicts; against 561b948cea nothing of it was loosened. `node tools/checks/frozen.mjs` passes.

## 4. The record lines

- `c16e96c3...` (`docs/DECISIONS.md:20724`): clause and reason true. Its review is finding 1.
- `46945d4e...` (`:21039`): true; the two hashes are those of the file at the parents of f0937c12f4.
- `1d5528df...` (`:21036`): main's own line; its two parents have their lines.
- `e34a7dce...` (`:20710`): true. Merging by hand gives the same file, main's part is exactly §1.4, §1.7 and §5.5, and `15fb0c21...` is a parent in main's line too, so this could not stay a merge line. (The line was changed in the commit after the merge, not in it; no matter.)

## Findings

1. **MEDIUM, not in the contract, open.** `docs/DECISIONS.md:20724` names `autobuild/reports/TUI26repairs18.review.md`. That report is `STATUS: OPEN`, was written on 561b948cea, before this clause, and does not name the contract. `node tools/checks/frozen.mjs --reviewed` fails on exactly this, and only this. The line has to name a review that read the clause; this report is one.
2. **LOW, wording** (`docs/contracts/tenancy.md:112`). "the newest of the workspace's notes A and B ... is the first" means the first named, but can be read as the first in time. "is `billing.closing_end`" would leave no doubt. Worth taking with the next change of the row, not a change of its own.
3. **LOW, a little wider than the code** (the same line). "unless its customer cancelled or took that back after it" holds for a press in the app, which alone calls `billing_end_pressed` (`packages/server/src/billing/cancel.ts:438`). A cancellation by another way, in Stripe's own portal if that allows it, is not noted, so the mail waits until the closing is settled. It is late then, not lost.

## Not checked

No test suite was run, as ordered. Not tried: a real or mocked Stripe, two calls at once, the cost of the query on a large log, and whether Stripe's portal is set to allow a cancellation. The rest of TUI26 was not reviewed: older rows of §3 (`workspace_end`, `billing_end_hold` and others) were checked for being whole after the join, not again against their code.
