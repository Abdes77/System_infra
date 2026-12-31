STATUS: DONE

Merge of `origin/main` ebb138158a (pull requests 348 and 354) into the track at a9c9db8d66, on 31 December 2026 (UTC). The merge base is 833fdb67bb.
Two commits: `TS6D: merge main ebb138158a` holds only the merge; `TS6D: what main ebb138158a needs beside a move` holds the rest and this report.

**NOT RUN YET: no test, typecheck, `pnpm check`, KPI or database command ran on this merge**, because another agent used the databases and processors. "DONE"
is the merge and its repairs as written and read. Run so far: `pnpm i18n:test-language` (no change to `ar-XB.json`), a comparison of `en.json` and
`ar-XB.json` key by key (each key has the value of the side that changed it), and `biome check` on eight files (the four conflicted code files
and the files of the second commit), without a finding.

## First commit: conflicts

| File | Resolved |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first, this track's last; no line of either side is lost |
| `autobuild/kpi.json` | main's K1 (`CHAIN.md`, rule 5), our KDB5 to KDB7. **K1 has to be measured again**: main's line counts 360 procedures and 83 jobs, this branch had 361 and 84 |
| `apps/admin/src/views/tenants/overview.tsx` | the five codes of both sides in `NOT_DELETED`; `en.json` has words for each, `overview-refusals.test.tsx` has the cases of both |
| `packages/db/src/online.ts` | the comment of the track and the import of main; see below |
| `packages/server-admin/src/lifecycle/delete.ts` | `waitForMove` and `tablesToPurge` of the track, `keptFile` of main (with `lost`); see below |
| `packages/server-admin/src/procedures/delete.ts` | the signature of main (`accepted`, `record`) with the third refusal of the track; one comment; see below |

`autobuild/archive` equals `origin/main`; `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` are unchanged.

### What each side guards, and why the joined order is right

- **`online.ts`.** The track: no step starts while a move is between `copying` and `switched` (`refuseDuringMove`, under `erp:online:meta`, which a move takes too).
  Main: the step files share one loader per call, so what they import is loaded once. Main's change ends in `loadSteps`, before the lock; the question about a move
  comes later, before each step that is not done, and nothing of main's moved it. A step may import while it runs: that needs the loader, not the lock.
  Main leaves each loader registered. The preflight of a move reads the files too, but keeps its answer (`knownSteps`), so a long `pnpm db:move run --watch` registers one.
- **`lifecycle/delete.ts`.** The track: every slice first asks for a move, and waits without touching a row or a file. Main: a lost file of a posted document ends the
  deletion unless the request gave a reason and a number (`cursor.acceptLostFiles`). The question about the move stays first in the slice, before `keepDocuments`: the look
  through the files, and the removal of a bundle written under an earlier word, are work on the tenant. The word lies in the cursor, which `waitForMove` saves whole, so it outlasts the wait.
  Main's position in the documents is time and id, which a copy keeps, so it holds in the new database too.
- **`procedures/delete.ts`.** One transaction under the lock on the tenant: `closingToDelete` (`not_closed`), then `hasOpenMove` (`move_open`), then the take-over or the new
  operation with main's word, then `record` with the audit row. A refusal therefore comes before anything is accepted or recorded, and the audit row stands exactly when
  the operation does.

## Second commit

1. **A deletion that waits right before its line and is taken over** (`delete.ts`, `documents.ts`, new `ofAnotherWord`). Main says that what was given up for one request is
   not given up for the next, and asks that in the phase `documents`. Its own waits at the line lead back there; the wait for a move keeps the phase `objects`. Now the word is
   asked once more before the line, and a deletion under another word, or none, goes back to `documents`. With the same word nothing is written again. The same
   question covers the short time between two slices, which main has without a move. Deletion cannot be undone, so this is the part to review first.
2. **A portal sign-out in the window of a move** (`portal/routes/signin.ts`, comment only). Main ends the session ahead of every stage that may refuse. In a window the row of the
   session cannot be deleted; the error reaches `onError` and is `TENANT_MOVING` with the cookie kept. By reading that was right already; main's comment said that nothing
   else keeps a session alive, and no test held it.
3. Documents: `docs/RUNBOOK.md` (the reason beside a move), one sentence in `docs/ARCHITECTURE.md`, two lines in `docs/DECISIONS.md`.

New tests, not run yet:
- `packages/server-admin/test/lifecycle/lost-files.test.ts`, "a deletion with a reason beside a move": refused before the switch, with no audit row and no operation; after the switch the
  reason is on record at once and counts after the wait; taken over at the line without a reason it ends `document_file_missing` with nothing removed, with the same it goes on.
- `packages/server/test/portal/tenant-moving.test.ts`, "a sign-out of a tenant that is moving": `read_only`, `restored`, `incoming`, `moved`.

### Looked for and not found

- Main brings no tenant table, migration, online step, job, tool, feature key, permission or change of a frozen contract file. So no move policy, no guard for a tool and no renumbering is due.
- **Outside calls.** Saving a company sign-on asks the provider before its write, as before this merge, and now judges the roles again inside the transaction. In a window that is one
  harmless question, then `TENANT_MOVING`. `holdingPublished` repeats only for `ConfigMoved`, so a refusal of a move passes through it.
- **A member's sign-out** is let past the build check and the staff gate. By reading it deletes a row of the platform's sign-in tables only, so a move does not refuse it. No test of this merge shows it.
- **The registry.** Its four questions end after 35 s and go on a connection of their own. No function of this track in `platform-api.ts` has a limit, so none is sent differently.
- **Staff screens.** The only new words are those of the four codes above; the field for the reason is in main's `UI_DEFERRED.md`.

## To test

`pnpm typecheck`, `pnpm lint`, `pnpm check`, then `node tools/checks/frozen.mjs --reviewed`, `pnpm contract:record`, and `pnpm kpi:k1 --gate` for `autobuild/kpi.json`. One `pnpm exec vitest run` with:

- `packages/server-admin/test/lifecycle`, `packages/server-admin/test/databases`, `packages/server-admin/test/{moves,coverage,payments-cancel,totals-lifecycle}.test.ts`,
  `packages/server-admin/test/{revenue/deletion,tenants/reopen,restore/one-at-a-time,intake-profiles/locks,tenant-access/logged}.test.ts`
- `packages/db/test/{migrate,registry,regions,role-safety,hosting,copy,write-path,contract}`
- `packages/server/test/{portal,hosting,scim,sso,images}`, `packages/server/test/online`, `packages/server/test/files/object-store.test.ts`
- `packages/server/test/procedures/{role-writers,builder,workflows,webhooks-closing,members-portal-roles,roles-held-since}.test.ts`
- `packages/server/test/{request-path/request-path,workflows/button-start,workspace/session,ai/actions,export/export-secrets}.test.ts`
- `packages/server/test/isolation/{lifecycle,portal-data,hosting-move,sso,regions,platform-api,client-functions,tenant-restore}.test.ts`
- `packages/api-contract-admin`, `packages/i18n`, `apps/admin/test/overview-refusals.test.tsx`
- `tools/{checks,portal,db,config}/test`, `tools/records/test/index-fill-step.test.ts`

Slow, one at a time: `packages/server-admin/test/lifecycle/{delete-all,stack}.slow.test.ts` (main changed both), `packages/db/test/logs-switch.slow.test.ts`.
Browser: `e2e/a11y/{client,scan}.spec.ts`, `e2e/admin/tenants.spec.ts` (main changed them).

## Unproven

- Everything above that only a run can show, in particular that the new cases pass, and that those of the take-over fail without the repair.
- `KDB5` to `KDB7` are the readings from before this merge.
- The repairs were not reviewed independently.
