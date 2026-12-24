# TIMPFBS07: review

One low fault found and repaired. The step's own repairs are right, and its medium finding is real: with the copy in `keepBytes` taken out, the "before write" test of `keep.test.ts` fails.

## Found and changed

1. **Low, repaired: the refusal of `..;` missed its encoded form.** The step refuses `/allowed/..;/other` under a `pathPrefix`, because a server that cuts path parameters off reads it as `/other`. `/allowed/..%3b/other` still passed; a proxy that decodes the path before handing it on makes the first of the second. The same rule already refuses `%2e`, `%2f` and `%5c`.
   - `packages/server/src/kept-files/fetch-link.ts`: a path part that begins with `.%3b` or `..%3b` (either case) is refused too.
   - `packages/server/test/kept-files/fetch-link.test.ts`: two refused addresses, both failing without the repair, and two controls: `a%3Bv=1` and `a..%3bb` stay allowed.
   - `docs/DECISIONS.md`: one line at the end.
2. **`autobuild/reports/TIMPFBS07.md`**: the `Verify:` line, its paragraph, the count of tests and the duration under "Deviations" now describe the last run.

## Full verify

Run twice, because a file under `packages/` changed.

- **First run: `exit 1`** after 1539 s, 1 test failed, 52339 passed. The failure was `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 1": tenant B's `integration_connections` and `portal_users` differed between two snapshots. The file passed alone (22 tests).
- **Second run: `exit 0`** in 1436 s, 1439 files and 52340 tests passed, 26 files and 48 tests skipped. This is the log the step's `Verify:` line names.

I judge the failure not to come from this track. No code outside the track's tests calls `src/kept-files`, and earlier tracks recorded the same test failing in a full run and passing alone (`autobuild/archive/T11E/reports/T11ES02.md`, `autobuild/archive/T14C/reports/T14CS06.md`). The likely cause, read from the code and not proved: `rowsOf` in that test (line 158) reads each table without an `order by` and compares the text, so another read order looks like a change. It is an isolation test, so its owner should add the order; this step may not change that file.

## Checked, no change needed

- **`keep.ts`, `attach.ts`, `storage.ts`, `fetch-link.ts`** read in full, with the gate's `request.ts`: the copy is made before the first `await`; workspace, person and kind stand in each update; late removal only for a row that is missing, deleted, `infected` or `failed`; the policy holds one host; no error is passed on.
- **`created_at > scanned_at`** against the other statements that write `file_objects` (`files.ts`, `file-jobs.ts`, `print/outputs.ts`, `print-outputs-cleanup.ts`, `adapters/files.ts`, `attachments.ts`): no file wrongly taken or missed found.
- **Double encoding** (`/allowed/a%252Fb`) is allowed by a deliberate test of TIMPFBS05; left as it is.
- **The added tests** assert the row and the bytes, and none was loosened. Of the guards the builder undid, I repeated only the copy; the others I took from the report.
- **Commands**, all exit 0 after the change: `cases green all` (199 tests), `tests` on the five files (251 tests), `pnpm kpi:k1 --gate` (0 leaks, 2703 cases), typecheck, lint, check, `scope`, and `verified` and `report` for TIMPFBS07.
- **No frozen contract file changed.** No file was copied, so `THIRD_PARTY.md` needs no row.

Verdict: approve. The Fable second look stays owed, as the step's report says.
