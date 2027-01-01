STATUS: IN PROGRESS

# TOF1S10 · Acceptance of the second half

Offers of any kind work, on the server and in a browser. A customer who pays, or is on no offer, notices nothing. Until staff publish an offer, nobody does.

## Each requirement and the test that proves it

| Requirement | Proven by |
|---|---|
| Q42.104 start values | `tools/seed/start-values.test.ts` (added once, kept on the second run, a changed one stays, no owner writes nothing); `packages/server/test/signup/start-values.test.ts`, "is given to nobody: not by its code, its plan or its id" and "once published, whoever pays for a company on it chooses a paid plan by themselves" |
| Q42.107 without an end | `packages/server/test/signup/no-end.test.ts`, "terms, start, code, workspace: no days, no end, nothing at the payment service" and "a second one of the same address: refused after the code, then the payment or a plain refusal"; `packages/db/test/platform/offer-state.test.ts`, "is active without a date, today and after a year, and no job picks it up"; in the browser `e2e/offers.spec.ts` |
| Q42.108 kinds and amounts | the table below |
| Q42.109 the next offer | `packages/server/test/offers/take-offer.test.ts` ("while the present one runs", "more people than it allows: both numbers, an open invitation counts", "each refusal by its code, at `offerId`", "an invitation and a joining: never more people than the number that holds"); `next-offer.test.ts`; `remove-members.test.ts`, "in a read-only workspace: it then goes on, also when only an open invitation was too many"; `apps/client/test/billing-next-offer.test.tsx` |
| Q42.110 paying | `packages/server/test/offers/no-end.test.ts`, "pays for a plan: the plan holds from the payment on, and the offer is over"; `no-end-limits.test.ts`, "a page is told of every kind, and what was made before is there" and "cancelled and over: the offer does not come back, nor do its kinds"; `take-offer.test.ts`, "a payment: never an offer in force beside a subscription that runs" |
| Q42.111 who may not | `take-offer.test.ts`, "each refusal by its code, at `offerId`"; `next-offer.test.ts`, "is absent for everybody else, without the feature, and while none can be taken"; `remove-members.test.ts`, "is refused without the right, for oneself and for the last administrator, in every stage" |
| Q42.112 the state | `packages/db/test/platform/offer-state-all.test.ts` (every answer of `billing_state` beside the body of before, over every combination of what it reads); `offer-state.test.ts`, "the token meter before the first subscription" |
| Q42.113 versions | `packages/db/test/platform/{offer-versions,offer-fixed}.test.ts`; `packages/server-admin/test/trials/versions.test.ts`, "between the terms, the start, the code and the workspace: it is on the version that was shown" and the rounds of two at once beside it; in the browser `e2e/offers.spec.ts`, "who had begun finishes on the 7 days they were shown" |
| Q42.114 any offer, no code | `apps/admin/test/trials-*.test.tsx`; `versions.test.ts`, "what a save refuses"; the check `tools/checks/offer-names.mjs`; in the browser the third offer, made in the form |

**Q42.108, each way a record is made.** "Kinds" is `packages/server/test/offers/kinds.test.ts` where no other file is named, "amount" `packages/server/test/limits/exact-count.test.ts`.

| Way | A kind that is not in the offer | One record more than allowed |
|---|---|---|
| A member | `small-plan.ts`, "a record of another kind is refused" | "one by one, by a member" |
| An API key | "for an API key" | "by an API key" |
| An import, direct and started | "for an import, direct and started", "for an import that was started before the offer, when its job runs" | "by a direct import, all its rows or none", "by a started import" |
| A planned import | goes the way of a started one | "the firing ends `quota_exceeded` and starts no import" |
| The load of an import project | `packages/server/test/intake/review-load.test.ts`, "a company whose offer names kinds of record loads those and no other" | the same file, "holds for a batch where only an offer makes amounts hold"; `load-start.test.ts`, "holds a small limit against the records there are now, whatever was measured last" |
| A workflow | "for a workflow that runs as the person who started it" | "by a workflow" |
| The assistant | "for the assistant: it proposes none, and one proposed before is not performed" | "by the assistant, whose repeated confirm still answers the record it made" |
| The portal and a public link | "for a person of the portal, and for a public link" | "by a person of the portal, who is told no number" |
| Inbound mail and a reply | `inbox-leads.test.ts`; `packages/server/test/inbox/ai/reply.test.ts` | "a new sender waits until there is room for the lead, the conversation and the message" |
| A booking | the narrowed store of `schedule/records.ts`, listed in `store-callers.test.ts` | "by a booking: by a member, and by a Calendly delivery" |
| A document posted or credited | `invoicing.test.ts` | not limited: a full company can credit an invoice (`docs/DECISIONS.md`) |

## What this step added

- **The third offer in the browser** (`e2e/offers.spec.ts`): staff make it in the form, without an end, for five users and two kinds; a visitor of its link reads that, gets a workspace, adds a contact, finds no "New record" and no "Import" for companies, and reads on `/billing` that nothing ends. That visitor has a network address of their own. The two offers with days are made through the staff API now; their fields in the form are in `e2e/admin/plans-offers.spec.ts` and the component tests.
- **Documents:** `docs/ARCHITECTURE.md` ("Offers: versions, kinds, no end"), `docs/RUNBOOK.md` (what an offer can be, what a company at a limit sees, how to switch offers off), `docs/HOWTO.md` ("Add a limit an offer can hold"), `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md`. Sentences of the first half that were no longer true are put right: members of `signup.terms` that "are not sent yet", "to change one company, use its overrides", functions "without a caller".
- **`autobuild/steps/tof1-whole.mjs`** asks GitHub for the whole run.

