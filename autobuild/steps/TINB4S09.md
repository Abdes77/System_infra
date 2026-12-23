# TINB4S09 · Hardening: attack cases, permission matrix, independent whole-track review

**If you review this step: do not open `autobuild/reports/TINB4S09.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

The track's isolation and permission promises are attacked by tests, and its whole diff is then
reviewed by an agent that saw none of the work (`autobuild/SPEC.md` QINB.70; `docs/REQUIREMENTS.md`
section 12; `docs/design/part-36.md` 6 and 13 L7):

- Attack cases in `packages/server/test/isolation/inbox.test.ts`, each titled `TINB4 attack <n>: …`
  (as TINB3's `TINB3 attack <n>`), each through the real code path (the procedures as a signed-in
  member, the jobs through the event and `runJobsUntilIdle`):
  1. a merge or suggestion never involves a lead of another tenant (B's lead id in
     `inbox.leads.merge`, `suggestions.accept`, `startMerge`, `suggestMerge`: nothing of B written);
  2. a merge, accept or dismiss needs the update right on both leads (one right only: `FORBIDDEN`,
     nothing written, no job queued);
  3. `inbox.leads.suggestions.list` never shows, counts or hints at a lead the caller cannot read;
  4. an assessment is written only into the bound lead type of the same tenant (a lead binding
     edited by hand to another type or to B's type id is stale and writes nothing);
  5. hidden fields of the lead type never reach the model (a hidden field with a marker value, the
     mock model's received prompt holds no lead field value at all);
  6. a key found in conversation text never attaches an identity (a later identity proving it gets
     a new lead and a `conversation_key` suggestion, never an automatic merge);
  7. `inbox.leads.assess` of A with events naming B's conversation or lead or C's tenant reads,
     sends to a model and writes nothing of B or C;
  8. `inbox.leads.merge` of A with B's suggestion id or C's tenant id writes nothing of B or C;
  9. a key a website visitor typed (an unverified channel key) never merges two leads by itself, in
     either order of the two: it gives an `unverified_channel_key` suggestion that waits for a member
     (the visitor through the public widget routes, as `TINB2 attack 17` of the same file);
  10. a visitor types V's address and writes other details, a STOP and what a not-a-fit would write: V's
     record, facts, keys, score and status are unchanged after every job ran, and nothing of V reaches
     the visitor (their turn's prompt, their own message list);
  11. a member's merge joins for the AI only the people of its two sides: a visitor beside one of them
     still gets nothing of either, and an automatic merge confirms nobody; a visitor beside A who typed B's phone brings no
     member to join A and B without `strangersConfirmed`.
  Add cases where you find more; never loosen an existing one.
- `packages/permissions/test/matrix/part-36.test.ts` and `part-36-oracle.ts`: the qualification
  fields of `lead` (TINB4S01) are, for each CRM role, neither hidden nor read-only beyond the lead's
  own rights (the oracle says so in its header, as TINB3S09 did for `ai_state`), counted by K2.
- Repair what the cases find, each repair with the case that failed first. A defect you rate medium
  or higher goes to `docs/security/findings.json` under an id of this track, `F-TINB4-1` first (common
  file section 2), `"step": "TINB4S09"` with `closedBy` naming the test file that
  contains the id when repaired, else `"step": "open"` with a reason that cites its
  `docs/HUMAN_TODO.md` item (`9.3630` first, digits only) and `node tools/checks/findings.mjs --report
  --write` (`docs/HOWTO.md` "Close a security finding"); `docs/security/findings.lock.json` the same.
- Problems outside this track, flaky tests outside it and timings near a limit go into your report
  under `FINDINGS:` (one line each, `F-TINB4-S09-<n>`: where, what); the orchestrator copies them into
  `autobuild/FINDINGS.md` (`autobuild/CHAIN.md` "Keep going"). They are not repaired here.


**From the review of TINB4S06d (decided by the orchestrator, 23 December): a flood of staff notices.** Past the daily AI limit every website chat raises its own `inbox.unanswered` for each recipient, with an instant email. An anonymous visitor who opens many chats can so send staff any number of emails; before TINB4S06d it was one a day. Repair: for conversations of the channel kinds in `UNPROVEN_KEY_CHANNELS` (the website chat) at most **5** such notices per tenant and hour are raised, counted safely under parallel runs; the writers still get their fixed notice, and the messages stay unanswered and visible in the inbox. Other channels are not capped. One attack case of its own (30 chats opened at once past the limit: 5 staff notices, 30 writers told; an email customer's message in the same hour still tells staff), one line in `docs/DECISIONS.md`. This adds one to the number of attack cases the gate asks for.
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

**From the build of TINB4S08 (orchestrator, 23 December): the attacks on AI replies with assessment on.** The TINB3 attack cases of
`isolation/inbox.test.ts` take the lead binding away while they run, because their scripted model answers `inbox.reply` only. So they prove
nothing for a tenant that has AI replies and lead assessment on together, which is the normal case. Add one attack case that has both on, with
a model scripted per task (`inbox.reply`, `inbox.leads`): the texts of the TINB3 attacks (instructions in a customer's message, another
tenant's ids, a visitor with V's typed address) go through ingest, reply and assessment, and neither model call holds anything of another tenant
or of a person outside the scope, no reply and no record field carries it, and the `update_lead_fields` tool writes nothing. This adds one to the
number of attack cases the gate asks for (13 now).

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.70; `docs/design/part-36.md` 6, 13 L7
- `packages/server/test/isolation/inbox.test.ts` lines 1-60, 2430-2720 (`TINB2 attack 17` and the TINB3 attack pattern); `packages/server/test/inbox/widget/http-support.ts`
- `packages/permissions/test/matrix/part-36.test.ts`, `part-36-oracle.ts`
- `packages/server/src/inbox/leads/**`, `packages/server/src/inbox/leads-resolve.ts`, `packages/server/src/inbox/lead-scope.ts`, the lead procedures in `packages/server/src/procedures/inbox.ts`
- `docs/HOWTO.md` "Close a security finding"; `node tools/checks/findings.mjs` header (lines 1-40)

## Owns

- `packages/server/test/isolation/inbox.test.ts` (added cases), `packages/permissions/test/matrix/part-36*.ts`
- Repairs in `packages/server/src/inbox/**`, `packages/server/src/procedures/inbox.ts`, `packages/server/src/adapters/model.ts` (its `runModelSteps` only), and only as a new additive migration `3633_…` for the database, with tests under `packages/server/test/**`, `packages/db/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the test files of TINB4S02 to TINB4S08
  (`packages/server/test/inbox/leads/**` and `procedures/inbox-leads.test.ts`: add cases in the
  files this step owns or in new files, never edit theirs); applied migrations; `e2e/**`.

## Interfaces

- Reuse before port (rule 15): the existing suites (`isolation/inbox.test.ts`,
  `isolation-jobs/inbox.ts`, `isolation-inputs/inbox.ts`, `part-36.test.ts`) take the cases; no new
  suite. Line at the end of `docs/DECISIONS.md`: `- TINB4 (18 December 2026), TINB4S09: reuse
  existing isolation suites and the part-36 permission matrix instead of new suites: ...`.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- in that run the attack cases, `part-36.test.ts` and every test of the track pass; the report gives the growth of `isolation/inbox.test.ts` and `part-36.test.ts`, read from `.tmp/tinb4-verify-TINB4S09.json`, against the seconds after TINB2 was merged (30.3 s and 4.2 s, `autobuild/reports/TINB4mergeTINB2.md`; at most 20 s more together)
- `test $(grep -oE "it\(.TINB4 attack [0-9]+:" packages/server/test/isolation/inbox.test.ts | sort -u | wc -l) -ge 11` succeeds (distinct case titles)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (run them in the background)
- `node tools/checks/findings.mjs --closed TINB4S09`, `--schema` and `--report` exit 0
- the report names, per attack case, the line of code it guards, and holds `FINDINGS:` (or "none")

## Out of scope

- New features; the acceptance run (TINB4S10); no screen and no browser test (rule 16).

## For the reviewer: the independent whole-track review

You are the independent review of the whole track (`docs/REQUIREMENTS.md` section 12) and saw none
of the work. It would run on Fable and runs on Opus at high (`autobuild/CHAIN.md`, "Fable reviews
wait for the owner"). Form your own findings first; only then read the review reports of TINB4S01,
S03, S04, S06, S07a, S07b and S08 (`autobuild/reports/*.review.md`) to see what they covered.
Focus on what had no independent review (S02, S05, this step's attack cases and repairs) and on the
seams between steps, from `git diff origin/main --stat`:

1. The merge and the assessment: the merge's last step queues one assessment of the kept lead
   (S07b's line in `merge.ts`); a pending write of the merged lead is finished, never moved.
2. Both sweeper slices of `inbox/sweep.ts` (stale merges and open verified suggestions, S04;
   unknown lead writes, S07a): each bounded, of the run's tenant, and the job it queues finishes
   the work with the stored ids.
3. The reply commit (`inbox/ai/reply/commit.ts`): the queue lines of S07b run inside the reply's
   own change and never for another tenant's lead; TINB3's guarantees unchanged.
4. Conversation keys written by S07b (`recordConversationKeys`) and read by S03 (`resolveLead`,
   `ensureLead`) and `lead-scope.ts`: never proof, never copied into a lead's fields, never a
   `shared_channel_key`, never a step of a scope. And the scope itself (`TINB4-common.md` section 5):
   what S04 widened, what S06 and S07b leave out, one source of truth for a proven key.
5. The lead binding (S02) and the rules (S05): the binding can point only at the inbox's lead
   type; budgets in integer minor units; no fact without a quote counts.
6. Duplicates of main's code (a MUST): a second binding resolver, settings registry, model
   client, tool loop, quote check, money parser, ZIP or text helper, US state list, daily counter; each "reuse
   existing … instead of port" line in `docs/DECISIONS.md` true of the code.
Spot-check: for attack cases 1, 2, 5, 6, 9, 10 and 11, revert the guarding line, see the case fail,
restore it (name the line). Repair each defect with a failing-first test; record findings as above
(`"step": "TINB4S09"` when repaired). Your report lists the six points with what you checked.

## For the orchestrator

After this review, add one row to the track's `autobuild/FABLE_OWED.TINB4.md`, in its format: `|
TINB4S09 | independent whole-track review (merges, suggestions, lead writes, model input,
conversation keys, permissions) done on Opus at high; Fable second look owed | git log --oneline
--grep '^TINB4S09' |`. Copy the `FINDINGS:` lines of both reports into `autobuild/FINDINGS.md`.

**For the independent review of this step (23 December):** the reviewers of TINB4S01, S04 and S07a had read the builder's report before
forming their own findings. Review these three blind, from the code and the brief only, before opening any report: the tables and their
isolation (S01), `leads/merge.ts` (S04), `leads/write.ts` (S07a). For S07a look also at a lead whose stored status is no longer an
option of the bound field (can a publish cause that?): its write must not pass over won, lost or merged.
