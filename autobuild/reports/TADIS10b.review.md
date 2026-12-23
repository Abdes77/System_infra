# Review of TADIS10b: Receipts and the cursor

Three problems found; two fixed in code with a test, one closed by a written contract.

## Found and changed

1. **Serious: a lead could be lost for good.** `endRead` of a read with an end of its own (`to_at`) set `last_complete_at` to that
   end even when the read had begun later than the place up to which all was read. A skipped place that is tried again (Q41.1624)
   is such a read. Two orders lost leads: (a) a lead held back at 08:20 set `last_complete_at` to 08:20, the skipped place
   08:40 to 08:41 was tried again, the next read began at 08:41 and the held back lead was behind it; (b) after `rereadFromHold`
   (null) the same retry set its own end, and the time since the hold was never read for the form just made readable.
   Now such a read moves `last_complete_at` only when `from_at` is no later than it, or than `hold_since` while it is null.
   Test: "a read of a later range does not jump over what was not read before it".
2. **Moderate: the daily read could be skipped for a day.** `takeRead` counted a stopped read as the daily one when it began early
   enough, without looking at its end. A stopped retry of an old skipped place then set `deep_at`, though the seven days were not
   read. Now its end counts too. Test: "does not count a stopped read of an old range as the daily one".
3. **Moderate, a rule for the callers, no code can see it here:** while `last_complete_at` is null, the check of `lastCompleteAt`
   cannot notice a `rereadFromHold` between the caller's look at the forms and `takeRead` (null before and after). A caller that
   lists the readable forms before it takes the read would leave the new form's leads at the platform. The comment of `takeRead`
   now says that the forms are looked up after it. The order in the brief of TADIS10c (after each answer) is right.

With both fixes taken out, exactly the two new tests fail; restored afterwards.

For TADIS11b, from finding 1: a main read cut at skipped places must be one read with `to` null that keeps its range in `narrow`
(as the builder's report says), never a chain of reads with an end: a later link of such a chain does not move `last_complete_at`.
And `endRead` can only see that the cursor is null, which is also so before the first page, after `restartRead`, after
`saveNarrow` and after a kill between the last page and the end: the loop must store a page before it ends a read.

## Checked, nothing to change

- Kills between any two transactions, two workers, an expired lease whose run still writes, a commit whose answer is lost, a lead
  held back on an earlier page, a restart, a form made readable at each point: read in the code and against row locks at read
  committed. In a temporary test file, removed again, 200 further seeded histories with `restartRead`, `noteFailure` and
  `dropAnswer` mixed in: every lead one receipt and one job.
- Receipt, job, `not_taken`, `held_back_at` and cursor are in one transaction; a stale page rolls all back, its counts too.
- Times given to the row are cut to milliseconds by the driver, so `asked_at` and `from_at` compare equal; the lease goes as text.
- Lock order (forms, read, receipts by key) against `rereadFromHold`: no cycle.
- Tenant: every statement has `tenant_id`; another tenant's receipt reads as not found; the box is bound to tenant and receipt.
- No value of a lead in audit, events, job payloads or errors; no secrets; no name of TADS, TADK or TADH.
- Tests assert what they say; no stub; no copied file, so no row in `THIRD_PARTY.md`; no frozen contract file changed.

Known and left: `not_taken` can count twice after a kill between the last page and the end (the builder's DECISIONS line).

## Commands

- `pnpm test packages/server/test/advertising/leads/`: 8 files, 339 tests passed (the step's two files included).
- `tadi-checks.mjs free`, `attacks TADIS10b`, `scope TADIS10b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full verify: not run, as told; the joined run covers these changes.

Changed after the full run:
- `packages/server/src/advertising/leads/reads.ts`
- `packages/server/test/advertising/leads/reads.test.ts`
- `docs/DECISIONS.md` (two lines at its end)
