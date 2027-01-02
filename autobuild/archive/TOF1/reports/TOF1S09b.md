STATUS: DONE

# TOF1S09b · Going on with the next offer, on the server

What a customer gains: whoever pays for a workspace can go on with the offer staff named as the next one, while the present one runs and in the read-only time after it. Everything in the workspace stays. When more people are in it than that offer allows, they are told both numbers, and whoever manages members can make room first, also in a read-only or shut workspace. The mails before the end name the next offer.

Base: `bf31f46664`, the join of TOF1S09a (`c2665449e9`), TOF1S09ab (`f7e0b69e2f`) and TOF2S09 (`ae5701d13f`); TOF1's head `d9fdc297ec` (S09ab reviewed, main `a068347301`) was joined after the first look of the review (`7463337253`), and `f1b68f7d48` after the second.

## What this step added

- **Migration `platform/4203_next_offer.sql`** (additive): `tenant_next_offer`, the offer `tenant_take_offer` would give a company now, by the same rules in the same order; `tenant_offer_change`, how it came to its present one, for the audit row; `tenant_present_offer`, what the offer in force is called. `tenant_take_offer` needed no repair and is unchanged.
- **`billing.takeOffer`** (`billing/take-offer.ts`): the lock of the seats, the count of members and open invitations, `tenant_take_offer`, then the number that holds; one transaction on one connection. With more people than that number nothing stands.
- **One number under one lock:** whoever invites or joins reads the number again while holding the lock (`auth/seats.ts`, `seatsInForce(tenantId, on)`).
- **`billing.status.nextOffer`** and the sentence in two mails, each for the billing user alone; **`billing.status.offer`**, the offer in force, for every member: TOF1S09c has to say "You are on <title>", and no answer told it (`billing/next-offer.ts`, `jobs/billing-notice.ts`).
- **`members.remove` and `members.revokeInvitation`** are lock-exempt. Nothing else of them changed.
- **The feature `billing.offers`**, off; no seed and no plan has it.

NOT FROM BLOCKS: none. No screen is in this step.

Existing code: none was searched for; offers, seats and the audit row are this platform's own.

## Runs

**The gate**, whole, on the pushed commit `9a61901f956ae84a463541542cf3fa1fc6b000ad`; every part exit 0. After it only `autobuild/reports` changed (`git diff --name-only 9a61901f95`), and `main` was not merged in between (order 1454).

| Part | Test files | Tests |
|---|---|---|
| `tof1-gate.mjs 1/6` | 351 passed, 7 skipped (358) | 9444 passed, 23 skipped (9467) |
| `tof1-gate.mjs 2/6` | 358 passed, 7 skipped (365) | 9015 passed, 14 skipped (9029) |
| `tof1-gate.mjs 3/6` | 359 passed, 5 skipped (364) | 9536 passed, 6 skipped (9542) |
| `tof1-gate.mjs 4/6` | 358 passed, 7 skipped (365) | 9195 passed, 12 skipped (9207) |
| `tof1-gate.mjs 5/6` | 358 passed, 8 skipped (366) | 11712 passed, 16 skipped (11728) |
| `tof1-gate.mjs 6/6` | 360 passed, 6 skipped (366) | 8202 passed, 9 skipped (8211) |
| `pnpm test packages/jobs/ packages/config/ packages/permissions/ packages/runtime/ apps/ tools/seed/` | 621 passed, 1 skipped (622) | 37551 passed, 3 skipped (37554) |

An earlier gate was stopped before its end, because the review asked for changes to the code; nothing of it is counted here.

- **Typecheck, lint and the checks** (`node tools/verify.mjs --only typecheck`, `lint`, `check`): exit 0 each, run again after the gate with the reports as they are now.
- **On the way:** the sets for offers, seats, billing, members and sign-in, 82 files with 2,619 tests, after the repairs of the first look; the offers and the start values, 92 tests, after those of the second. The gate holds all of them.

## Done when

1. **`take-offer.test.ts`:** from a running and from an ended offer; plan, offer, no end and one use; the numbers hold at once, in a server that had kept the old ones; every record is read and deleted, those of another kind too. Exported: the offer of the test leaves the export out, and that the other kinds are exported on an offer with chosen kinds is held by `offers/kinds.test.ts`.
2. **Each refusal leaves every row as it was;** twice in a row and ten at once: one use, one audit row, the same answers. The feature comes from the plan the company leaves, as staff set it up. An audit row that was not written is written by the next call, or when the billing user's page asks for the status.
3. **Beside an invitation and a joining, and beside a payment, 20 rounds each:** never more people than the number that holds, never an offer in force beside a subscription. Two more cases force the order (asked before the offer, a place after it); with the number read before the lock, as it was, both are red.
4. **Who cannot call it:** a member, an administrator who does not pay, a support session, somebody not signed in, each refused, and nothing moved; without the feature the answer is "not found". An API key reaches only what is in the public API, and this is not; the assistant has it as `never`.
5. **`remove-members.test.ts`:** in a read-only and a shut workspace with the right; refused without it and for oneself; `last_admin` is decided under the lock of the roles, which knows no stage (`members-delegation.test.ts`). In a closed workspace: not found, as `billing.status` there. Afterwards `takeOffer` succeeds in the read-only workspace, also when only an open invitation was too many; in a shut one it is refused.
6. **What a read-only workspace keeps:** the same features as before; going on works under a policy that leaves it few.
7. **`next-offer.test.ts`:** present and absent as said; the mails with it, and without it letter for letter as before. `packages/db/test/platform/next-offer.test.ts` asks both functions in every case.

## Tests of before that changed, and why

- `packages/db/test/platform/offer-state.test.ts` (TOF1S09a): cut in two. Six of its small cases went over 5 seconds beside other files. They waited for no lock: the first case writes and rolls back 11,520 companies, whose dead rows stay in the tables until a vacuum, and every later case of the file read past them (0.1 s alone, up to 2.2 s after it with nothing else running). The comparisons over all combinations now have a file and a database of their own, `offer-state-all.test.ts`, in a part for each kind of offer and each end of a trial, about 1 s each; the same combinations and the same expectations. No limit was raised: these cases had 120 and 60 s, and have the usual 5 now.
- `packages/api-contract/test/contract.test.ts`, `isolation/client-functions.test.ts`, `write-path/exports.test.ts`, `client-role.extras.json`: the lists, each with the new entry.
- `isolation/billing.test.ts`: `billing.takeOffer` among the procedures of the billing user.
- Added to: `isolation/platform-api.test.ts`, `connection-failure.test.ts`, the isolation inputs.

## Found by the tests of before

When the connection to the database was lost while somebody without a number of users joined, the answer had become 500 in place of 503 ("try again"), because that row is now always written in a transaction (`sso/entry.test.ts`, three cases). Repaired in `auth/adapter-functions.ts`: that transaction is one write, and when the connection goes before its commit begins nothing of it stands, so the error is again one after which one may try again (`markUndone`, `@erp/db`). The same now holds where there is a number, which answered 500 before.

Whole run: owed until TOF1S09c

Deploy: run `pnpm db:migrate` before the new servers: one migration, 4203, three new functions. Then `pnpm seed:platform`, which makes the key `billing.offers` known to the database; it gives it to no plan and no customer. Finish the release before staff give `billing.offers` to a plan or a customer. No new variable, no start-up check. Goes into `main` together with TOF1S09a and TOF1S09ab.

For TOF1S09c: the contract is `offer` and `nextOffer` of `billing.status`, `billing.takeOffer` and `BILLING_TAKE_OFFER_REFUSALS`. The customer's audit log has no words for the action `billing.offer` yet: one line in `AUDIT_ACTIONS` (`apps/client/src/views/access/audit-words.ts`) and one text. An offer can lack a title. What a plan would cost after the next offer is not told: `toPay` is about the present plan.

## Deviations

- `packages/server/src/auth/{instance,members,types}.ts`, `sso/membership.ts` and `billing/{index,store,open-checkout}.ts` are not under "Owns"; the number under the lock and the question about a payment need them.
- `billing.takeOffer` names the feature `core` and asks for `billing.offers` in its handler; the brief has it on the procedure (`docs/DECISIONS.md` says why).
- `billing.status.offer` and `tenant_present_offer` are not in the brief; TOF1S09c needs them and may not change the server.
- `tenant_offer_change` is a second read the brief does not name. The audit row that is written later needs the offer from before, which nothing else told.
- The people are compared after `tenant_take_offer` wrote, in the same transaction, not before: so the number is the one everybody reads, and there is no second way to work it out.

## Not done

- The whole `pnpm verify` and the whole run on GitHub were not run here; the run on GitHub is owed until TOF1S09c (above).
- No browser test: this step has no screen. TOF1S09c has it.
- The races are run in pairs (an invitation, a joining, a payment, each beside the offer), not all at once over a long time.
- Left from the review, each with its reason in `TOF1S09b.review.md`: an open invitation can for a moment be one too many, and then cannot be accepted; a mail tried again after staff changed the next offer is refused by the mail service, as the first is out; without an answer of the payment service a company that once opened a payment page gets an error and nothing is written; for at most 30 seconds another server can tell the name of the offer before.

## Closing block

- New: 4203; `NextOffer`, `OfferChange`, `tenant_next_offer`, `tenant_offer_change` (`@erp/db`); `billing.takeOffer`, `billing.status.{offer,nextOffer}`, `BILLING_TAKE_OFFER_REFUSALS`; `billing.offers`; `lockSeats`.
- Changed meaning: `seatLimit` of the sign-in instance and `seatsInForce` take an open transaction; `requireSeat` always answers what was asked, with infinity where there is no number.
- For the last reviewer: `take-offer.ts` first, then `limitMembers` in `auth/seats.ts`.
