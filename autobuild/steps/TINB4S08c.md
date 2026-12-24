# TINB4S08c · An email's sender may be forged: what the track's own parts may trust

**If you review this step: do not open `autobuild/reports/TINB4S08c.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

Read `autobuild/steps/TINB4-common.md` first.

## Why

Passed on by chain session A on 23 December 2026. The inbox takes the Reply-To of an email, else its From, as the sender
(`inbox/email/classify.ts` `replyAddressOf`, `normalize.ts`), and the email channel counts as proving that address. Neither is proven: anybody can
write any Reply-To, and From is only as good as DMARC. `metadata.automated = 'dmarc_fail'` is written by `email/poll.ts` and read by nothing.
So a stranger's mail can land on V's lead. The branch `claude/bundle-4-a` repairs the reply engine for it (booking tools only when every
unanswered message proves its sender; `automated` stops the automatic turn at the one place every turn passes). **Do not build those two again.**

## First

The bundle's repair is pushed: final at commit `64dcb4102373fd1d2ed5b93f240bd9e9913d0458` on `claude/bundle-4-a` (two commits, `b68ab8f1b` and this one; its line starts at the TINB2 head this branch already holds).
Its definition is **the** definition; write no other. `git fetch origin claude/bundle-4-a`, then **do not merge it** (it holds eight other tracks); take from that state, unchanged, so that git sees the same content at the closing merge:
- whole files: `inbox/email/sender-proof.ts` (`senderProven(email, imapHost)`), `test/inbox/email/sender-proof.test.ts`, `packages/db/migrations/tenant/3618_inbox_messages_sender.sql` (3618 is free here);
- hunks: `packages/db/src/schema/tenant.ts` (three columns), `email/poll.ts`, `inbox/stage.ts` (`senderMarks`), `inbox/ingest.ts` (the field, `automated`, and START by email only from a proven sender), and `leadIsTheirs` in `inbox/lead-scope.ts` only if you use it.
- not taken: its changes in `ai/reply/**`, `ai/tools/**`, `scrub.ts` and their tests. The mark `automated` is read by the reply engine there; here it is only stored.
A hunk that cannot be taken word for word is named in the report with the reason. Tell the orchestrator of anything red or wrong in it instead of changing it.

What it stores: `tenant.inbox_messages.sender_proven`: true only for an email with one From, no other Reply-To, `dmarc=pass` for that From in the topmost header of a **Google** mailbox (Microsoft is listed there but switched off until a real mail was looked at), whose sender is the person of the thread;
false or null = not proven. So in any other mailbox nobody is proven today, and every row older than 3618 is not proven: both are meant (the safe side) and their price goes into the report and `docs/ARCHITECTURE.md`:
there, two leads with the same email address are only suggested to a member, never merged alone, and mails on a lead with another proven channel are not assessed. The bundle keeps unproven mails out of the history only in a turn that got booking tools; a turn without tools still reads them all. So outcome 2 must hold by itself in the assessment. For other channels null says nothing: they are proven as before (`provenIdentitySql`).

## Outcome

1. **Merging.** An email address verifies (`shared_channel_key`, the only reason merged without a member) only when, on each side where it comes from the
   email channel, at least one message of that identity proved its sender. Otherwise the pair gets `unverified_channel_key` and waits for a member. A
   suggestion that is open already is judged again before the automatic merge starts. `betweenStrangers` and `strangersConfirmed` follow.
2. **Assessment.** When a lead has at least one message with a proven sender (or an identity of another proven channel), email messages without a proven
   sender give nothing: they are not sent to the model with the others, start no assessment, and yield no fact, key, score, status or `not_a_fit`. A lead that has only
   such messages is that writer's own and is assessed as before. The same shape as the rule for website visitors (`TINB4-common.md`, section 5): use that place, no second filter.
3. **Lead fields from the ingest.** What this track lets a merge fill in (`merge.ts` step 6) or the assessment write never comes from such a message when 2 leaves it out.
4. **Notices.** The cap of TINB4S08b covers website chats only. For all other channels together: at most **30** `inbox.unanswered` per tenant in any 60 minutes, with
   the same closing notice and the same uncapped `inbox.handoff` for an emergency the model marked. One mechanism with two limits, not a second one.

What a member sees does not change: the mail is on the conversation as before. Members are not told more than today; name it in the report if a mark on the message would help the screens.

## Owns

- `packages/server/src/inbox/{leads-resolve,ingest,lead-scope}.ts`, `inbox/leads/**`, `inbox/ai/reply/handoff.ts` (the limit), `inbox/{stage,email/poll}.ts`, the schema file and migration 3618
  only as taken from the bundle's commit; `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`
- `packages/server/test/inbox/leads/forged-sender.test.ts` (new); in older tests only the fixtures that must now say that a sender is proven (name each; no assertion changes)

## Do not change

- Which lead a mail lands on (`resolveLead`, TINB2), the reply engine's tools and turns (the bundle), every other test, every frozen file; no setting, feature key, screen or browser test.

## Done when

- `forged-sender.test.ts`, with real parsed mails through the poll's own path (headers, not hand-made metadata), each case red on the code before unless it says why not:
  a foreign Reply-To; From forged with `dmarc=fail`; a mailbox of another provider with `dmarc=pass`; a proven stranger writing into V's thread; no header; `dmarc=none`; a forged `dmarc=pass` of the sender's own below the receiver's header; a genuine mail. For each: automatic merge or not,
  in the assessment or not, V's record unchanged; a lead with only unproven mails still assessed; a contact form (no-reply From, visitor in Reply-To) still works
  as a lead of its own; 60 mails from 60 addresses past the AI limit: 30 notices and one closing notice.
- KINB14, KINB11 and KINB10 stay as they are (their commands are in the gate); KINB1 measured before and after when the ingest changes.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- Joining a mail to a lead only on proof (it would change TINB2's rule and what members see): name it as an open point for chain session A.

## For the reviewer (independent: you did not see the work)

Look first at these, added after the build: (a) migration 3634 and the taking back of facts, keys and the not-a-fit mark once a sender is proven: can it remove or change anything a member wrote, run twice, or be set off by a
stranger against V? (b) `packages/server/test/procedures/inbox-leads.test.ts`, "pages newest first ...", stands at 4.4 to 4.9 s of its 5 s in a full run: make that case do less work for the same assertions (no limit raised, no assertion dropped).
(c) The contact form (a no-reply From, the visitor in Reply-To) loses its facts once the visitor answers proven. **Do not change that here**: TINB4S08d, the next step, keeps the plain facts, marked as not confirmed. Check only that the message itself, the conversation and every value a member set stay, and that nothing else of the lead is lost.

Write the attacks yourself: with a mail you send from anywhere, can you change V's lead, merge V with yours, get V's words or V's booking, or make staff's mailbox ring without end? Is
there one definition of the proof, and are the files and hunks taken from the bundle's commit the same as there (`git diff 64dcb4102 -- <file>`)? Does an ordinary customer whose mail server sends no DMARC result lose anything?

## For the orchestrator

Tell chain session A the definition used and the open point. Row for `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S08c | independent review of what an email's sender proves for merges and
assessments (isolation between customers) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINB4S08c' |`.
