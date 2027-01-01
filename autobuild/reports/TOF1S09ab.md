STATUS: DONE

# TOF1S09ab · An offer without an end, with its amounts and kinds

What a customer gains: staff can now save and publish an offer without an end, and one for some kinds of record. Whoever signs up on it has exactly the amounts and kinds they were shown, from the first use on. Once they pay, every kind is there, also on the pages that colleagues have open.

## What this step added

- **`me.get` carries `kindsKey`** (`packages/api-contract/src/contract/me.ts`, optional): the kinds the offer allows, sorted and joined by a space, absent when all are allowed. `accessFor` (`packages/server/src/context.ts`) reads the kinds once, makes the access policy and this text of that one reading, and `buildMe` hands the text on. So it costs no reading and never says anything else than the policy of the same request.
- **An open page follows it** (`useConfigFollows`, `apps/client/src/views/shell.tsx`): it reads the configuration anew when the text changes, a text becoming none included, and once for several changes in one answer. After other kinds it is read once more 35 s later, because the first answer may come from a server process that still holds the kinds of before. An open page follows within about 2 minutes, with the change feed within about 6.5, because it then asks `me` every 5 minutes.
- **`trials.offers.save` takes no end and chosen kinds.** Both refusals `not_yet` are gone, with their texts and the remarks in the contract. `required`, `no_export`, `out_of_range` and the other refusals stay.
- **An offer with a card never allows more users than the fewest seats its plan sells** (`card_seats`, at the field of the number of users), at save, at publish, when an earlier version is offered again and when an ended offer is made active (`seats.md`). The export of an offer without an end is asked for at the same places (`planIssues`).
- **The cases of the small plan run twice**, on a trial and on an offer without an end, from one file (`packages/server/test/offers/small-plan.ts`).
- **The browser walk of two offers** reads the offer's title on the visitor's page, which the server sends since TOF1S09a.

NOT FROM BLOCKS: none. No new screen and no new field.

Existing code: none was searched for.

## Runs

On the final code: `typecheck`, `lint` and `check` exit 0. The tests of the staff trials and lifecycle, the offers, limits, menu and API keys of the server, the contract, all of `apps/`, the texts and the seed: 347 files, 9,577 passed. The step's gate and its browser suites are GitHub's run on the joined head (board order 1031), in place of the six parts here.

## Done when

1. **`offers/no-end-limits.test.ts`:** a company that came through the signup on an offer without an end, with the values of the small plan: what it is shown, the second and the third person, the first use, a kind that is not in the offer, every procedure of the AI, the 501st record.
2. **Paid at the stand-in:** the plan's own numbers and every kind at the next request that reads anew, and what was made before is there. Cancelled and over: the offer does not come back, nor do its kinds.
3. **`trials/versions.test.ts`:** no end, kinds, and both are saved, published and read back; `apps/admin/test/trials-versions.test.tsx` for the page.
4. **`shell-personal.test.tsx`, "shell kinds":** a payment that changes nothing but the kinds, answered first with a configuration of before; other kinds; another stage in the same answer; another user; none while nothing changes.
5. **`me.get`** makes as many readings of the database with kinds as without (counted at the sockets); the kinds come from the reading the access policy needed already.

## Tests of before that changed, and the sentence that asks for it

- `packages/server-admin/test/trials/versions.test.ts`, the two cases "… and for now …: not_yet": they are saves that succeed and are read back. Q42.107 and Q42.108, and this step's brief, "Tests of today that change".
- The same file, "each part of the content makes one": its offer has a card when the number of users changes, so that number is 1, which its plan sells, in place of 2 (`seats.md`).
- `apps/admin/test/trials-versions.test.tsx`, the rows of `not_yet`: that code is gone; a row of `card_seats` at the field of its limit takes their place.
- `packages/server/test/offers/small-plan.test.ts`: its cases moved word for word to `small-plan.ts`, so that the second company goes through the same ones. Nothing was taken away.
- `packages/server/test/offers/support.ts`: `offerOf` takes `days`; without it 14, as before.
- `e2e/offers.spec.ts`: two lines more, none less.

Whole run: owed until TOF1S09c

Deploy: no migration, no new variable, no start-up check. **Only together with S09a and S09b.** An older page ignores `kindsKey`: it shows the kinds of before the payment until it is loaded anew, while the server decides by the new ones. A newer page on an older server never gets the value and reads nothing more. An older server refuses an offer without an end or with kinds, as before. `docs/HUMAN_TODO.md` 7.TOF1-3 stays as it is: offers of before that allow more users than `card_seats` lets through are found there.

## Deviations

- `docs/design/part-42.md` is in the plan's `protect`: two sentences, decided by the chain session.
- **Two readings instead of one after other kinds.** The brief says "once"; with several server processes the one reading could be from before and nothing would read again, against the brief's outcome ("also on the pages that colleagues have open").
- `packages/server/src/api-keys/access.ts`: a key's access carries no text of a person's kinds.
- `packages/server/src/{context.ts,middleware/context.ts,limits/offer-kinds.ts}` are not under "Owns": the brief asks for the value from the very reading the policy is made of, and that reading is made there.
- `packages/server/test/offers/{small-plan.ts,small-plan.test.ts,support.ts}`: the brief asks for its helpers to be used, not copied.
- `e2e/offers.spec.ts` is in the plan's `protect`: the header of the file left these two lines to the step that joins both sides.
- `card_seats` comes from `seats.md`, which the closing block of S09a left to this step.

## Not done

- **An override of staff does not win over an offer in force.** So it is in every trial today. Part 42 (4.5 and 7) said otherwise and is corrected by decision of the chain session, the RUNBOOK and one sentence on the staff page say it, and TOF1-F3 in `autobuild/FINDINGS.md` holds the step to come.
- Going on with the next offer (S09b), what `/billing` says (S09c), and such an offer in a browser from the staff page to the workspace (S10).

## Closing block

- New: `kindsKey` (`me.get`, `MemberAccess`, `RequestContext`), `kindsKeyOf` (`limits/offer-kinds.ts`), the code `card_seats` (`trials.offers.save`, `trials.offers.reoffer`), `smallPlanCases` for tests.
- Gone: the code `not_yet` of `trials.offers.save` and its two texts.
- For the last reviewer: `accessFor` in `packages/server/src/context.ts` and `cardSeatsIssues` in `packages/server-admin/src/procedures/trials.ts` first.
