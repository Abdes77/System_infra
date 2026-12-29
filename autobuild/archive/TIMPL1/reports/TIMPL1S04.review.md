# Review of TIMPL1S04: Staff permission and procedures

No fault found in the product code. Two tests claimed more than they asserted; both are fixed in
`packages/server-admin/test/intake-profiles/publish-check.test.ts`, the only file changed.

Verify after the review: exit 0, 1770.9 s

## Found and changed

1. **Medium, honest test.** `KIMP54: 5,000 wrong bodies are refused by the check, each for its format` accepted any issue whose path starts with `body`. The later step that looks keys up in the template has such paths too (`unknown_template`, `unknown_type`, `unknown_field`), so a hole in the format was hidden by it. Shown: with `keySchema` changed to a plain `z.string()`, the old test passed; the new one fails for `bad_key`, `long_also`, `long_field_key`, `long_match_key`, `long_template` and `long_type_key`. An issue whose code starts with `unknown_` now counts as "refused for something else". The present code passes, so the builder's claim and counts (5,000 and 40) hold.
2. **Low, honest test.** The title "a type or a field that was removed is none, and its label is no familiar word" had no assertion for its second half. A removed object keeps its key and has no label, so the title now says key, and the case asserts it: "last seen" must be confirmed once the field `last_seen` is removed. Shown: it fails when removed objects count as familiar.
3. **Low, speed of the test in point 1.** It worked out the same list of familiar words 5,000 times and took 22.6 s in the builder's full run, against its limit of 60 s. The list is now made once: 5.2 s in the full run. Number of bodies, seed and limit are unchanged.

Each fault put into the source for these proofs was taken out again before the full run; `packages/server/src` and `packages/server-admin/src` have no change.

## Checked, no change needed

- The merge of TIMPK (`1c7b6524a` against `2ecd60f8e`): every file of the step is identical, except `autobuild/state.json` and `docs/DECISIONS.md`, which only gained lines; the ten TIMPL1S04 decisions are there.
- Permission: all eight procedures name `intake.profiles`; `support` is refused on each; the pinned lists and both catalogs have it.
- Lock order: `platform.intake_profiles_lock()` is the first statement of all four changes, then the offer, then the profile, as in `intake_profile_withdraw`; state is read in later statements.
- Tenant boundary: `tenant_id` and `offered_by` are never selected. Text is shown only through `readLearnedBody` and `headerIssue`. Issues hold paths and codes.
- The check of a publish: its order is that of the brief, it reads the newest published version of the template and never a draft, and both comparisons are of sets.
- Audit: strict inputs, `confirmHeaders` redacted, the row written in the transaction of the change, ids and codes only.
- Cursors, paging, conflicts, replace and join, the retired profile that keeps its text; no stub, no screen, no copied file, so no row in `THIRD_PARTY.md` is due.

## Known, left as it is

- When an offer joins without `replace`, the ignored `name` is not checked and the audit keeps it as typed (the builder's report says so; the brief asks for "ignored").
- A name such as "Acme 070 123 45 67" passes: `headerIssue` calls it `digits`, and the brief refuses a name only for `email`, `url` and `phone`.
- Reading and listing a body near 64 KB took 50 to 100 ms here. A page of 50 such offers would hold the staff server for about 2.5 to 5 s (calculated, not measured). It needs a workspace's server that sends such bodies on purpose.

## Checks run

- Full `pnpm verify` after the last change: exit 0; 64,509 tests passed, 48 skipped, none failed. Log and JSON replace the builder's in `.tmp/timpl1/`.
- The step's gate, after that run: `report`, `verify`, `kept`, the catalog and decision check, `cases` (attack 22, publish-check 10, procedures 25) and the pinned lists (69 tests) passed. `static` passed before the full run, on the same code.
- `pnpm test packages/server-admin packages/api-contract-admin` **failed the first time** (2 of 1,334) and passed the second time (1,327 passed, 7 skipped), with no change in between. Both failures were in `packages/server-admin/test/fleet/alert-rules.test.ts` (`credits_pending`), which also passed alone three times. It is outside this step and already in `autobuild/FINDINGS.md` (T11E, TADT) as a race with the credits tests, not repaired. The gate runs this command and can meet it again.
- The builder's first full run had one failure in `packages/server/test/isolation/cross-cutting.test.ts` (`branding.get` moved to B by the preview parameter gave no logo). It did not come back in the two full runs since. I did not find its cause; it is a tenant isolation test, so it deserves a look by its own track.
- `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. `packages/intake` and `.dependency-cruiser.cjs` are unchanged by the step.

Frozen files changed: none.
