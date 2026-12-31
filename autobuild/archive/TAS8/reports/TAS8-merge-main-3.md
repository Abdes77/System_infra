STATUS: DONE

# TAS8: third merge of main (6dac108cf) into claude/final-build-tas8-f

One command of the brief cannot exit 0 before the merge is committed: `node tools/checks/frozen.mjs --reviewed` exits 1 in this working tree. See "The frozen check" below; run it again right after the commit.

Merge base b0f3c081f. The four conflicts are resolved and everything is staged; nothing is committed.

## How platform-api.ts was joined

Main and the track had each taken the body of `pingDb` into a helper: main's `answerWithin(role, env, limitMs, text, params)` gave nothing back, the track's `readWithin(role, env, statement, limitMs)` gave the rows and took no parameters. One helper stays, the track's `readWithin` with main's `params` as its last argument (default none). It serves

| Caller | Limit |
| --- | --- |
| `pingDb` | 5 s (`PING_LIMIT_MS`) |
| `assistant_mode` (track) | 4 s (`ASSISTANT_MODE_LIMIT_MS`) |
| `database_touch` (main) | 5 s (`TOUCH_LIMIT_MS`) |

The giving up is the same code on both sides and is unchanged: reject first, cancel, and release the connection only after the cancel was served and the query settled. Main's `database_tenants` and `dispatch_endpoint` are as main has them. The name `answerWithin` is gone from the code; main's line in `docs/DECISIONS.md` still says it, and a new line there explains.

## The other conflicts

- `packages/db/test/client-role.extras.json`: both sides' entries (2 of the track, 3 of main).
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`: main's lines first, then the track's. Compared line by line with both sides: none is lost. Two new lines at the end of `DECISIONS.md` record this merge.

## Rows

None added or changed: main did not touch `packages/api-contract`, and 305 procedures have a row as before.

`builder.draftApply` was read against its row (`always`, repeat `safe`) and stays. Main's change (TUI02-F1) only makes the check of features stricter: it also reads the last body known under an id, in the transaction of the write. It saves nothing more, and a second call still fails on `expectedRev`. The other rows of `builder` have unchanged handlers.

## Reactions

None added. Main brings no `onEvent`, no `outboxHandlers` key and no new schedule; it marks existing schedules `mayWait`. Its new readers look at databases and queues (`databases/capacity.ts`, `sleep.ts`, `lane.ts`), not at saved records. The check still counts 14 files.

## Findings and frozen files

- Main did not change `docs/security`, so no number moved.
- `docs/contracts/tenancy.md` changed on main only, `docs/contracts/permissions.md` on the track only. `pnpm contract:record`: nothing to record.

## The frozen check

`--reviewed` looks for the merge commits named by merge record lines in the history of HEAD. Line 12988 of `DECISIONS.md` (main's, `tenancy.md`) names a merge that is in main's history, which HEAD reaches only once this merge is committed. That is its only error.

Shown in a scratch clone, since deleted, holding the staged files, with no commit made: with a history that reaches both parents (a graft) the same command exits 0, "54 frozen files match the manifest and are reviewed". Without `--reviewed` it exits 0 here too.

## Sign-in, permissions, tenant isolation

The join itself changed nothing of the three; the only code written by hand is `readWithin` and its call in `database_touch`. Main's own changes in these areas came in without a conflict and equal main's files: `config-edit-rules.ts` (TUI02-F1), `auth/after-answer.ts` (`keepAlive` moved to `@erp/db`) and the registry's `dispatch_endpoint`.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | check after the last edit of code; one number in `DECISIONS.md` corrected later, `frozen` and `findings` run again |
| `pnpm test packages/db packages/server/test/assistant packages/server/test/isolation packages/server/test/request-path packages/server-admin/test/assistant-switch.test.ts` | 0 | 296 files, 9810 tests |
| `pnpm test` of config, jobs; server's ai, background, feed, permissions, procedures, auth, inbox, schedule, limits, jobs, record-jobs, shutdown; server-admin's databases, fleet, jobs, lifecycle, rollouts, tenant-domain; tools' backup, db, kpi, jobs | 0 | 479 files passed, 1 skipped; 7498 tests passed, 7 skipped |
| `node tools/checks/findings.mjs --schema`, `--closed TAS8S11r` | 0, 0 | |
| `node tools/checks/frozen.mjs --reviewed` | 1 | until the commit, see above |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | done | migrations 3020 to 3023 applied |

I did not look into which tests the 7 skipped ones are. The full `pnpm verify`, the browser suites and the KPI measurements were not run.

## Deviations

The one command above, which the ban on committing keeps at exit 1.

## Skipped

None.
