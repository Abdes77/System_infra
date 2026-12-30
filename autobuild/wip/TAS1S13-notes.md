# Notes for TAS1S13, from the reviews of the steps before it

Collected by the track's session; they belong to the brief `autobuild/steps/TAS1S13.md`. Each is judged, and repaired where it can be proved, with a test.

1. Finding TAS1-V3 of `autobuild/FINDINGS.md`: a change of a file field on a saved record cannot be proposed (`file` in `assistant/names.ts` calls `files.info` without its `fieldId`).
2. Review of TAS1S08: a cancel, or the switch turned off, that comes during the last look before a save (`mayStillSave`, several reads long) is not seen.
3. Review of TAS1S08: a press beside the switch's own call can leave an audit row `ai.action_auto` with `decidedBy: 'user'` (found by reading, not reproduced).
4. TAS1S08: a turn killed right after its transaction that nobody continues leaves a `running` row that can be confirmed and not dismissed.
5. TAS1S07: a name without quotation marks is saved unasked beside a name that has two words more ("Sol" beside "Sol Syd AB"); one word more is asked (rule 9 of the frozen injection cases). Say whether that is right to ship.
6. Review of TAS1S05: the test that no read row asks an outside system does not catch a DNS query.
