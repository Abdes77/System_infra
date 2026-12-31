# TS6B: merge of main 833fdb67bb (pull requests 337 and 345)

Prepared on branch `claude/final-build-ts6b-f`, parents 0fae8e83eb and 833fdb67bb (from main ac70546eec). Staged, not committed, not pushed. Joined by `git merge`, never by squash, rebase or cherry-pick.

What main brought: tests of the staff pages (337); from the keeper (345) an end to every wait of the role check (order 1201), a typecheck that reads `tools/` too (order 1185), and repairs of tests (orders 1178, 1229, 1237). No migration, no change of a frozen contract, `.github`, `tools/accept` or `docs`.

## Conflicts

- **packages/db/src/role-safety.ts.** One check for client and staff (`checkAll`) stays, main's two checks do not come back. From main: 10 s for a database the environment names and for the registry's list, 3 s for a credential asked again, `NoAnswerError` refuses. From this track: the registry's databases in every process, `db.role_unsafe` with the id, idle dedicated ones not woken, the list read beside the look at the platform. So a silent platform costs 10 s once; in main it can cost them twice.
  New, from neither side: `withoutIdle` takes the list instead of asking for it. It shares the one question that `roleCheckIds` asks and the same limit. Asked for a second time it would have been a wait without an end.
- **packages/db/src/region-sweep.ts.** Main's limit (`ListWait`) sits on `roleCheckIds`, the only caller that needs it. `servedIds` and `localDatabaseIds` keep this track's form; main's options there had no caller left.

## The role check, case by case

"Main" is what 345 decided, read in its code, tests and commit texts. In main the registry's databases are looked at in the client of a regional deployment only; here in every client and staff process.

| Case | Main (345) | This track before | After the join |
| --- | --- | --- | --- |
| The platform, or a database the environment names, is silent | refuses after 10 s | waited without an end | refuses after 10 s |
| The same is unreachable (an error) | refuses | refuses | refuses |
| The registry's list never comes | refuses after 10 s, named databases looked at first | waited without an end | refuses, for client and staff |
| A credential the platform never answers for | refuses (10 s with the list, 3 s asked again) | waited without an end | refuses, for client and staff |
| The list or a credential read ends in an error, no key ring | line `regions.list_failed` | the same | the same |
| A sealed credential does not open | line `regions.credential_unopened`, that database alone | the same | the same |
| A registry database is unreachable, or silent for 3 s | line `db.role_unchecked`, not a refusal | the same | the same |
| An idle dedicated database only the registry knows | looked at (regional client) | not woken, not looked at | not woken (F3) |
| An unsafe role on any database looked at | refuses | refuses, names a registry one | refuses, names a registry one |

**No contradiction found.** The rule "what never answers refuses" is in 345 a rule for the platform's answers and for the databases the environment names. For a registry database that is itself silent 345 keeps the log line on purpose; commit 2674701fce: "A database that itself does not answer stays one log line, as before", and main's cases "a database that refuses or does not answer is one log line without its URL" and "several that do not answer take no longer than one" hold it. That is this track's rule too: one lost database does not stop every process. If that case shall refuse as well, it is a new decision against both sides and against those cases.

The one real difference is the idle dedicated database: main has no such exception. It is this track's decision F3, reviewed before (N1 of TS6BmergeMainac705.review.md), and unchanged.

New for staff: a silent list stops a staff process. A failed one still does not.

## Tests of the role check

- Every case of this track is there. Of main's, "with only main asks the platform for no list" is absent as before: here every check asks for the list, and the case "with only main checks one URL once and asks for one list" stands in its place.
- **Main's "never answered" cases would have passed for the wrong reason.** They run on a fast clock. The look at the platform now runs beside the list, so the clock dropped it too, and its error, with the same text, stood for the one expected. Seen by taking the refusal out: one case of 45 went red. The helper `overTheLimit` now waits until the look at the platform has ended. After that, without the refusal of a late list 7 cases are red; without the refusal of a late credential 1 is.
- Four cases are new: client and staff, the list or a credential never answered in the control plane, refused; and later, on the same address, the unsafe role behind it is found and named.
- One expectation is changed: the check gives its own connection back, but where the platform is the silent one the list keeps one connection (`PENDING_SHARE_MS`). Main expected 0 and left three rows out; now it is exactly 1 for the platform and 0 for a tenant database, in every row.

## Looked for, nothing to repair

- **Joined without a conflict:** `registry.ts` (main's 30 s for a pending question; this track's key ring per role; both whole), `capacity.test.ts`, `package.json` (main's `typecheck`), `role-safety.test.ts` (above). No other file was changed by both sides.
- **tools/**: `tsc -p tools` found nothing in this track's files; no type was repaired. That project leaves the tests under `tools/` out.
- **New code of main** lists no database and opens no connection outside the role check.
- **autobuild/archive** equals main's. `tools/accept/suites.json` is untouched by main; this track's six limits stand. `autobuild/steps` is unchanged.

## The browser case (TS6B-F31)

`e2e/admin/tenants.spec.ts` is taken byte for byte from 02c0c9fba7 (track TBLK1, board order 1255). Cause: the staff list shows 20 tenants, newest first; `acme` stood at place 20 and moved to 21 once the file had created a tenant. The case, and the first of the file, now look for a seeded tenant by its hostname. Nothing was changed in it here.

## Documents

RUNBOOK.md (`regions.list_failed` with `NO_ANSWER`), THREAT_MODEL.md (the role check), DECISIONS.md (one line), autobuild/FINDINGS.md (TS6B-F31).

## Runs

On the build machine, 31 December 2026, `NEON_API_KEY` unset.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | |
| `pnpm typecheck` | 1, then 0 | first a wrong import of this merge in `role-safety.ts`; repaired: `tools` and 64 of 64 packages |
| `pnpm lint` | 0 | no error; 64 warnings, 45 infos |
| `pnpm check` | 0 | 321 fixtures of 49 checks |
| `pnpm test` on role-safety.test.ts, whole | 0 | 45 passed |
| the same without the refusal of a late list; without that of a late credential | 1; 1 | 7 red; 1 red, as wanted; both put back |
| `pnpm test` on the list below | 0 | 313 files passed, 2 skipped; 8,262 cases passed, 4 skipped |
| `pnpm exec playwright test --trace off admin` | 0 | 50 passed in 5.3 minutes, both changed cases of tenants.spec.ts among them |

The list: packages/db/test/regions, role-safety and registry; packages/server/test/regions, health, advertising/funds and print; packages/jobs/test; packages/server-admin/test/databases and cron; apps/admin/test; apps/client/test/billing-change.test.tsx and inbox-setup; packages/posts/test/read-doc.test.ts; tools/test, seed, kpi, perf, files and db. A first start of this run was stopped by hand to repair the helper above. Typecheck, lint and check ran once more, on the final code, after the browser suite: all 0.

## For the reviewer

An independent review is owed before this ships: it touches the guard of tenant isolation.

1. `role-safety.ts`, `checkAll`: can it end as safe although the list or a credential never came? By reading and by the cases above, no.
2. The 10 s cover the list and all credentials read for it, one after the other. With very many databases on a slow platform that sum could reach 10 s and refuse; it fails closed. Not measured.
3. The look at a client's named databases starts after the list; with a silent list an unsafe role there is told after 10 to 12 s, as in main.
4. `assertSafeDbRoleAt` (the gate before a database comes into service) has main's 10 s now; a silent database ends in its fixed sentence.
5. The changed expectation and the helper in `role-safety.test.ts`.

## Not verified

No full `pnpm verify`, no acceptance suite, no KPI run, no split mode, no `*.slow.test.ts`; nothing against real Neon or Vercel. Of the browser suite only `admin` ran.
