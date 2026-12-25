# TINB4: hand-over (keep current; faults not repaired in main: number, area, severity only, the repository is public)

Branch `claude/final-build-tinb4-e` (chain E, copy of `claude/final-build-tinb4`, never push to that one). The state is `autobuild/state.json`; the order of work is `autobuild/plan.json`; `autobuild/ORCHESTRATOR.md` is the loop.

## To go on
1. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.
2. `node autobuild/ab.mjs takeover --lean` (another session) or `resume`, then `start`. Do what it prints.
3. The reviews of S08e, S08f and S09 run on the stronger model, by an agent that sees neither the builder's report nor chain F's reports before its own findings. Say so in its prompt and give it the diff without `autobuild/reports`.
4. If a build would escalate to that model (attempt 3), start it on Opus: `COORDINATION.md` section 13.

## Steps left (after S08e)
S08f (three repairs: email threads, website bookings, notices), S08i (a meeting whose message never left, and F-TINB4-S08e-1, -2, -5 to -8; their details are with the chain session, not here), S08g (storage limit of files from outside), S09 (attack cases, permission matrix, blind whole-track review), S10 (acceptance), S11 (documents), closing.
- When S09 is reviewed: send the head at once, chain F's TEVL2 waits. Send every change of `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` or `ReplyContext`.

## The merge of main (at closing, by a builder on Opus, with an independent review)
- TUI17 (226) meets this branch in `contract/inbox.ts`, `inbox/ai/drafts.ts`, `inbox/leads.ts`, `procedures/inbox.ts`. `senderProven`: keep BOTH restrictions (ours: staged, outbound, no email, a mailbox not believed; theirs: a caller from whom message text is hidden).
- Right after it cherry-pick 6aaa9b1a4 (`claude/final-build-tevl2-f`, never merge that branch; read and found right on 25 December): CRM import profiles onto our `status` and `address`. Run `tools/seed/crm-profiles.test.ts` and `crm-exports.test.ts`.
- K1 is stricter: tenant migrations 3635 and 3636 are ours; platform 4030 to 4034 are main's. Our tables need entries in the fingerprint of `whole.ts`. `json-types` checks every `postgres(` call. Every `fc.assert` is awaited. `tracks/part-*.json`: own side, main's `priority`.
- The restore renumbers record versions: test what an assessment does with a restored lead (`written_version`, `pending_base_version` of `tenant.inbox_lead_assessments` hold versions of the lead record).
- `defineJob({ account })` when it is in main: `inbox.leads.assess` waits, `inbox.leads.merge` records. `finance.tax` stays last-but-ours in the feature list (main's keys first).
- `pnpm install --frozen-lockfile` before `pnpm check`; `git fetch --unshallow origin main` before `frozen --reviewed`; one test run before `prune-test-tenants`. The KINB9 test file: main's side.
- No suite is added to the core list of `tools/accept/suites.json`; no limit or cap is changed.
- After the pull request is open, nothing is pushed until the chain session writes "at the head".

## Waits
- Three screens (assessment panel with "Assess now", possible duplicates with the merge dialog, lead qualification settings) wait for TUI17 and TUI01: a second run of this track. The closing report names them as open.
- `lead.address` is one line of text: a street of several lines needs joining in the future load of the import.
