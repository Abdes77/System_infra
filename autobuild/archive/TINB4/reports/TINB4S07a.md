STATUS: DONE

# TINB4S07a: lead writes (`writeAssessment`, member edits, ids first, the sweeper slice, KINB11)

`packages/server/src/inbox/leads/write.ts` writes an assessment to the bound lead record in the five
steps of the brief; `inbox/sweep.ts` has one more slice for writes nobody confirmed.

## Done when

- **Full `pnpm verify`**: second run, exit 0 (58,561 tests passed); see the `Verify:` line at the end. The first full run was red only in a file
  outside the track (`FINDINGS:` below); that file passes alone.
- **`write.test.ts`, short form (10 assessments)**: 23 tests pass. By item:
  - a member's (and staff's) value and clearing kept, over three later assessments:
    "keeps what a member / a staff set or cleared, for good"; the status: "keeps a member's status, ...";
  - won, lost, merged untouched, also when closed between the reading and the write, or after a crash:
    "never changes a lead that is won, lost or merged";
  - a crash before or after the record write, then a run: one history entry, the stored command id, the
    row confirmed: "writes once when a run dies after stored / saved";
  - a member edit between the crash and the retry: "keeps a member's edit made after a run died, ...";
  - the ingest's `last_message_*` between steps 1 and 4: "passes over a message the ingest stored meanwhile";
  - without `contactFacts`: "leaves the contact facts out ..., also of a write stored before";
  - the sweeper: "is queued again by the sweeper when nobody confirmed it for five minutes";
  - urgency that is no option, empty status, category `other`, a conflict at the first try and all three reruns, runs at the same time: one case each;
  - `pending_values` is null exactly when `writing_seq` is: asserted after every test for all tenants.
- **Time inside verify**: `write.test.ts` took 7.5 s (limit 20 s).
- **KINB11**: `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/write.test.ts`: 23 passed in 31 s,
  `KINB11 assessments=100 leads=20 edits: set=68 cleared=32; member values overwritten=0, duplicate leads=0, assessed values not written=0`
- **`pnpm check:no-crm-code`**: `no-crm-code ok: 1470 files`
- Existing tests: `inbox/leads`, `inbox/sweep.test.ts`, `isolation/jobs.test.ts`, `inbox/ai/reply`: 17 files, 439 passed, unchanged.
- The tests were tried against broken code: without the marks of members' fields 7 fail; without the status
  in every write, without the search for a write already made, and without the rule for a default status, 1 each.

## Deviations

- **A cleared field stays the member's for good.** Read by its words ("cleared since `written_version`"), the
  rule would forget the clearing after one more assessment. `written_values` holds `null` for a field a member
  or staff touched. The merge (`assessedFields`) already reads `null` as "not the inbox's".
- **Every write carries the status**, unchanged when the assessment does not set it, so a lead won, lost or
  merged meanwhile is a conflict and not merged over. One gap stays: a lead with an empty status on a type
  whose status is required (one from before the upgrade), when the assessment leaves the status alone. The
  store refuses an empty required value, so that write goes without the guard.
- **The category `other`** is decided in `leads/assess/assess.ts` (outside "Owns"), so that "qualified", score and
  reasons agree; the existing catalog text says that a person should review it. `rules.test.ts` is unchanged.
- **Also outside "Owns"**: `INBOX_LEADS_ASSESS_JOB` stands beside the merge job's name in `leads/match.ts`; `same`
  and `isEmpty` of `leads/merge.ts` are exported and used instead of copies.
- **Refused values**: a value the type refuses is left out and the rest written. A write that is refused as a whole
  answers `refused` (`error_code = 'refused'`), without a retry.
- **For TINB4S07b**: `writeAssessment` answers `{ state: 'written', version }` or `{ state: 'gone' | 'closed' |
  'conflict' | 'refused' }`; on `conflict` it queued the job itself. Options besides `contactFacts`: `actor`, `now`,
  `schemaOf`. An equal assessment is written again (for `assessed_at`); `assessment_hash` skips nothing.
- **KINB11 fixture**: an edit always changes the value, since a save of what is there already is no edit in the
  record's history. A member's status is `new`, `qualified` or `not_a_fit`: won and lost would end the
  assessments of that lead and have a test of their own. Name and status are required and are only set.

## Reuse

Rule 14 does not apply (platform-specific). Rule 15: ported from `lead-store.ts` and `store.db.test.ts`; record history,
`expectedVersion`, `commandId`, `commandIdOf` and the sweeper are reused. `THIRD_PARTY.md` has two rows,
`docs/DECISIONS.md` twelve lines (what was left out of the source included).

Skipped: none.

FINDINGS:
- F-TINB4-S07a-1: packages/server-admin/test/fleet/alert-rules.test.ts, "raises a computed month not applied 6 days after its end, within the window only" and "evaluates the rules through its deps and emails through alert.env", red in 1 full run (exit 1 in 1730 s), pass alone (12 of 12); the race with the credits tests that `autobuild/FINDINGS.md` (21 December 2026, T11E) names.

Verify: exit 0 in 1650 s
