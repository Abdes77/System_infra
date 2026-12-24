# TUI16: the AI chat, with proposals the person confirms

Part 59, priority 1. Written by the chain session on 24 December 2026 from the first cut; **step 1 compares it with the
code, corrects it, writes the plan of the track and has it reviewed** before a screen is built. Extend what stands
in main, build nothing twice.

Sources, in this order: `docs/REQUIREMENTS.md` sections 4.1, 21 and 23; `autobuild/designs/vanyre/BRIEF.md`, its
mock-ups of the chat, figure and chart blocks (26 `BlockOverview`) and the AI marks of board 12;
`docs/design/part-59-screens-first-cut.md`, section "TUI16"; the rows of `autobuild/UI_DEFERRED.md` it names; the build
reports of T13D (questions over records) and T13B (actions; `docs/BUILD_REPORT.md`, "Final build, track T13B").

This branch starts at T13B's finished head 597c7c621 (pull request 185, not in main yet). First act: merge
`origin/main`. T13B's contract, `useAsk().confirm/dismiss`, `proposalErrorKey` and its catalog keys are final. When 185
is in main, merge main again.

## What it builds, for every user

| Id | Requirement |
| --- | --- |
| QU16.1 | List of one's own conversations: new, open, delete; closed and withheld ones say why. Nobody sees another person's. |
| QU16.2 | Answers with a record and with a table, in the look of the existing blocks; a record opens; more rows than shown is said. |
| QU16.3 | Answers with a chart, its figures also as a table; colours by token, never by colour alone. |
| QU16.4 | The card of a proposal: what will happen, on which record, field by field with old and new value, in words a person understands; who will have done it. |
| QU16.5 | Confirm, dismiss, being done, done, failed with the reason, expired, changed meanwhile (the card shows the new state and asks again). A double press does it once. |
| QU16.6 | A proposal that starts a workflow says so and names it. |
| QU16.7 | Browser and accessibility suites of the conversations and of proposals. |

The default of question 4 of the cut holds: screens made by the assistant (part 46: TAS5, TAS7, TAS10) appear in the
conversation, and this chat block and the assistant both stay. Leave one place where a made screen can stand, and do
not build it.

## Rules for every step

- The server decides and refuses; the card computes no right and never claims more than the server answered. Nothing
  happens before the press; a card in a deleted or withheld conversation does nothing.
- What the model wrote is text: no HTML, no link that is not marked as such, no address loaded by itself. A record's
  text inside an answer can never look like a card or a button of the app (attack case).
- Hidden fields are not in a card, a table, a chart, a title of a conversation or an error.
- The shared shell belongs to TUI01 (orders 97, 104, 193): entries by `registerShellEntries`, one file per page in
  `apps/client/src/screens/`. TUI09 owns the blocks `form` and `detail`, TUI17 the inbox: do not restyle them.
- Loading, empty, error, no-permission and "no AI in this plan" states; phone width, keyboard, screen reader (an answer
  that arrives is announced once); catalog texts, `start/end`, tokens; at most 60 s of browser time (orders 109, 112,
  132), every Playwright promise awaited (order 143).
- `ai.actions` and every other key stay off, in no plan; tests switch them on for their own tenant. No live model: the
  stand-in answers.
- The first load stays under K6's limit: the chat is loaded when it is opened.

## Closing

Verify, the browser suites, a11y in English and `ar-XB`, K1, K2, K6, pictures of each state at desktop and phone width
for the owner's page, and an independent review of the card and of who can confirm what.
