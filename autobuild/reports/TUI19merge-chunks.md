STATUS: DONE

Repair of the two minor points and the test gap of `TUI19merge-signin.review.md` (findings 1, 2, 3).

## What

- `apps/client/src/router.tsx` (+5 lines): pending views through the existing `chunkPending`, no new text. `/accept-invitation`: `shell:members.accept.working`, the page's own first line. `/` on the app host: `common:loading`, as lazy screens show; a workspace's `/` still draws nothing (QDSN.8). No route, guard or loader changed.
- `apps/client/test/signin-chunks.test.tsx` (new, 10 cases): the reviewer's cases with assertions in place of logs, plus one "drawn while the chunk hangs" case per page. The workspace case now uses an unlocked workspace with an empty configuration: as written before, the loader of `/` never ran, so the case could not go red.
- `apps/client/test/signin-callers.test.tsx`: `pick()` waits for the workspace's button instead of 12 turns (and throws with the page's text if it never comes); no assertion dropped.

## Each case red without what it proves (changed, run, put back)

| Change to the source | Red |
|---|---|
| no pending view on `/accept-invitation` | invitation: hangs |
| no pending view on `/` | picker: hangs |
| wrong `invitationId` passed | page with the id |
| no `refresh-required` for a chunk error | invitation failed, picker failed from `/` and `/login` |
| a failed chunk load kept | invitation failed (tries again) |
| invitation chunk loaded on the app host | app host |
| picker chunk loaded before the guard | nobody signed in, pending session |
| picker chunk loaded on a workspace | workspace address |

## Commands

| Command | Exit |
|---|---|
| `pnpm --filter @erp/client build` | 0 |
| `pnpm bundle:report` | 0: client shell gzip 349.83 kB (limit 350 kB) |
| `pnpm test --project browser --project browser-isolated apps/client apps/workspace` | 0: 85 files, 2058 tests |
| `pnpm typecheck` | 0 |
| `pnpm lint` | 0 (warnings and infos only) |
| `pnpm check` | 0 |

`pnpm verify`, browser suites: not run, as told.

Deviations: none.

Skipped: none.

Note: `autobuild/handoff/TUI19/HANDOVER.md` and `autobuild/steps/TUI19S15a.md` show as modified in the working tree; this repair did not touch them.
