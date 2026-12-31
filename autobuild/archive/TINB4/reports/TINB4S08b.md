STATUS: DONE

# TINB4S08b: a cap on staff notices from website chats, a merge confirmation that names its people

## Done when

**1. Both new files pass; each repair has a case that is red on the code before it.**
`pnpm test packages/server/test/inbox/notice-cap.test.ts packages/server/test/inbox/leads/people-key.test.ts`: 14 passed.
Run against the tree of `git archive HEAD` in the scratchpad (with the constant 5 written into the test, as the code before has none): 12 failed, 2 passed. Red there:
- Cap: "30 at once: staff get 5 notices and one that says 25 more, and every writer is told" (30 notices instead of 5); "the closing notice says how many wait ..."; "one more chat: the number grows ..."; "also when the call breaks off after it ..."; "the next hour starts anew".
- Confirmation: all seven cases of `people-key.test.ts`, among them "a wrong or a missing key confirms nobody" (200 instead of 422), "who joins a lead while the merge is decided is not confirmed" (3 confirmed instead of 2) and "every suggestion of a pair says the same, one a member asked for too" (`[false, true]`).
- Green before and after, as they must be: the email customer, and the emergency the model answered (`inbox.handoff`).

**2. The cap holds with 30 chats in parallel; the next hour starts anew; the number is right at the end.**
The 30 runs of the reply job go in one `Promise.all`: 5 notices and one closing notice with `count: 25` for each of two members, one email job for each of the six, none for the 25; 30 writers have their notice; 30 conversations are open and unanswered. After 61 minutes, 7 chats at once give 5 notices and a new closing notice with 2, and the old number is as it was. With the advisory lock taken out (one run), "the next hour starts anew" was red (6 instead of 5), but the case of 30 still passed: the need for the lock is shown by the seven chats of the next hour, not by the 30.

**3. `peopleKey`.**
Unchanged by new messages of both people; changed by a new identity on either lead, by a merge into either, and by one that left, each time refused with the old key by `accept` and by `merge`, nothing written (suggestions, confirmations, audit rows and events compared), the current key in the refusal. A wrong, an empty and a missing key with `strangersConfirmed` are refused. A pair not between strangers merges without a key.

**4. The checks of the plan and the full verify.**
- The existing tests of the plan's third check: 98 files, 1,704 passed, exit 0.
- `pnpm kpi:k1 --gate`: 0 leaks (2614 cases, 0 failed; tenant procedures covered 238 of 238).
- `node tools/verify.mjs --only typecheck` and `--only lint`: ok. `--only check` failed once on `public-api`: the generated `openapi/v1.json` was old (see Deviations). It was generated again, and `check` passed inside the full verify below; it was not run alone again.
- Full verify: 58,669 tests passed, 50 skipped (none in the new files). The two new files took 12.4 s together in it (limit 20 s); `inbox-leads.test.ts` 16.1 s.

## What was built

- **Cap** (`inbox/ai/reply/handoff.ts`, `CHAT_NOTICES_PER_HOUR`): "an hour" is any 60 minutes, not the clock's, so the turn of the hour gives no second five. The count and the closing notice are made under a tenant advisory lock, taken after the thread's row lock and by website chats only.
- **What is held back** is a row of `tenant.notifications` with no channel on (`notify` with `heldBack`), so no table, column or migration was needed. The closing notice counts distinct chats per member: a member whose colleague alone was to be told of a chat does not see it in their number.
- **A grown number** makes the closing notice unread again, and brings it back when it was archived, without a second email.
- **Emergencies.** `inbox.handoff` is not touched by the cap, on any channel; with the cap used up a website chat whose emergency the model marked reached staff at once (tested). **Past the daily limit no model runs, so nothing can tell an emergency among the chats held back.** No word list pretends to. What covers them is the closing notice, whose text says that any of the chats may be urgent, and the writer's safety notice.
- **Confirmation** (`pairPeople`, `startMerge` in `inbox/leads/merge.ts`): the identities are read once under the locks of the two leads, compared with the key, and only those are written as confirmed. The list reads the key before the lead records, so somebody who joins in between is not covered by it.
- **`betweenStrangers`** is said of the pair by all its suggestions, of any state, in the list as in the refusal.

Rule 14: nothing was searched. Both repairs are platform-specific; the hash is Node's own `crypto`.

## Deviations:

- **An emergency named before the call broke off.** In office hours such a turn ended as `inbox.unanswered`, which the cap could have held back, against binding point 1. In a website chat staff are now told on the attempt that broke off, uncapped. This needed small changes in `generate.ts` and `job.ts`. The writer hears the same as before, and the retries are the same. If a later attempt then answers the emergency, staff get `inbox.handoff` too, so two notices for one emergency are possible.
- Such an uncapped notice counts as one of the five, so an hour can have more than five notices only by emergencies.
- **A key that is sent is compared also for a pair that needs none.** The brief asks for it with `strangersConfirmed`; an old key then refuses an ordinary merge too.
- **`startMerge` compares nothing when its caller leaves `peopleKey` out.** The protected `merge.test.ts` confirms strangers without a key, so the function cannot demand it. The procedures always pass it (null when the caller sent none; the type of `decideMerge` requires it).
- **Files outside "Owns":** `peopleKey` on an issue needed the optional field in `ValidationIssue` (`packages/db/src/contract.ts`) and `issueSchema` (`packages/api-contract/src/schemas/config.ts`), as `ruleId` has it. `issueSchema` is in the public API document, so `openapi/v1.json` was generated again (three added lines, an optional field). `inbox/leads/api.ts` and `notifications/notify.ts` changed as the outcome needs.
- `inbox-leads.test.ts` and `isolation-inputs/inbox.ts` changed only to send the key, and the exact list item has the new member.
- The closing notice has no link: there is no screen of the inbox list yet. Its email leads to the notifications page, as every notification's does.

## Skipped:

None.

## UI deferred

UI_DEFERRED: TINB4, TINB4S08b: the merge dialog sends back the `peopleKey` it showed (`inbox.leads.suggestions.list`) with `strangersConfirmed` to `inbox.leads.suggestions.accept` or `inbox.leads.merge`; on `inbox_leads_changed` it loads the two leads again and asks again; on `inbox_leads_strangers` for a pair without a suggestion it takes the key from the refusal.
UI_DEFERRED: TINB4, TINB4S08b: the closing notice of the website chats (`inbox.unanswered`, `subject.cause` `more`) links to the inbox list, filtered to unanswered website chats, once that screen exists (`link` of the kind in `notifications/kinds.ts`; `inbox.conversations.list`).

## For the orchestrator

- Tell chain session A that the cap is built with its two points.
- Row for `autobuild/FABLE_OWED.TINB4.md` as the brief gives it.

Verify: exit 0 in 1653 s
