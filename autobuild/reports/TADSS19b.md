STATUS: DONE

Verify: exit 0 in 987 s (1575 test files, 60380 tests)

Built in a lane on top of TADSS10a; the full run is that of the reviewed code in the main checkout. Everything else under "Done when" was run in the lane.

Done when:

- **The wake** (`tools/test/ads-platform-switch.test.ts`): 300 tenants come out of `ads_due_tenants` largest first in three pages, one with a hint of 50,000,000 and no exposure first, a small managed one second to last, one without a row last. A repeated stop leaves the row as it was (`updated_at` and the first reason included) and wakes again. Its rows equal those of `ads_due_put` for the same times, over an earlier, a later and a woken row and none. A fault at each of three points after the wake leaves neither wake nor stop. A closed tenant is not woken.
- **The commands** (same file, a scratch database of its own): each command for a platform and for `all` with its audit row and its repetition, an unknown and a disabled staff user, the refusal of `seal` and its flag (A4-17), only a released and a `kept_closed` route (`seal` without the flag, `stop` wakes nobody), due rows of three tenants, 22 wrong command lines (exit 2, nothing written), the output without names and ids (A9-8), the command as a process of its own.
- `node autobuild/steps/tads-checks.mjs tests tools/test/ads-platform-switch.test.ts`: `Tests 55 passed (55)`, `tads-checks tests: ok`.
- `node autobuild/steps/tads-checks.mjs free`, `scope`, `attacks --step TADSS19b`: `ok` each.
- `node autobuild/steps/phases.mjs`: `typecheck: exit 0 in 35 s`, `lint: exit 0 in 12 s`, `check: exit 0 in 112 s`.
- Asked for by the orchestrator: `pnpm test packages/server/test/advertising`: `Test Files 12 passed (12)`, `Tests 343 passed (343)`; its clock test now reads `tools/ads/platform-switch.mjs` too.
- **Do the tests bite?** Twelve changes to the code, one at a time, each put back: every one made the test file fail (closed tenants woken, hint ignored, tenant without a row first, later time wins, `woken` not set, kept routes counted, a repeated stop writes, any route kind blocks a seal, closed part of the exposure wrong, rows locked in random order, seal without the flag, disabled staff let in).
- By hand: `show` against the lane's test database, exit 0. The lane's dev database has no staff user, so there the command answers `staff_unknown`.

Rule 14: no search made, this is platform code of our own. Used what exists: `staffAudit`, `editorRights`, `listStaffUserRows`, `ownerEnv` and `databaseOf` of `tools/staff/owner.mjs`, `adsNow`, `ADS_PLATFORM_KEYS`, `parseArgs` of Node, `scratchDatabases`, `attackCase`. No package added, nothing copied.

Deviations: none from what the brief settles; the choices it leaves open are in `docs/DECISIONS.md` (seven lines)
- `--platform` must be given for `stop`, `start`, `seal`, `unseal` and `close-breaker`, although the brief writes it in brackets: a forgotten name must not mean everything.
- `all` is its own row for every command: `start --platform all` leaves a platform that was stopped by itself stopped, `close-breaker --platform all` closes no single platform's breaker. The output warns and names what is still set.
- `show` writes no audit row, and neither does a refusal. `show` uses a second function, `platformSwitchOverview`.
- The reason of a seal stands in the audit row only (`reason` and `stopped_by` of the table belong to the stop). The output prints no reason.
- The staff user is found with `listStaffUserRows`, not `findStaffByEmail`: that one reads the databases of `process.env` only, and its file is outside what this track may change.
- A `now` more than 5 minutes off is refused (`ADS_CLOCK`), so a computer with a wrong clock cannot stop anything until its clock is right.

Provides: from `@erp/server-admin`: `platformSwitch(tx: SqlRunner, input: PlatformSwitchInput): Promise<PlatformSwitchDone | { refused: PlatformSwitchRefusal }>`, `platformSwitchOverview(db: SqlRunner): Promise<PlatformSwitchOverview>`, `PLATFORM_SWITCH_TARGETS`
- `PlatformSwitchInput`: `{ staffId, reason, now, requestId }` and one of `{ command: 'stop' | 'start' | 'unseal' | 'close-breaker', platform }`, `{ command: 'seal', platform, whileRunning? }`, `{ command: 'exposure', maxUsdCents: number | null }`.
- `PlatformSwitchDone`: `{ changed, before, after, woken }`, `before` and `after` a `PlatformSwitchState` (times as ISO texts, `breakerUntil` also `infinity`).
- `PlatformSwitchRefusal`: `staff_unknown`, `invalid_reason` (1 to 500 characters on one line), `unknown_platform`, `invalid_amount`, `accounts_running`.
- `pnpm ads:switch` and `runPlatformSwitch(argv, deps)` of `tools/ads/platform-switch.mjs`.
- For TADO: the function checks that the staff user is active, not which right the person holds; the procedure asks for that. It writes its own audit row, so a procedure that is audited too leaves two rows for one request, with the same `requestId`.
- For TADSS33 (RUNBOOK): when `stop` prints `WARNING: sealed`, no pause leaves until `unseal`.

For the reviewer:
- Order in the transaction: the checks, the rows of `ads_due` in the order of the tenant ids (two stops at one moment cannot deadlock on them), the one row of `ads_platforms`, the audit row.
- An overdue tenant keeps its earlier time, as the brief's rule wants; it can then be handed out before a larger one.
- The files under `tools/` are linted but not type-checked by any phase of this repository; `switch.ts` is.

Faults found in TADSS05b and TADSS05c: none.

Size: about 650 lines of code + 680 of tests.

Skipped: none. No live check and no screen in this step.
