# Review of TINB4S07a: lead writes

**This review was not blind.** The brief says not to open `autobuild/reports/TINB4S07a.md` before the reviewer's
own findings are written down. I printed it in the same command as the brief, so I had read it before the diff.
I treated its claims as unproven and checked them against the code, the store's merge rule and tests of my own,
but the independence the brief asks for was not met. The Fable second look (`FABLE_OWED.TINB4.md`) should not
count this review as an independent one.

## Problems found and repaired

1. **Serious: a lead with an empty status had no guard (the orchestrator's first item).** When the assessment set
   no status, the store refused the empty value and the write went on without a status, so it could pass over a lead
   won, lost or merged at that moment. The status of a new lead (the field's default, else the first option the
   binding gives no meaning) is now written, as the inbox's own value. Where the field may be empty and a member
   cleared it, it stays empty; if the type requires a status again later, it gets one that stays the member's.
   Test: won, lost and merged, between the reading and the write and after the write was stored; it also asserts
   that each write tried carried a status. Red on the step's code.
   The builder's case "reads an empty status as a new one" expected an empty status; it now expects `new`.
2. **Serious: a new binding could overwrite a member's clearing (second item).** Members' edits were marked only
   for fields bound at that moment. A field a member cleared before it was bound was filled by the first
   assessment after a new binding. Every field a member or staff touched is now marked. Red on the step's code.
   A merge was right already; a test now shows that members' values on either lead survive it.
3. **Medium: every equal assessment added a version to the record's history (third item).** Confirmed. An
   assessment that would change nothing but `assessed_at` now writes no record while the last one is less than an
   hour old. Values are compared as the store keeps them (an email in lower case), and a member's edit in between
   is not forgotten. Two tests, both red on the step's code.
   The assessment row had no `assessed_at`, so migration `3633_inbox_lead_assessed_at.sql` adds it (additive, with
   the Drizzle column). `last_run_at` could not serve: moving it after the history was read would let the fold of
   TINB4S07b drop a message.

The test helper's clock now moves two hours per assessment, so the existing cases still confirm a write each time.
Three lines at the end of `docs/DECISIONS.md`. No frozen contract file changed, no file copied.

## Checked, no change needed

- KINB11 follows the fixed fixture: 100 assessments, 20 leads, each after a set or clear of a random mapped field.
- Writes go only to the bound lead type of the run's tenant; `InboxTypeNotBoundError` otherwise.
- Command id, values and base version are stored before the write; a repeat finds its version by `commandIdOf`.
- A conflict drops the write and works it out again, at most 3 times, then queues the job 60 s later.
- Category `other`: not qualified, status left, the reason is catalog text. Urgency that is no option is left out.
- The sweeper slice is bounded, re-checked in its change, ids only in the audit. Two `THIRD_PARTY.md` rows.

## Left as it is

- A lead whose stored status is no longer an option of the field is still written without the status, so without the
  guard. I did not check whether a publish can leave such a value.
- The sweeper asks again every 5 minutes, without a growing wait, for a stored write whose job never runs (for
  example `inbox.ai.leads` switched off after a crash). For TINB4S07b to weigh.
- A clearing a member made on the merged lead does not carry over to the kept lead.
- For TINB4S08: read the time of the last assessment from `assessed_at` of the row; the record's can be an hour old.

## Commands

- `pnpm test packages/server/test/inbox/leads/write.test.ts`: 28 passed.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/write.test.ts`: 28 passed in 30 s; `KINB11 assessments=100
  leads=20 edits: set=68 cleared=32; member values overwritten=0, duplicate leads=0, assessed values not written=0`.
- `inbox/leads`, `inbox/sweep.test.ts`, `isolation/jobs.test.ts` and three table tests of `packages/db`: 19 files, 499 passed.
- Three of the repairs were removed one at a time (a cleared status stays the member's, marks of unbound fields, comparing stored forms): one case red each.
- `--only typecheck`, `--only lint`, `--only check`: ok. `pnpm check:no-crm-code`: ok, 1470 files.
- The full verify ran once after the last code change: 58,566 passed.

Verify: exit 0 in 1702 s
