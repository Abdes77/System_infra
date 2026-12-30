# TIMPL1R1: independent review

May merge. One fault in the behaviour of a deletion, repaired; no way found for one workspace to read, change or withdraw another's offers.

## Found and changed

1. **Should: a deletion could end half done where it finished before (`delete.ts`).** The refusal `SHELF_BUSY` at the end of a deletion comes after the
   subscriptions are cancelled and the objects and records are gone. The builder's report says "this was so before for any late failure". That is true of the state
   it leaves, but this *cause* is new: before the step, the last transaction waited for the row without a limit and finished. Now the platform transaction runs
   again after `SHELF_BUSY`, three times in all; each try is undone whole and lets go of the shelf. New case in `locks.test.ts`, "at its end, for one try";
   it fails with one try. **The window is smaller, not closed:** a row held through all three tries (about 15 s) still leaves the platform and sign-in rows
   without the records. Running the deletion again finishes it.
2. **Minor: no test that `erp_client` may not call `platform.intake_profiles_lock_tenant`.** The rights were right. Case 26 of
   `packages/server/test/isolation/intake-profiles.test.ts` now asks for both helpers.
3. **Minor: one old assertion was lost in `leaving.test.ts`** without the rule asking for it: that B takes its own offer back after A's deletion and B's other
   offer stands. It is back, inside "a workspace takes all its offers with it".
4. **Minor: sentences.** BUILD_REPORT said "nothing is changed" of a refused deletion too, which is false at its end. ARCHITECTURE and RUNBOOK now say what is gone by then,
   and that staff must run it again. RUNBOOK, "Retire": the text also goes when the workspace is deleted. One line added in DECISIONS.

## The questions asked

- **Between workspaces.** Owner, `search_path`, `security definer` and rights of the replaced functions were read from the catalog of `erp_dev`: as in 4030. The order of checks is the
  same. 4031 replaces only `intake_profile_offer`, so 4030 was the right text to start from. The new helper runs as its caller; only `erp_migrator` and `erp_admin` may call it.
  Withdrawal as staff inside a deletion gets the tenant id of the deleted workspace only; the one thing it changes for another workspace is the existing rule (an offer behind a withdrawn profile is open again).
- **Lock order.** Own rows, shelf, workspace row, offers, profile. Withdrawal: shelf, row, offers. Staff: shelf, offers. Offer: the row alone. No ring found by reading or by running.
- **`lock_timeout`** is put back after success, after `SHELF_BUSY` and after another error (a statement ended while it waited).
- **The check before Stripe** is in the right place: it is the last moment at which nothing has happened yet. It cannot promise the end, hence point 1.
- **Changed assertions** of `leaving.test.ts` and `review.test.ts`: all follow from S1, except point 3. `review.test.ts` is stricter.
- **4032, 4034** match the migrator's own pattern (`concurrentIndex`), and the index test runs the real text of both files.

## What I ran

| Command or probe | Result |
| --- | --- |
| the track's tests: `vitest run` over `server-admin/test/intake-profiles`, `isolation/intake-profiles`, the index test and the table test | 9 files, 145 passed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each; `check` again after the documents |
| `pnpm verify`, alone, after the last change of code, `erp_test` rebuilt just before (`.tmp/timpl1/TIMPL1R1.log`; the builder's log is kept as `TIMPL1R1-builder.log`) | exit 0 on the first run, 2,153.1 s; 77,860 passed, 51 skipped, 0 failed |
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 3,071 cases |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 each |

Attack probes, in throwaway test files with scratch databases, removed since; run after the verify (43 cases, all held):

- **Deletion with no, one and two other workspaces**, 31 combinations: the same text, another text, the same text but only open, the same but withdrawn, the same with its keys in another order. The profile stayed,
  byte for byte, exactly when a published offer of the same text stood; afterwards the others were deleted too and no text was left. Also the deleted workspace being the one whose text the profile
  does *not* hold, with 0 to 2 more behind it: the profile is unchanged.
- **Lock timeout**: a caller's own limit of 0, 17 s, 3 min and 250 ms, set for the session and for the transaction, read before and after an unknown workspace, `SHELF_BUSY` (after 4.5 to 9 s), a statement timeout
  and a success: always the caller's value. The same when PL/pgSQL catches the refusal, and on 12 pooled staff connections after a refused and a finished deletion.
- **Together**: one workspace deleted twice at once; 12 workspaces behind one profile, each withdrawn and deleted at once: no error, nothing left.
- **`intake_profiles_by_signature`**, as client and as staff: 1, 2, 19 and 20 signatures find; 21, 22 and 100 do not; arrays of 4 by 5 (finds) and 3 by 7 (does not); a null, an empty list, a null member, blanks, capitals, 63 and 65 characters, a line end: nothing, no error.

Faults planted to see a test fail, only in copies of `delete.ts` and of the test files and in scratch databases; the real files and `erp_test` never held one, and the tree after the
probes was compared with the verified one and is identical:

| Fault | Seen by |
| --- | --- |
| no withdrawal before the offers are deleted | `leaving.test.ts`, 5 cases |
| the row before the shelf | `locks.test.ts`, 3 cases (`deadlock detected`) |
| no lock of the shelf | `locks.test.ts`, 4 cases |
| no check before Stripe and the removal | `locks.test.ts`, "at its start" (the copy had to call `deleteTenant` itself, because the staff procedure uses the real file) |
| `lock_timeout` not put back | `locks.test.ts`, 1 case |
| no limit of the wait | `locks.test.ts`, 4 cases |
| one try instead of three (this one in the real file, before the verify, and taken out) | `locks.test.ts`, the new case |

## What I read

The brief, the whole diff, 4030, 4031, `migrate.ts` (the index part), `managers.ts` (the lock wait), `tenant-data.ts`, the changes in `intake-profiles.ts`, and then the builder's report. Callers: `deleteTenant` is
called by `tenants.delete`, `tools/db/prune-test-tenants.mjs` (a refusal is counted as failed, the tenant stays for the next run) and `tools/rehearse/restore.mjs`, and by the tests of export-delete and of this
track. `intake_profile_withdraw` has one caller in product code, the deletion, and `intake_profiles_by_signature` none, beside the methods of `platformApi`; the rest are tests.

## Not run

- `pnpm test:e2e`, K2, K4, `accept:run`, `pnpm rehearse:restore`, and the pruning tool by its command.
- No fault planted for the limit of a search; the builder's report says that test failed first, and I did not repeat it.
- A real Stripe or object store; a held row of a child table that goes by cascade while the shelf is held (that wait has no limit, as before the step).
- `docs/acceptance/suites.json` still holds the builder's `accept:run` (`fail`, timed out).

No frozen contract file was changed, by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row. `autobuild/kpi.json` was rewritten by the K1 run.
