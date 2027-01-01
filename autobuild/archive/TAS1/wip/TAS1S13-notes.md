# Notes for TAS1S13, from the reviews of the steps before it

Collected by the track's session; they belong to the brief `autobuild/archive/TAS1/steps/TAS1S13.md`. Each is judged, and repaired where it can be proved, with a test.

1. Finding TAS1-V3 of `autobuild/FINDINGS.md`: a change of a file field on a saved record cannot be proposed (`file` in `assistant/names.ts` calls `files.info` without its `fieldId`).
2. Review of TAS1S08: a cancel, or the switch turned off, that comes during the last look before a save (`mayStillSave`, several reads long) is not seen.
3. Review of TAS1S08: a press beside the switch's own call can leave an audit row `ai.action_auto` with `decidedBy: 'user'` (found by reading, not reproduced).
4. TAS1S08: a turn killed right after its transaction that nobody continues leaves a `running` row that can be confirmed and not dismissed.
5. TAS1S07: a name without quotation marks is saved unasked beside a name that has two words more ("Sol" beside "Sol Syd AB"); one word more is asked (rule 9 of the frozen injection cases). Say whether that is right to ship.
6. Review of TAS1S05: the test that no read row asks an outside system does not catch a DNS query.

From chain F, 31 December 2026:

7. Work begun on this step and never reviewed: `autobuild/handoff/TAS1/TAS1S13-wip-not-reviewed.patch` (F-TAS1-01 to -04, each with a test). Apply it first (`git apply --exclude=docs/DECISIONS.md --exclude=autobuild/archive/TAS1/wip/TAS1S13-notes.md`; take its lines of these two files over by hand), then judge it as if somebody else had written it. Which questions its author answered is not known: answer all thirteen.
8. `autobuild/archive/TAS1/wip/TAS1-points.md` was checked against the code by a second reader (47 met, 7 partly: S13, S21, P14, S25, P3, P6, P11). Take the table over; look yourself at the seven, and give each its line in DECISIONS or its repair.
9. Tests that prove less than their title: turn-autosave:594 and :638, turn-proposals:497 and :733 (calls one after another, not in one step), turn-tools:704, grounds:507 (the patch adds the DNS watch), turn-resume:787, turn-yes:409, turn-stop:673; S23 has no test of a save followed by a refusal of the model. Repair those that guard a save, a permit or the stop; say of the others why they may stay.
10. The merge of main ac70546ee (reviewed: `autobuild/archive/TAS1/reports/TAS1mergeF1.review.md`) belongs to what is read: `ai/shown.ts`, `adapters/model.ts`, the chat's card in `packages/blocks`.
11. **The full `pnpm verify` of the brief is not run by the builder** (order 1031: GitHub's complete run on the pushed head stands for it; the session starts it after the review). The report carries the line `Verify: open, GitHub's run (order 1031)` in its place. Everything else under "Commands" stays: the step's tests, `kpi:k1`, `kpi:k2`, typecheck, lint, check. Run independent parts beside each other, but a KPI alone.
12. The repository is public: the way to use a fault that is still open in `main` is not written into any file; name it to the session in the last message only.
