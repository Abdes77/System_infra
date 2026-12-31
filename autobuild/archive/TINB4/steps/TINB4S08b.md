# TINB4S08b · Two repairs before the hardening: a cap on staff notices, a confirmation that names its people

**If you review this step: do not open `autobuild/reports/TINB4S08b.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

Read `autobuild/steps/TINB4-common.md` first.

## Outcome

### 1. A flood of website chats does not flood staff

Past the daily AI limit every website chat raises its own `inbox.unanswered` for each recipient, with an instant email. An anonymous visitor who opens many chats can so send staff any number of emails; before TINB4S06d it was one a day. Repair: for conversations of the channel kinds in `UNPROVEN_KEY_CHANNELS` (the website chat) at most **5** such notices per tenant and hour are raised, counted safely under parallel runs; the writers still get their fixed notice, and the messages stay unanswered and visible in the inbox. Other channels are not capped. A test of its own (30 chats opened at once past the limit: 5 staff notices, 30 writers told; an email customer's message in the same hour still tells staff), one line in `docs/DECISIONS.md`.
Two binding points of chain session A (23 December):

1. **The cap never holds back an emergency that was recognised.** Only the model recognises one (`handoff_to_human` with
   urgency `high`); that notice is `inbox.handoff`, which the cap does not touch, on any channel. Assert it: with the cap
   used up, a website chat whose emergency the model marked still reaches staff at once. Past the limit no model runs, so
   nothing can tell an emergency among the held-back chats; do not add a word list that pretends to. Point 2 and the
   writer's safety notice are what covers them; say so in the report and in `docs/DECISIONS.md`.
2. **What the cap holds back is not lost silently.** The first notice held back in an hour raises one closing notice to the
   same recipients, with the instant email: more website chats are waiting, look at the inbox list. It names how many wait, and
   the number in the app is right at the end of the hour too (one row per recipient and hour that is brought up to date, not
   a second email). Ids and counts only. Test: 30 chats at once give 5 notices and one closing notice that says 25; the next
   hour starts anew.

### 2. A confirmation counts only for the people the member saw

- `strangersConfirmed` still covers a lead that took in another person after the list was read. The answers of `suggestions.list` (and what
  a caller of `inbox.leads.merge` reads first) therefore carry `peopleKey`: a hash over the ids of the identities on both leads, nothing readable.
  `accept` and `merge` with `strangersConfirmed` ask for it and compare it under the locks of the two leads; when it differs they refuse with
  `inbox_leads_changed` (catalog text: the two leads changed, look again) and change nothing. A new message of the same people does not change it.
- `betweenStrangers` in the list and the refusal of `startMerge` come from the same function, for every reason, `member` included: a pair listed as
  not between strangers is never refused with `inbox_leads_strangers`.
- A caller of `inbox.leads.merge` with a pair that has no listed suggestion learns the key from the refusal itself: `inbox_leads_strangers` and
  `inbox_leads_changed` carry the current `peopleKey`, only to a caller with the update right on both leads.

## Read

- `packages/server/src/inbox/ai/reply/{handoff,commit,cannot-answer,job}.ts` (the notices of TINB4S06d), `packages/server/src/notifications/{kinds,render}.ts`,
  `docs/HOWTO.md` on notification kinds; `UNPROVEN_KEY_CHANNELS` in `inbox/leads-resolve.ts`
- `packages/server/src/inbox/leads/merge.ts` (`startMerge`, `betweenStrangers`, the locks), `packages/server/src/procedures/inbox.ts`, `packages/api-contract/src/contract/inbox.ts`
- `autobuild/reports/TINB4S06d.review.md` and `TINB4S08.review.md`

## Owns

- The files above, `inbox/locales/en.json`, the notifications catalog; `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` (one line each)
- `packages/server/test/inbox/notice-cap.test.ts` and `packages/server/test/inbox/leads/people-key.test.ts` (new)
- `packages/server/test/procedures/inbox-leads.test.ts` and `isolation-inputs/inbox.ts`: only what the new input needs to be a valid call

## Do not change

- Every other test and every frozen file; what a writer hears (TINB4S06d); `inbox.handoff`; no setting, feature key, screen or browser test. A table or
  column only if the count cannot be made safe under parallel runs without one (then migration `3634_…`, additive, and say why).

## Done when

- Both new files pass; each repair has a case that is red on the code before it (name them).
- The cap holds with 30 chats handled in parallel, not one after the other; the next hour starts anew; the closing notice's number is right at the end.
- `peopleKey`: unchanged by a new message of the same people; changed by a merge into either lead, by a new identity on either, and by one that left; a
  wrong, old or missing key with `strangersConfirmed` refuses and writes nothing; a pair that is not between strangers needs none.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- The screens (one more `UI_DEFERRED:` line in the report: the merge dialog sends back the `peopleKey` it showed), a cap for other channels.

## For the reviewer (independent: you did not see the work)

**After the build (orchestrator, 23 December); first of all:**

- **The test of 30 chats at once passes also with the tenant lock taken out**, so it does not prove the cap under parallel runs. Make it (or a second case)
  fail without the lock every time: hold several runs open between reading the count and writing the notice, by a hook or two transactions, so that
  they really overlap. Run it ten times with the lock and ten times without, and give both numbers in the report.
- **`startMerge` compares nothing when its caller leaves `peopleKey` out.** Make it impossible to forget: the option says so by its type (for example
  `peopleKey: string | 'trusted_caller'`, or a separate function for jobs), and no path from a procedure can reach the unchecked form with
  `strangersConfirmed`. `merge.test.ts` keeps passing; if it cannot without a change, say which line and why.
- **An emergency cut off in the middle of the call now reaches staff at once** in a website chat, uncapped: check that this cannot send the notice twice (the
  retry that succeeds) and that office hours and after hours behave alike.


Can staff miss something without a sign that they did? Can the cap be passed by parallel runs, several workers or the turn of the hour, or be used by one
visitor to silence the notices of others on another channel? Can any confirmation join people the member did not see? Does `peopleKey` tell anything about a
lead the caller cannot read?

## For the orchestrator

Tell chain session A that the cap is built with its two points. Row for `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S08b | independent review of what a merge
confirmation covers (permissions) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINB4S08b' |`.
