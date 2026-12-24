# TINB4S08d · What a contact form says stays on the lead, marked as not confirmed

**If you review this step: do not open `autobuild/reports/TINB4S08d.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Read

`autobuild/steps/TINB4-common.md`; `autobuild/reports/TINB4S08c.md` and its `.review.md`; `packages/server/src/inbox/leads/{job,write,merge,api}.ts`; `inbox/lead-scope.ts`;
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
5. **What it never does**, as S08c built it: no identity or key, no merge without a member, no not-a-fit, no status, no score, no change of the limits on notices, nothing with tools. A phone number or address from such a mail is text on the record and is
   never where an automatic message, a reminder or a booking confirmation goes: follow every reader of the lead's phone and email in the inbox, in the booking tools and in scheduling that main brought, and prove it with a test.
6. **Later mails.** An unproven mail that arrives when the lead already is a verified person's gives nothing, as today: it is on the conversation for the members, starts no assessment and is not read. Say this in `docs/ARCHITECTURE.md`.
7. **For the owner.** One line under "Questions for the owner" in `docs/OPEN_QUESTIONS.md` with this default, in plain words, and the finding F-TINB4-S08c-4 in `autobuild/FINDINGS.md` closed with the commit's step id.

## Owns

- `packages/server/src/inbox/leads/{job,write,api,merge}.ts` as far as the outcome needs it, the migration and the schema line, the output schema of the one procedure with its generated files; `docs/{ARCHITECTURE,DECISIONS,OPEN_QUESTIONS}.md`
- `packages/server/test/inbox/leads/unconfirmed-facts.test.ts` (new, at most 10 s); in `forged-sender.test.ts` only the cases that say a plain fact is taken back (name each; every other assertion stays)

## Do not change

- The definition of a proven sender, `leadProof`, which mails the model reads, the notices, the reply engine; every other test.

## Done when

- `unconfirmed-facts.test.ts`, with real mails as in `forged-sender.test.ts`: a contact form, then the visitor's proven answer that says nothing of the budget: budget and need stay and are `unconfirmed`, score and status come from the
  proven words; the proven answer names another budget: replaced, not `unconfirmed`; a member's value before or after stays and is not `unconfirmed`; a forged form that called V "not a fit" and named a phone number: the mark and the status go, no key of it, no
  suggestion, nothing sent to that number; a field hidden from the caller is not named in `unconfirmed`; a merge a member decided keeps the mark on what it carries, or carries nothing (say which); a run cut off after each step and repeated gives the same marks.
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- The mark on the message and the look of the source on the screens (TUI17); joining a mail to a lead only on proof.

## For the reviewer (independent: you did not see the work)

Try as a stranger with a mail sent from anywhere: change a value a member or V gave, set V's status or score, have something sent to your number, or have a fact of yours shown without its mark. Then as V: is anything true you said lost or marked? Is the mark right after a
crash, a merge, a member's edit and an undone edit? Does `unconfirmed` name a field the caller may not see?

## For the orchestrator

Tell chain session A the field's name (`unconfirmed`). Row for `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S08d | independent review of what an unproven email's facts may do on a lead done on Opus at high;
Fable second look owed | git log --oneline --grep '^TINB4S08d' |`.
