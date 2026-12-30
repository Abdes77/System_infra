# TADSS19b: independent review

Done on Opus by an agent that did not see the work. Five problems found and fixed; each fix has a test.

| # | Serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | high (secret) | A database URL that cannot be parsed ended the command with an uncaught `Invalid URL`, whose print holds the whole URL with its password. Seen by running it. | `database_unknown: a database URL cannot be read`, exit 1; nothing of such an error is shown. |
| 2 | medium (money) | A clock up to 5 minutes ahead is not refused, and the wake then lay up to 5 minutes in the future: the campaigns would run on for as long. | The wake uses the earlier of `now` and the database's own time. |
| 3 | medium | The refusal of `seal` could be raced: an account being connected (not committed yet) was not seen and the seal went through. | Without `--while-running` the seal takes `ads_routes` in share mode: it waits for the open claim, sees it and refuses. With the flag there is no lock and no wait. |
| 4 | low | A tenant closed and deleted while a stop ran failed the whole stop at the foreign key of `ads_due` (23503). In a load run with closing and deleting back to back, 74 of 367 stops and starts failed. | The wake locks its tenants `for key share`: a deleted one is left out, a later deletion waits. |
| 5 | low (honest output) | A stop said "done" although nothing pauses the accounts of closed tenants (a closed tenant runs no job). | `stop` prints `WARNING: <n> advertising accounts of closed tenants: a stop pauses nothing there`; `platformSwitchOverview` has the new number `closedAccounts`. |

Do the new tests bite? The changes for 2, 3 and 4 were taken out one at a time: each time exactly its own test failed.

Left as it is, and why:
- After fix 4, a tenant closed **and** deleted inside the milliseconds of one running stop can still form a deadlock with it. In the load run after the fix no stop or start failed, but 16 of 17 deletions did (15 deadlocks, 1 foreign key), and each deadlock held a stop up for about a second. PostgreSQL chooses the victim, so that it is always the deletion is not guaranteed. The deletion of a tenant that was closed before the stop began does not meet the stop at all.
- A reason typed by a person stands in the audit row as typed and may hold a name; the output never prints it. The rest of the row holds a platform, numbers, times and staff ids.
- `--target` also takes the other local databases of `isMigrateTarget` (`split`, `perf`, ...), as the other commands do. They are local only.

The builder's choices, all accepted: `--platform` required, `all` a row of its own with a warning of what is still set, no audit row for `show` or a refusal, the seal's reason in the audit row only, `ADS_CLOCK`, the second function for `show`.

Checked besides:
- Wake, stop and audit row are one transaction; the order of locks against `ads_due_tenants`, `ads_due_begin`, `ads_due_done`, `ads_due_put`, `ads_exposure_put` and `tenants.delete`. Load run of 15 s over 2,000 tenants with all of these beside stops, starts and seals: no error in any but the deletions above, and after a last stop every active tenant due and woken.
- Wrong command lines, unknown and disabled staff, a clock 10 minutes off: nothing is written.
- Both states of migration 4119: the code uses only the columns of `ads_routes` and none of its functions, so the change of their time argument does not touch it.

Checks after the last change:
- `tools/test/ads-platform-switch.test.ts` with `packages/server/test/advertising`: `Test Files 13 passed (13)`, `Tests 402 passed (402)`.
- `tads-checks.mjs tests tools/test/ads-platform-switch.test.ts`, `free`, `scope`, `attacks --step TADSS19b`, `owed`, `report`: ok each.
- `phases.mjs`: typecheck, lint and check exit 0.
- The full `pnpm verify` was not run, as ordered.

Rule 7: nothing was copied. No frozen contract file changed.

Files changed:
- /tmp/claude-0/s/666679346476/scratchpad/lane2/packages/server-admin/src/advertising/switch.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane2/tools/ads/platform-switch.mjs
- /tmp/claude-0/s/666679346476/scratchpad/lane2/tools/test/ads-platform-switch.test.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane2/docs/DECISIONS.md (four lines at the end)
- /tmp/claude-0/s/666679346476/scratchpad/lane2/autobuild/FABLE_OWED.md (the owed line)
- /tmp/claude-0/s/666679346476/scratchpad/lane2/autobuild/reports/TADSS19b.review.md

## Orchestrator

The code of the step is the code this review left. The full verify ran on it in the main checkout: exit 0, 60,380 tests. The deadlock named under "Left as it is" was seen with the old order of `tenants.delete`; since TADSS05c the deletion takes the row of the tenant first, as the wake does.
