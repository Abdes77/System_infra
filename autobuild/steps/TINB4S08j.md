# TINB4S08j · "Not confirmed" is told only to whom the messages are told

**If you review this step: do not open `autobuild/reports/TINB4S08j.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`; `packages/server/src/inbox/leads/api.ts` (`leadAssessment`), `inbox/leads/unconfirmed.ts`, `inbox/leads.ts` (`hidesText`, `messageItems`, which came with main: how a caller's messages are read); `inbox.leads.assessment.get` in `packages/api-contract/src/contract/inbox.ts`;
`docs/contracts/permissions.md` 3.1 (what the store answers for a type the caller may not read); as a pattern for the roles: `packages/server/test/procedures/inbox-sender.test.ts`.

## Outcome

1. `unconfirmed` of `inbox.leads.assessment.get` says something about who wrote to the company. The message lists tell a caller from whom the text of messages is hidden nothing of a sender's proof (`senderProven` is null there). The same holds here: for a caller who may not read the inbox's messages at
   all, or from whom their text is hidden, `unconfirmed` is `null`, "not told". Never an empty list: that would say that every fact is confirmed.
2. For every other caller nothing changes: a list, with the keys the caller may see.
3. The question whether the text of messages is hidden from a caller is asked in one function of `inbox/leads.ts` that needs no message at hand: `hidesText` itself, changed so, and `messageItems` goes on using it (same meaning: the caller's own store decides, no second rule over
   roles; `senderProven` answers as before). It costs a member at most one more read, on a lead without a marked fact too: null must not tell that there is a mark.
4. The contract says it (`unconfirmed: array | null`, additive for a reader that knows null), with its generated files if a check names one (none names this procedure today); every reader of the field in this repository takes null. `docs/ARCHITECTURE.md` in its place, a line in `docs/DECISIONS.md` that names the clause and the reason.
   The contract is part of the client's first load, which has about 2 kB left (K6): there only `.nullable()` is added, no text and no import.

## Owns

- The source files named under Read and their generated files, `docs/{ARCHITECTURE,DECISIONS}.md`
- `packages/server/test/procedures/inbox-unconfirmed-rights.test.ts` (new, at most 10 s); `packages/server/test/isolation/inbox.test.ts`: added cases only
- `packages/server/test/inbox/leads/unconfirmed-facts.test.ts`, one change of its setup only: `BLIND_ROLE` has a rule on the lead type alone, so requirement 1 makes the answer null for its member. It gets `read: { allow: true }` on the message type of the inbox too. Every
  expectation of the file stays as it is; the report shows the diff

## Do not change

- What is marked and when, `values`, every other answer of the inbox, every other test; `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`, on which track TEVL2 builds (under `SHARED WITH TEVL2:` name the new null of this field, and any change to one of the five).

## Done when

- Through the API with roles of the tenant's own: all rights; the lead but not the messages; the messages without their text; the messages under a condition (own ones only: say what the store answers and why that is right); a hidden fact field. Each on a lead with a marked fact, on one
  without, and on one without a single message: the caller who is not told cannot tell the three apart by the answer.
- The test was red before the change; the report quotes the red line.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- The screen's word for null (the assessment panel is not built yet: name it under `UI_DEFERRED:`); `senderProven`, which has this rule already.

## For the reviewer (independent: you did not see the work)

As a member with fewer and fewer rights: does any answer of the inbox still tell you whether a sender was confirmed, or that there is a message you may not read (the value, the null, an error, the time it takes)? As a member with all rights: is a warning you need ever gone?
