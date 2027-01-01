# TIMPFBS06: review

No changes needed.

Nothing under `packages/` changed, so the full verify was not run again; `.tmp/verify-TIMPFBS06.log` still covers the tree (`timpfb-checks.mjs verified TIMPFBS06`: ok).

## What was checked

- **The seam.** The wrappers stand in the test only (`src` is unchanged). They cover `commitChange` (also of the record store: `commit record.update` is counted), every method of the object store and the scanner. A stopped run waits for requests already sent and for the rollback of an open transaction before the checks begin.
- **The points.** The lists in the verify log were compared with `keep.ts` and `attach.ts`: every write, removal and change of the five functions is there. The numbers of the `Cuts:` line agree with the log (39 + 69 + 27 + 24 + 3).
- **(a) to (e).** Each is read from the store's folder and from the rows, not from answers of the functions. A held file has to stay the same, byte and row. (e) compares rows, objects, audit rows and events.
- **The refusal.** `taken` is accepted for a repeated call in the two held `keepBytes` scenes only, and only when it changed nothing.
- **Faults.** Tried in a copy of the tree outside the repository, since removed; the unchanged copy passed 21 of 21:

  | Fault | Tests failed |
  | --- | --- |
  | steps 1 and 3 of `keepBytes` swapped | 8 (`(a) an object without a row`) |
  | a late `keepBytes` does not remove its bytes of a dropped file | 1 |
  | a late `keepBytes` does not know a released file | 2 |
  | `scanKept` does not compare the hash | 2 |
  | `dropKept` removes the bytes before it marks the row | 5 |
  | `releaseForAttach` leaves `created_at` | 5 |

- **Commands**, each exit 0: `tests` with the three files (114 tests), `cases green all` (197 tests), `frozen`, `scope`, `report`, `verified`, and `node tools/verify.mjs --only` typecheck, lint and check.
- No frozen contract file changed, no file copied, no dependency added, no secret, no request to a real host.

## Noted, not changed

- The uncut held call has the title `keepBytes held between steps 3 and 4 …`, without the `cut keepBytes:` the brief asks titles to start with. It cuts nothing, and the KPI needs one title per prefix, which the 20 cut scenes give. No effect.
- As the report says: bytes a late `keepBytes` wrote under a dropped file, when that call is cut before it removes them, stay until `dropKept` is called again for that file. The import's job (TIMPF) must repeat `dropKept` when a `keepBytes` of a dropped file was cut. This is within Q40.556.
