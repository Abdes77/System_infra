STATUS: DONE

TINB4S11, documents. Written on a93aeb9aae and laid on the merge of main c504fa1d67 (`TINB4mergemain6.md`), after
main's sections; reviewed (`TINB4S11.review.md`) and corrected. Finished on 31 December 2026 with the readings of TINB4S10 and TINB4S10a.

Verify: every job green, GitHub run 52972691710 on 03f784fbbd890d649bef3bff68a4e52de17bbc8b

That commit holds every document of this step except what the next section names; no code, test, tool or configuration
changed after it. So the run is shared with TINB4S10a (board order 1214), and the later text is proven by the gate's
`check`, `lint`, `typecheck` and document checks only.

## Finished on 31 December 2026 (by the track session, `docs/BUILD_REPORT.md` only)

- The 16 rows of readings are filled; the line above the table names both steps.
- Two rows added to the table of suites: `test:e2e` fail (TINB4S10's reading) and `test:pwa` fail (main's own entry, not run here).
- These 17 lines were replaced, not added. The brief's "0 deleted lines" counts against HEAD, so it does not show them
  once they are committed; `git diff fed6c06836 -- docs` does: only the rows with `TINB4S10-READING` and the line above
  the table were taken out.

## Written (added lines only; `git diff --numstat`: 0 deleted)

- `docs/ARCHITECTURE.md`: "## Lead matching and qualification in the inbox (track TINB4)", at the end.
- `docs/HOWTO.md`: "## Bind the assessment map", at the end.
- `docs/RUNBOOK.md`: "## Inbox leads: an interrupted merge" and "## Inbox leads: an assessment that does not appear"
  at the end; a line under "## Inbox: personal data and deleting a tenant"; a paragraph at the end of
  "## Restore one tenant to a past moment".
- `docs/BUILD_REPORT.md`: "## Final build, track TINB4" with "### Screens still open".
- `docs/DECISIONS.md`: four lines at the end (S08f, S08j, the merge of main, the plan line).
- `THIRD_PARTY.md`: no change; already complete.

## Done when

- Full verify: the `Verify:` line above.
- The three headings: written as the brief spells them.
- `inbox.leads.assess` in ARCHITECTURE; "Screens still open" names `inbox.leads.suggestions.list` and
  `inbox.settings.bindLeads`: yes.
- THIRD_PARTY: 16 files under `inbox/leads/` (src and test) name the source, each has its row; no empty cell found.
- `grep -c '^- TINB4.*reuse existing .* instead of port' docs/DECISIONS.md`: 24.
- `report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report`, `pnpm check:licences`: exit 0 each. The first was red
  before, on main too; the merge put it right.
- `git diff --numstat` against the merge: 0 deleted lines in the five documents.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`; `contract.test.ts` and `tools/checks/test`: exit 0 each.

## Reuse lines checked against the code (paths under `packages/server/src/`)

| Step | Where the reuse is seen |
| --- | --- |
| S01 | `templates/crm/objects/lead.json:295` (fields on the lead type); `packages/db/migrations/tenant/3630_inbox_leads_ai.sql:122-128` (`inbox_ai_turns`) |
| S02 | `inbox/leads/settings.ts:24-26` (`packFor('US')`); `binding/by-keys.ts:80,241,264`; `inbox/leads/settings.ts:18` (zod parts, `issuesOf`) |
| S03 | `inbox/leads/match.ts:33-40,213` (`leadsHolding`, `normalizeKeys`) |
| S04 | `inbox/leads/merge.ts:54,72,79,907` |
| S05 | `inbox/leads/assess/text.ts:5-6`; `inbox/leads/assess/service-area.ts:16,85` |
| S06 | `inbox/leads/fields.ts:20,26,27,32,417,537-545`; `inbox/ai/reply/generate.ts:611`; `packages/server/test/inbox/leads/lead-fields.test.ts:15` |
| S07a | `inbox/leads/write.ts:465` (`store.history`); `inbox/sweep.ts:47-49` |
| S07b | `inbox/leads/job.ts:58,66,120-123`; `inbox/ai/reply/commit.ts:404` |
| S08 | `inbox/leads/api.ts:18-19,72,173,254`; `inbox/leads.ts:803` |
| S08c | `inbox/email/sender-proof.ts`, migration 3618 |
| S08f (new) | `schedule/booking-callers.ts:45,253` |
| S08g | `inbox/storage.ts:12-15` |
| S08j (new) | `inbox/leads.ts:285`; `inbox/leads/api.ts:129` |
| S09 | `packages/server/test/isolation/inbox.test.ts:69`; `packages/permissions/test/matrix/part-36.test.ts:22` |
| merge of main | `notifyAll` in `inbox/{signals,routes}.ts`, `inbox/email/poll.ts`; new: `inbox/leads/merge.ts:64,766` (`moveCallerHolds`) |

No wrong line found among the existing ones.

## Duplicate found

For the chain session: `packages/server/src/inbox/leads/same.ts` (`same`, TINB4S08d; used by `write.ts`,
`merge.ts`, `unconfirmed.ts`) is a deep comparison of stored values that main already has twice:
`sameValue` of `packages/records/src/store/merge.ts:31` and `same` of `packages/config/src/ops.ts:356`. Neither is
exported by its package, so reusing one needs an export line. Low: a few lines of glue, no behaviour differs.
This was not a full duplicate search of the track.

## Where the brief and the code (or the files) disagree

- Reviews on Fable: the brief names S08e, S08f, S08j, S09. S08j and S09 ran on Opus and are owed
  (`autobuild/FABLE_OWED.TINB4.md`). S08e and S08f on Fable rest on `autobuild/handoff/TINB4/HANDOVER.md:39` and
  `handoff/TINB4/next/NOTES.md:72`; their review reports name no model, and the commit trailers of both name Opus
  (the session's trailer, `autobuild/plan.json` `commit_trailer`). Worth a look by whoever knows.
- The brief's plan line ("the plan builds on sonnet and opus only") is not true: `models` of `plan.json` holds
  fable. Written instead: builders never run on fable.
- Migration 3639 exists beside 3630 to 3638 and 3734.
- `docs/ARCHITECTURE.md` section 10 says `inbox.leads.settings.set` answers as `inbox.ai.settings`
  `{ settings, version, issues }`; the contract's output of `set` is `{ settings, version }`
  (`packages/api-contract/src/contract/inbox.ts`). The new table follows the contract; the old row is left.
- S09, its reviews and the merges mergemain4 and -5 hold no `UI_DEFERRED:` line, so none of theirs is in the table.
  S09's note for the web client (`lastInboundAt` null) is a sentence under the table. The S06c row is in (the brief's
  list does not name S06c; its report has a "Row for `UI_DEFERRED`"), with a sentence that its "no procedure saves"
  is out of date.
- The readings table has rows for KINB13, KINB1, kpi:ai and the gate checks too, which TINB4S10's brief records.

Skipped: no live check belongs to this step.
