STATUS: DONE

# TUI19S13b · The check, both ways, of what each bundle may contain

## Done when

**1. `pnpm verify` ran once, last, as the gate note says** (5749 s; before it, with no test run or server running and under `flock /tmp/erp-test.lock`: `erp_test` dropped, `pnpm db:setup`, `pnpm db:migrate`)

Verify: exit 0

3204 test files and 143272 tests passed; 39 files and 86 tests are skipped by their own conditions, none by this step.

**2. `pnpm check:markers` passes, and fails for each new fixture for its own reason**

`markers ok: 6 markers, 152 client files and 153 workspace files clean`. Each fixture gives exactly the finding named (run with `--no-build --dist=client-dist`):
- `workspace-leak`: `workspace-dist/index.js contains STAFF_ONLY::blocks-staff::7f3a`
- `client-has-workspace`: `client-dist/index.js contains STAFF_WORKSPACE::blocks-staff::7f3a`
- `workspace-marker-absent`: `workspace-dist does not contain STAFF_WORKSPACE::blocks-staff::7f3a, ...` and the same for `STAFF_WORKSPACE::workspace::7f3a` (both lines are in `expect.txt`)
- `workspace-own-code`: `apps/workspace/src/blocks/own.tsx: this app has no code of its own, only index.ts, main.tsx, marker.ts; ...`
- the four older ones (`leak`, `missing-marker`, `type-export`, `commented-export`): one finding each, their old one.

Import bans (`pnpm check:imports`: `imports ok: 7707 files, 41435 imports`), each fixture failing with only these rules:

| Fixture | Rule |
| --- | --- |
| `workspace-staff-root` (`@erp/blocks-staff`), `workspace-staff-entry` (`/parts`) | `subpath:workspace->blocks-staff` |
| `client-workspace-blocks` | `client-reaches-staff` (and `not-allowed:client->blocks-staff`) |
| `apps-import-workspace` (client, admin, portal, worker; all four lines expected) | `not-allowed:<app>->workspace` |
| `workspace-staff-packages` (admin, api-contract-admin, server-admin; all three lines expected) | `not-allowed:workspace-><package>` |
| `workspace-client-app`, `workspace-client-build`, `workspace-client-server` | the rule of the same name |
| `workspace-server-in-src` | `workspace-server-only-in-entry` |
| `workspace-blocks-console` | `workspace-blocks-own-folder` (new, see Deviations) |

`apps/workspace` is now left out by name of what the client and the console may import.

**3. By hand, then undone** (`git status` shows nothing under `apps` or `packages`)

`apps/workspace/src/main.tsx` importing `@erp/blocks-staff`, its mark used:
```
imports check failed:
  apps/workspace/src/main.tsx -> packages/blocks-staff/src/index.ts: subpath:workspace->blocks-staff
markers check failed:
  apps/workspace/dist/assets/index-BjpZQVsd.js contains STAFF_ONLY::blocks-staff::7f3a
```
The same import taking only `registerStaffBlocks`: `check:markers` **passed**, because the bundler drops the unused mark (`sideEffects: false`). The import rule judges the import itself, so it does not depend on the mark. See "For the chain session".

`apps/client/src/app.tsx` importing `@erp/blocks-staff/workspace`:
```
imports check failed:
  apps/client/src/app.tsx -> @erp/blocks-staff/workspace: client-reaches-staff
  apps/client/src/app.tsx -> @erp/blocks-staff/workspace: not-allowed:client->blocks-staff
markers check failed:
  apps/client does not build
  apps/workspace does not build
```
It does not build because the client has no such dependency. By relative path it builds, and both checks fail on the leak itself:
```
  apps/client/src/app.tsx -> packages/blocks-staff/src/workspace/index.ts: client-reaches-staff
  apps/client/dist/assets/Component-qKTrq6JY.js contains STAFF_WORKSPACE::blocks-staff::7f3a
```

**4. `pnpm check:selftest` under 60 s**: before 24.3 s with 248 fixtures, after 27.9 s and 28.2 s with 262 (`selftest ok: 262 fixtures of 45 checks`). No fixture builds anything.

**5. `pnpm check` takes about 7 s longer** (limit 30 s), as the sum of the checks that changed, each timed alone before and after: `markers` 2.4 s to 4.5 s, `selftest` 24.3 s to 27.9 s, `imports` 22.1 s to 22.9 s. All of `pnpm check` after: 106 s; it was not timed whole directly before.

**Gate checks run again after the verify**: `--only typecheck` ok (0.6 s, from the cache: no app or package changed), `--only lint` ok, `--only check` ok.

**`fc.assert` grep**: the only unawaited lines are the two fixture strings in `tools/checks/test/floating-promises.test.ts`.

**Existing code (rule 14)**: nothing generic was written, so nothing was searched for. **Screens**: this step has none. The SPEC marks no decision (S13b); two defaults of this step are in `docs/DECISIONS.md`. The catalog did not change.

## Closing block

Deviations:
- One import rule more than the brief lists: `workspace-blocks-own-folder`. `packages/blocks-staff/src/workspace` may import nothing else of `blocks-staff` (SPEC section 5 allows it only blocks, ui, i18n and config). Without it a console part could reach the staff workspace through the allowed entry, with no mark to show it.
- The four older fixtures of `markers` got a clean `apps/workspace/src` and `workspace-dist`; without them they would fail for a missing workspace build and no longer prove their own rule. `leak` also got an `expect.txt`. `missing-marker` still has none; its one finding was read by hand.
- A leak is now reported once, with the whole mark, where it was reported twice (the mark and `STAFF_ONLY::`).

Plan changes needed:
- S16: docs/ARCHITECTURE.md, the rule on `src/marker.ts` ("`pnpm check:markers` builds the client and fails if any marker is in `apps/client/dist`") and the "Admin boundary" line that names only `apps/client/dist`, no longer say all the check does.

Browser seconds: none

For the chain session:
- The bundle check sees a staff package only when its mark is used: an exported mark nobody reads is dropped by the bundler (shown above for `blocks-staff`). So for console code in either bundle the import rules are the firm border and the mark is the second line. This was so before this step for the client too. Drawing the marks in the console's own parts would close it; that is product code, not this step's.
- The three-file rule reads `apps/workspace/src`, as QU19.10 says. A code file elsewhere in `apps/workspace` that `main.tsx` imports, or code written into `main.tsx` itself, is not refused by a check.
