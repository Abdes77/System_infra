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
  12. a visitor who opens 30 website chats at once past the daily AI limit gives staff 5 notices and one closing notice that
     says how many wait, never 30 emails; an email customer in that hour still reaches staff, and so does a website chat whose emergency
     the model marked before the limit (the cap is TINB4S08b's);
  13. the attacks on AI replies with lead assessment on (next paragraph).
  14. a stranger's mail with V's address in Reply-To, or as a forged From, merges nothing without a member, changes nothing of V's assessment
     and record, and gets nothing of V (TINB4S08c built the rule; the reply engine's part is the bundle's), with lead assessment, AI replies and
     a bound schedule on together: no booking tool, no turn at all for a From its receiving server calls forged, whose notice has a cap of 30 of its own (30 such mails hold back no other
     customer's notice), and which no assessment hears, also on a lead nobody has proven.
     The bundle's own cases (`TSCH2 attack …` of `isolation/schedule.test.ts`, "by email" of `schedule/calendars-flow.test.ts`) stay as they are.
  15. a forged contact form plants facts (budget, need, another phone number) on the lead before V proves to be there, and again after: members see
     them as `unconfirmed`, nothing V or a member said is overwritten, nothing automatic acts on them and nothing is sent to that number (TINB4S08d).
  16. a merge of two of A's leads moves the bookings of the merged one and nothing of B, also when B has a hold whose `caller_key` is the same id; a booking
     tool of a turn that began before the merge books nothing for the merged lead, and the kept one books no second meeting while one is ahead,
     and with two of them `cancel_meeting` cancels neither
     (`leads/merge-bookings.test.ts` has the same within one tenant; here through `inbox.leads.merge` and the job).
  Add cases where you find more; never loosen an existing one.
- `packages/permissions/test/matrix/part-36.test.ts` and `part-36-oracle.ts`: the qualification
  fields of `lead` (TINB4S01) are, for each CRM role, neither hidden nor read-only beyond the lead's
  own rights (the oracle says so in its header, as TINB3S09 did for `ai_state`), counted by K2.
- Repair what the cases find, each repair with the case that failed first. A defect you rate medium
  or higher goes to `docs/security/findings.json` under an id of this track, `F-TINB4-1` first (common
  file section 2), `"step": "TINB4S09"` with `closedBy` naming the test file that
  contains the id when repaired, else `"step": "open"` with a reason that cites its
  `docs/HUMAN_TODO.md` item (`9.3630` first, digits only) and `node tools/checks/findings.mjs --report
  --write` (`docs/HOWTO.md` "Close a security finding"); `docs/security/findings.lock.json` the same. The check of main is stricter
  now: the file of `closedBy` holds the id in its code or a case the finding names, and a case that a finding's `test` names
  (`TINB4 attack 11`) must stand in that file as a test that runs, not in a comment and not skipped.
- Problems outside this track, flaky tests outside it and timings near a limit go into your report
  under `FINDINGS:` (one line each, `F-TINB4-S09-<n>`: where, what); the orchestrator copies them into
  `autobuild/FINDINGS.md` (`autobuild/CHAIN.md` "Keep going"). They are not repaired here.
- F-TINB4-S08i-8 (inbox, reply job, low to medium, read and not run): a reply run whose worker dies in its last attempt, and that had booked nothing,
  leaves the customer's message without an answer and staff are not told. Show it with a test first; then staff are told once, by the notice for unanswered messages, whichever of job and sweep finds it.
- Also in this step: the open findings F-TINB4-S08i-2, -3 and -5 (low) and -4 (low to medium), unless TINB4S08i or a later step settled them
  (`docs/DECISIONS.md`): repair each, or say in the report why not. Their details come from the orchestrator, never into a file of the repository.


**From the build of TINB4S08 (orchestrator, 23 December): the attacks on AI replies with assessment on.** The TINB3 attack cases of
`isolation/inbox.test.ts` take the lead binding away while they run, because their scripted model answers `inbox.reply` only. So they prove
nothing for a tenant that has AI replies and lead assessment on together, which is the normal case. Add one attack case that has both on, with
a model scripted per task (`inbox.reply`, `inbox.leads`): the texts of the TINB3 attacks (instructions in a customer's message, another
tenant's ids, a visitor with V's typed address) go through ingest, reply and assessment, and neither model call holds anything of another tenant
or of a person outside the scope, no reply and no record field carries it, and the `update_lead_fields` tool writes nothing.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.70; `docs/design/part-36.md` 6, 13 L7
- `packages/server/test/isolation/inbox.test.ts` lines 1-80 and, found by their titles (the lines moved with the merge), `TINB2 attack 17` and `TINB3 attack 1` with the comment on the TINB3 pattern above it; `packages/server/test/inbox/widget/http-support.ts`
- `packages/permissions/test/matrix/part-36.test.ts`, `part-36-oracle.ts`
- `packages/server/src/inbox/leads/**`, `packages/server/src/inbox/leads-resolve.ts`, `packages/server/src/inbox/lead-scope.ts`, the lead procedures in `packages/server/src/procedures/inbox.ts`
- `docs/HOWTO.md` "Close a security finding"; `node tools/checks/findings.mjs` header (lines 1-40)

## Owns

- `packages/server/test/isolation/inbox.test.ts` (added cases), `packages/permissions/test/matrix/part-36*.ts`
- Repairs in `packages/server/src/inbox/**`, `packages/server/src/procedures/inbox.ts`, `packages/server/src/adapters/model.ts` (its `runModelSteps` only), and only as a new additive migration (`3639_…` or the next free one; `3630` to `3638` and `3734` are used) for the database, with tests under `packages/server/test/**`, `packages/db/test/**`
- With such a migration only, what main asks of a new tenant table or column: its line in `packages/server-admin/src/lifecycle/export-columns.ts` (`TENANT_COLUMNS`, or `COLUMNS_LEFT_OUT` with a reason; `packages/server/test/export/export-secrets.test.ts` fails without it), for a table its restore kind in
  `packages/db/src/tenant-tables.ts`, and `packages/db/src/schema/tenant.ts`. A test file that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`)
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the test files of TINB4S02 to TINB4S08
  (`packages/server/test/inbox/leads/**` and `procedures/inbox-leads.test.ts`: add cases in the
  files this step owns or in new files, never edit theirs); the test files of TINB4S08g and S08j; applied migrations; `e2e/**`.

## Interfaces

- Reuse before port (rule 15): the existing suites (`isolation/inbox.test.ts`,
  `isolation-jobs/inbox.ts`, `isolation-inputs/inbox.ts`, `part-36.test.ts`) take the cases; no new
  suite. Line at the end of `docs/DECISIONS.md`: `- TINB4 (18 December 2026), TINB4S09: reuse
  existing isolation suites and the part-36 permission matrix instead of new suites: ...`.

- Track TEVL2 already builds on `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`: builder and reviewer name every change to one of the five in their report under `SHARED WITH TEVL2:` (or "none").
- Nothing that sends to a customer or asks a model starts outside a job (`runJob`), and every job has an `account` (`waits`, `drops` or `records`: `packages/jobs/src/account.ts`), named at `defineJob` for a new job (the check `job-account`), for the older ones in `packages/server/src/jobs/accounts.ts`. A job that asks a model
  asks `refuseAiCall` first (`packages/server/src/ai/allowance.ts`: the month's tokens, then the day). The reviewer checks both for `inbox.leads.assess`, `inbox.leads.merge` and `inbox.reply`.
- A stored limit of 0 is a limit that allows none; "no limit" is a limit that is not there (`isLimitValue`, `packages/config/src/limits.ts`). An address is parsed with `parseUrl` of `@erp/egress` or `new URL` in a `try`, never `URL.canParse` (the check `url-can-parse`).

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- in that run the attack cases, `part-36.test.ts` and every test of the track pass; the report gives the growth of `isolation/inbox.test.ts` and `part-36.test.ts`, read from `.tmp/tinb4-verify-TINB4S09.json`, against the seconds after TINB2 was merged (30.3 s and 4.2 s, `autobuild/reports/TINB4mergeTINB2.md`; at most 20 s more together)
- `test $(grep -oE "it\(.TINB4 attack [0-9]+:" packages/server/test/isolation/inbox.test.ts | sort -u | wc -l) -ge 16` succeeds (distinct case titles)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (run them in the background)
- `node tools/checks/findings.mjs --closed TINB4S09`, `--schema` and `--report` exit 0
- the report names, per attack case, the line of code it guards, and holds `FINDINGS:` (or "none")

## Out of scope

- New features; the acceptance run (TINB4S10); no screen and no browser test (they come in the track's second run, common file section 7).

## For the reviewer: the independent whole-track review

You are the independent review of the whole track (`docs/REQUIREMENTS.md` section 12) and saw none
of the work. Form your own findings first; only then read the review reports of TINB4S01,
S03, S04, S06, S07a, S06b, S06c, S06d, S07b, S08, S08b, S08c, S08d, S08e, S08f, S08g, S08h, S08i and S08j (`autobuild/reports/*.review.md`) to see what they covered.
Focus on what had no independent review (S02, S05, this step's attack cases and repairs) and on the
seams between steps, from `git diff $(git merge-base origin/main HEAD) --stat` (the last main merged into this branch, which holds TINB2 and the bundle with the booking tools; what is
theirs is not yours to review, but how the two were joined is, at both merges: `autobuild/reports/TINB4mergeMain.md` (d156b873f) and
`autobuild/reports/TINB4mergemain2.md` (44bf6a0d12), point 7):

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
7. The merges with main: `ai/reply/{job,generate,handoff,claim}.ts` (a marked message, the cap, an emergency in a mail that proves nobody, the tools after hours),
   and the bookings of a merged lead (`moveCallerHolds`, `leadMergedAway`, the order of the locks in step 2 of `leads/merge.ts`);
   at the second merge the `account` of the two lead jobs, the month's AI quota before a model call, and who is told of a sender's proof (`inbox/leads.ts`).
Spot-check: for attack cases 1, 2, 5, 6, 9, 10, 11 and 16, revert the guarding line, see the case fail,
restore it (name the line). Repair each defect with a failing-first test; record findings as above
(`"step": "TINB4S09"` when repaired). Your report lists the seven points with what you checked.

## For the orchestrator

Hand the builder the details of F-TINB4-S08i-2 to -5 (item above). After the review send the head to track TEVL2 (chain E).
The review runs on Fable at high (permissions and isolation). Only if it had to run on another model,
add one row to the track's `autobuild/FABLE_OWED.TINB4.md`, in its format: `|
TINB4S09 | independent whole-track review (merges, suggestions, lead writes, model input,
conversation keys, permissions) done, on the model that `autobuild/state.json` names | git log --oneline
--grep '^TINB4S09' |`. Copy the `FINDINGS:` lines of both reports into `autobuild/FINDINGS.md`.

**For the independent review of this step (23 December):** the reviewers of TINB4S01, S04, S07a, S08 and S08c had read the builder's report before
forming their own findings. Review these five blind, from the code and the brief only, before opening any report: the tables and their
isolation (S01), `leads/merge.ts` (S04), `leads/write.ts` (S07a), the lead procedures and `scanReturned` (S08), what an email's sender proves for merges, assessments and the lead's name
(S08c: `leads-resolve.ts`, `lead-scope.ts`, `ingest.ts`, `leads/{job,jobs,match}.ts`). For S07a look also at a lead whose stored status is no longer an
option of the bound field (can a publish cause that?): its write must not pass over won, lost or merged.

**Added on 25 December 2026.** The reviewer of TINB4S08d had the builder's report before its eyes, too: review what an unproven email's facts may do blind as well (`leads/{unconfirmed,write,merge}.ts`, `ingest.ts`, the contact details of `ai/reply/generate.ts`).
Two rules of the board for the whole track: a procedure that answers about a DRAFT configuration (does `inbox.settings.bindLeads` or the qualification settings?) judges with the rights the draft gives, and writes no second rule (order 449); and a list that pages
records sorted by `createdAt` or `updatedAt` gives wrong pages until the keeper repairs the record store (orders 448 and 450): name any such list of this track, and repair nothing in `packages/records`.
