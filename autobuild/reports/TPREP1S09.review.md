# TPREP1S09 review: The record goes, and a checklist is erased

No fault found in the product code. The check that guards the lock had two holes, which are closed, and the races of an erasure were not tested, which they now are. The builder's full verify no longer covers this tree: `tprep1-checks.mjs report TPREP1S09` exited 0 before my changes and exits 1 now. I did not repeat the full verify, as asked.

## Found and changed

1. **The check `checklist-erase-mark` could be passed without meaning to hide anything (medium: a guard, no wrong code in the tree).**
   - PostgreSQL takes the name of a setting in any case. I tried it: `set_config('ERP.Checklist_Removal', …)` sets the mark. The check compared small letters only.
   - In SQL, two dashes inside a string were read as the start of a comment, so a mark later on that line was not seen.
   - Changed: `tools/checks/checklist-erase-mark.mjs`, and two more lines in the planted migration. The old check misses both lines, the new one finds them.
2. **No test showed an erasure beside a save, a lock, an attachment or another erasure (minor: missing tests, the code is right).** Added, with real locks:
   - `erase.test.ts`, "at the same time as another change", three tests: an erasure that waits for a save takes what was saved; one that waits for a lock or an attachment goes on; a save, lock, attachment or second erasure that waits for an erasure finds nothing and writes nothing.
   - `gone.test.ts`: a checklist erased while the 30-day job looks at it is removed once, as an erasure.
   - With the lock on the checklist taken out of `access.ts`, all four are red, and so is one of the builder's. `access.ts` is back as it was.

The four new test names are not in the count baseline. They are additions, so nothing is lost by it.

## Judged by name

- **(a) `attach.ts`, outside "Owns": right and needed.** The deletion of a record looks for checklists once, so one attached afterwards would stay for good. `attachHeld` refuses a deleted record with its row held. It takes no lock out of order, because the calling module must hold its records already, and a deletion never waits for a checklist. Exporting `holdThoseOf` changes nothing.
- **(b) The line in `NEVER_REACTS`: right.** The job takes `record.deleted` only, which no save writes, and it writes no record. Its reaction answers no, and the line names that one topic.
- **(c) The way past the lock: three callers, all sound.** `removeChecklistRows` is called by the erasure, by the 30-day job (only when every record is gone, asked again under locks) and by `removeDraft` (which refuses a locked checklist under the lock). The mark holds for one transaction, is switched off before the caller goes on, and allows deleting only, no change. **What the check cannot see:** a name put together from pieces, and a new file that imports `removeChecklistRows` or `eraseRows`. Such an import needs a reviewer's eye.
- **(d) Who may erase: as the brief says.**
  - A person needs `manageMembers` and read on one of the records. Without the grant: `FORBIDDEN`. Without read, for an unknown id and for another company's id: `NOT_FOUND`.
  - The right to change the record does not replace the grant. An API key is refused.
  - A support session has the rights of the person it entered (design section 7). The audit row keeps the staff id; `preparation_erasures.by` holds the person's id only.
- **(e) Races: none found.**
  - Attach against delete: both orders tested by the builder.
  - Restore against the job: the job holds the records and asks again.
  - Save, lock and attach against erase: the new tests. Completing is part of a save and takes the same lock.
- **(f) Audit rows and events: ids, type ids, versions, counts and codes only.** The reason is checked against a pattern before anything is written. A module could still pass a name in small letters as its code; no pattern can stop that.

## The 14 lost test names: settled, none to bring back

I ran the comparison again with the builder's moves: the same 14. Each is absent from main at 76bcacd23a too.

| Names | What git shows |
| --- | --- |
| 7 of `market/test/text.test.ts` ("linear work") | File and `packages/market/src` are the same as in main; the words are nowhere in main's `packages/market/test`. `speed.test.ts` counts the work there |
| 2 of `connectors/call.test.ts` | File same as main; both titles stand in `call-locks.test.ts`, in main and here |
| 1 of `vcard.test.ts` | File same as main; it is now "is linear in a long parameter name of …" |
| 1 of `inbox-unread-cursor.test.ts` | File same as main; a7399df985 replaced it with a stricter case: that member is refused the whole list |
| 1 of `contract.test.ts`, 2 of `tenant-tables.test.ts` | Second titles of tests that still run. Main and this branch each have one test with its own list or number in the title; the merged baseline held both |

I also looked at the 39 renames in the moves file. Every new title is in the new baseline. All but three are in files that are the same as in main; those three are the contract and tenant-tables titles again.

## Left as it is

- **A saved conversation with the assistant can still quote an answer** after an erasure. The assistant may read `checklists.get`, and its conversations stay until they expire. The design names no eraser for it. This is for S10 or part 12 to decide.
- **A checklist whose only record is deleted cannot be erased by a person** until the 30 days are over or the record is restored, because nobody can read it. A module can.
- **Generated record tables** (design part 33) are unknown to `recordsGone`, as the builder says. They must be added before the product uses them.

## Commands I ran

- `tprep1-checks.mjs both` with the brief's tests plus `procedures-2`, `queue-lag` and `api-keys/access`: tests exit 0 in 227 s, typecheck exit 0, lint exit 0, `checklist-erase-mark` exit 0.
- **Red in that run, by my own change:** `--only check` and `pnpm check:selftest`, exit 1. The expected text of my planted lines lacked the indent of the report. After the repair both exit 0 (343 fixtures of 52 checks), and lint again exit 0. Only that text file changed after the tests and typecheck.

No frozen contract file changed, by the step or by me, and none of the paths the builder had to leave alone. No copied file, no dependency, no secret, no stub. Added as the common page asks: one line in `autobuild/FABLE_OWED.md`.
