# TINB4S08d · What members are told of an unproven sender: facts marked as not confirmed, and the proof beside each message

**If you review this step: do not open `autobuild/reports/TINB4S08d.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`; `autobuild/reports/TINB4S08c.md` and its `.review.md`; `packages/server/src/inbox/leads/{job,write,merge,api}.ts`; `inbox/lead-scope.ts`; section 7 of the common file with `autobuild/reports/TINB4mergeMain.md`;
migrations 3630 (contract of `inbox_lead_assessments`) and 3634; `inbox.leads.assessment.get` in `packages/api-contract/src/contract/inbox.ts`.

## Why

Decided by chain session A on 24 December 2026, after TINB4S08c. A contact form (a no-reply From, the visitor in Reply-To) proves no sender, and it is how most new customers write first. Since S08c everything
taken from it leaves the lead the moment that visitor answers with a proven email: which car, the phone number, the budget. That hurts the company more than it protects it.

## Outcome

1. **Plain facts stay.** When a lead becomes a verified person's (`takesBack`, `anew`), the values the inbox wrote for the facts (need, budget, time and the others of the catalogue, name and phone) stay on the record where the proven words
   say nothing about them. What S08c takes back besides stays taken back: the not-a-fit mark, the status and score, `qualified`, the reasons, the keys found in the mails. Score, `missing` and status are worked out from proven words only, so a
   fact nobody confirmed can still be asked for.
2. **Each with its source.** The assessment row knows which of the facts it wrote came from a run with unproven emails (one additive column, tenant migration 3635, field ids or keys only, never a value). Written by such a run: marked. Written by a run from
   proven words, or set or cleared by a member: the mark goes. A lead nobody has proven yet has its facts marked too.
3. **Shown.** `inbox.leads.assessment.get` gives `unconfirmed`: the keys of `values` whose fact comes from an email whose sender is not confirmed, only keys the caller may see. Additive; no new procedure, no screen.
4. **Order of trust.** A member's value, then proven words, then unproven ones: a fact from an unproven mail never overwrites one of the first two, and either replaces it.
   **The name** follows the same order (S08c's review, two low findings): a proven email's display name or a name in proven words replaces an unconfirmed one, at the ingest as well as in the assessment; an unconfirmed name (from a form's text, or taken by the
   ingest from an unproven email before V wrote) stays, marked, until then, and the lead never falls back to "Unknown sender" while any name is known. `display_name` of the identity is no safe source: a forged email replaces it.
5. **What it never does**, as S08c built it: no identity or key, no merge without a member, no not-a-fit, no status, no score, no change of the limits on notices, nothing with tools. A phone number or address from such a mail is text on the record and is
   never where an automatic message, a reminder or a booking confirmation goes: follow every reader of the lead's phone and email in the inbox, in the booking tools and in scheduling, all of them in this branch now, and prove it with a test. The ones to
   start from: `readContext` of `inbox/ai/reply/generate.ts` (`leadKeys`, which the guard lets the AI repeat, and `ReplyContext.lead`), `book_meeting` of `inbox/ai/tools/schedule.ts` (the lead's name, email and phone go into the booking's `customer_*` fields and from there
   into the calendar event of `schedule/calendars/sync.ts`): a value marked as not confirmed is no contact detail of a booking.
6. **Later mails.** An unproven mail that arrives when the lead already is a verified person's gives nothing, as today: it is on the conversation for the members, starts no assessment and is not read. Say this in `docs/ARCHITECTURE.md`.
7. **The proof beside a message** (board orders 214 and 219). `inbox.leads.timeline`, `inbox.messages.list` and every other answer built from `inboxMessageItemSchema` give `senderProven: boolean | null`, additive. TUI17's patch is the start, server and
   contract parts only: `git show origin/claude/final-build-tui17:autobuild/archive/TUI17/reports/sender-proven-api.patch` (never run, never reviewed; not its changes in `packages/blocks` and `packages/runtime`). The rules, which the patch does not have yet:
   - `null`: a message that is no email, an outbound one, one still `staged` (the ingest may turn a preliminary true to false), one from before 3618, and an email from a mailbox whose provider's word is not believed (`RECEIVERS` in `sender-proof.ts`: another provider, or one that is `off`);
   - `false`: an email in a believed mailbox that is not proven, whatever the reason (missing header, `dmarc=none` or `fail`, a foreign Reply-To, a stranger in the thread);
   - `true`: proven.
   "Not believed here" is stored as null by one definition in `sender-proof.ts`; every reader of the column already treats null and false alike as not proven: check each one (`is not true`, never `= false`), those of main included, and prove that nothing else changed. The readers are `provenMailSql` (`leads-resolve.ts`), `leadIsTheirs` (`lead-scope.ts`), `messageStates` (`ai/reply/generate.ts`), the start word of `ingest.ts` and `toUnverified` (`leads/match.ts`).
8. The finding F-TINB4-S08c-4 in `autobuild/FINDINGS.md` gets the word closed and this step's id. The owner's question is written by the orchestrator.

## Owns

- `packages/server/src/inbox/leads/{job,write,api,merge}.ts` as far as the outcome needs it, the migration and the schema line, the output schemas of the procedures of 3 and 7 with their generated files; `inbox/ingest.ts` for the name;
  `inbox/{leads,stage}.ts`, `inbox/email/{poll,sender-proof}.ts` for 7; `docs/{ARCHITECTURE,DECISIONS}.md`, the one line in `autobuild/FINDINGS.md`
- `packages/server/test/inbox/leads/unconfirmed-facts.test.ts` (new, at most 10 s); in `forged-sender.test.ts` only the cases that say a plain fact is taken back (name each; every other assertion stays)
- `packages/server/test/procedures/inbox.test.ts`, `packages/server/test/isolation/inbox.test.ts`, `packages/server/test/inbox/email/sender-proof.test.ts`: added cases only, and the new member where an answer is compared whole; no assertion goes

## Do not change

- What counts as proven, `leadProof`, which mails the model reads, the notices, the reply engine (but for the contact details of 5); every other test, those of main included
  (`packages/server/test/schedule/**`, `inbox/marked-notice.test.ts`, `inbox/leads/merge-bookings.test.ts`).

## Done when

- `unconfirmed-facts.test.ts`, with real mails as in `forged-sender.test.ts`: a contact form, then the visitor's proven answer that says nothing of the budget: budget and need stay and are `unconfirmed`, score and status come from the
  proven words; the proven answer names another budget: replaced, not `unconfirmed`; a member's value before or after stays and is not `unconfirmed`; a forged form that called V "not a fit" and named a phone number: the mark and the status go, no key of it, no
  suggestion, nothing sent to that number; a field hidden from the caller is not named in `unconfirmed`; a merge a member decided keeps the mark on what it carries, or carries nothing (say which); a run cut off after each step and repeated gives the same marks.
- `senderProven`: each of the values above through the poll's own path, for both procedures; a caller who may not read a conversation or a message learns nothing of it, across tenants as well (the patch's attack case); the same assessment, merge and
  notice results for null as for false.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- Screens: the mark on the message is TUI17's; the assessment panel comes with this track's screens; joining a mail to a lead only on proof.

## For the reviewer (independent: you did not see the work)

Try as a stranger with a mail sent from anywhere: change a value a member or V gave, set V's status or score, have something sent to your number, or have a fact of yours shown without its mark. Then as V: is anything true you said lost or marked? Is the mark right after a
crash, a merge, a member's edit and an undone edit? Does a booking the AI makes carry a phone number or an address nobody confirmed? Does `unconfirmed` name a field the caller may not see? Can `senderProven` say true for a mail that
was not proven, or tell anything of a message the caller may not read? Does any reader take null for proven?

## For the orchestrator

Tell chain session A the field's name (`unconfirmed`). Row for `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S08d | independent review of what an unproven email's facts may do on a lead done on Opus at high;
Fable second look owed | git log --oneline --grep '^TINB4S08d' |`.
