# TINB4S08f · A stranger in an email thread moves nothing, one visitor cannot fill the calendar, a notice reaches more than 200 admins

**If you review this step: do not open `autobuild/reports/TINB4S08f.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`, sections 5 and 7 above all; `packages/server/src/inbox/ai/reply/{job,claim,generate,handoff}.ts`; `inbox/ai/tools/{definitions,providers,schedule}.ts`; `inbox/lead-scope.ts`; `inbox/leads-resolve.ts` (`provenMailSql`);
`inbox/email/{thread,sender-proof,poll}.ts`; `packages/server/src/schedule/{holds,book,booking-callers}.ts`; `inbox/{signals,routes}.ts`; `packages/server/src/notifications/notify.ts`.

## Outcome

1. **A stranger in a thread moves nothing.** Whoever knows a Message-ID of a customer's email thread can write into it. When a message the turn would answer is not from the thread's own person, the AI asks the model nothing, writes nothing to the customer
   and calls no tool (no "not a fit", no pause of the thread, no handover in the customer's name): members are told once (the existing notice of a conversation that needs a member, within its caps and with a cause of its own only if none fits), and the
   customer's own next message is answered as always. "Not from the thread's own person" is decided by the server, never by the text, from what is already stored: an email from another address than the thread's person, or an unproven one (`is not true`)
   in a thread whose person has written a proven one. It does NOT cover a thread in which nobody has proven anything (a contact form, a mailbox whose provider's word is not believed) and which one address alone writes in: that is answered as today,
   without the tools of a proven person. One definition, beside the other proof rules in `lead-scope.ts` or `leads-resolve.ts`; look whether `leadIsTheirs` or `messageStates` already says it. The `stop` word keeps its rule.
2. **One visitor cannot fill the calendar.** The limit of one meeting ahead counts per lead, and every new website chat session is a new lead. So for a lead known by a website session alone (no proven identity, `leadPeople(…).proven`):
   a) the AI books only for a visitor who gave a name and an email address or phone number; without them it offers times and asks for them;
   b) at most 3 meetings that the AI booked for such leads are made per tenant and day (UTC), counted from the bookings themselves in the transaction and under the lock that writes the hold, so eight sessions at once give no fourth; past it the
      AI offers times and says the team will confirm, and members hear of it as of any request for a meeting they must confirm;
   c) one email address or phone number typed in several sessions has one meeting ahead among them, not one each.
   A person proven on another channel, a member's booking and the public booking pages are unchanged. The number is one named constant with its reason in `docs/DECISIONS.md`.
3. **A notice reaches a workspace with more than 200 admins.** `notify` refuses more than 200 recipients, and at three places it runs in the change that also marks the state (`inbox/signals.ts`, `inbox/routes.ts`, `inbox/email/poll.ts`): there the throw
   would undo the mark, too. With 201 admins the state is marked and staff are told: the recipients are capped or cut into groups by ONE helper used at the three places (look first whether one exists), never by a raised limit.
4. `docs/ARCHITECTURE.md` says 1 to 3 in the places that describe them; `docs/DECISIONS.md` gets its lines at the end.

## Owns

- The source files named under Read as far as the outcome needs them, `docs/{ARCHITECTURE,DECISIONS}.md`; an index or column only as a new additive migration (the next free number of `36xx`)
- `packages/server/test/inbox/ai/stranger-in-thread.test.ts`, `packages/server/test/inbox/ai/visitor-bookings.test.ts`, `packages/server/test/inbox/many-admins.test.ts` (new, together at most 20 s)
- `packages/server/test/isolation/inbox.test.ts`: added cases only

## Do not change

- What counts as proven, the member's own booking, `notify` itself and its limit, `packages/records/src/store`, every other test. A test of another track that contradicts 1 or 2 is not edited: read again whether your rule is too wide, and say so in the report.

- Another track (TEVL2) already builds on `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`: leave their signature and meaning alone where you can; anything needed is an optional member added at the end. Builder and
  reviewer name every change to one of the five in their report under `SHARED WITH TEVL2:` (or "none").

- Nothing that sends to a customer or asks a model starts outside a job (`runJob`): a rule on the workspace's billing stage is being put there (board order 652). For every job this step adds or changes, the report says in which billing stages it runs today.

## Done when

- Each of 1, 2 and 3 has a test that was red on the tree before the repair; the report quotes the red line of each and says of any that was green from the start that it was (3 for each of the three places).
- 1 through the poll's own path and `runReply` with a scripted model: a stranger with a valid Message-ID who asks for "not a fit", for a person, for a cancel; from a proven address of their own, unproven, and with the customer's address forged; then the
  customer writes and is answered; a contact form and a not believed mailbox still get their answer; a stranger's message and the customer's in one batch.
- 2 through the public widget routes: 8 nameless sessions; 8 with names and different addresses at once; 8 with the same address; the next day; a proven customer beside a used-up limit.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- A screen; the widget's own limits per session or network; the reply that was lost (TINB4S08e).

## For the reviewer (independent: you did not see the work)

As a stranger with a Message-ID: make the AI say, book, cancel, pause, hand over or mark anything on the customer's thread, or learn anything of it; silence the AI for the customer for good; flood staff. As a website visitor: get a fourth meeting, two under
one address (case, spaces, a plus sign, a phone written differently), or use up the day's meetings so that a real customer suffers more than waiting for a member. As an honest customer who answers from another address, or whose colleague answers: is anyone
left without a member being told? Does a wrong clock, a retry, a merge or a cut-off run go past the count? Take each guard out and see its test fail.
