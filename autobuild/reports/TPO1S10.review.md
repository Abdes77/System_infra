# Review of TPO1S10 · Switches and the ceiling: staff procedures, and the reader

No fault found in the product code. Two faults in one test file corrected.

Verify: not run, `pnpm test` of the step's gate paths together with `packages/db/test/post-platform.test.ts` and `tools/test/vitest-projects.test.ts` (24 files, 898 tests passed), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each), `pnpm db:migrate` twice (exit 0)

All of these ran on the final tree.

## Found and changed

Both in `packages/server-admin/test/posts/switch.test.ts`, found by reading; neither was seen to fail in a run.

1. **Minor: "names who switched" depended on other files.** It took any row of `staff."user"` and threw when there was none. I found nothing that seeds one in the test database, and several files delete theirs, so on a fresh database, or beside such a file, it could fail. It now makes its own staff member inside the transaction that is rolled back.
2. **Minor: a possible deadlock with `packages/db/test/post-platform.test.ts`.** That file turns `all` first and the networks after it, in one transaction. Two cases here turned `network:x` first and `all` later, so the two files could each hold what the other waits for. They now turn `all` first, and the comment of `rolledBack` says why. What the cases assert is the same.

## Checked, no change needed

- **An error, a hang or a strange answer as "on"** (`packages/server/src/posts/switches.ts`): I found no way. Only a boolean `false` that arrives within 2 s by both clocks answers "on", and it is used only while both clocks say less than 10 s since the start of its read. A failed call, a call that throws before it asks, and any other value are off and are not kept. A late answer is dropped and does not disturb a newer read. The entry of a hanging read holds "off" for at most 10 s.
- **`used` falls**: I found no way in this step. `posts.costs.set` never writes the column in a row that exists; a new month's row starts at 0, under the lock of the purpose and with `on conflict do nothing`.
- **The ceiling**: the key of the lock and the row of the new month are those of 5804; the month is read after the lock and again after the row lock; every refusal is thrown inside the transaction, so a row made there goes too. `month_over` comes before `stale`.
- **`posts.switch`**: `lockTenant` comes before the row, as in the deletion, which removes the switch after the company's row. Row and audit row are one transaction.
- **Who typed it**: `staffId` is compared with the session before anything is written. The inputs are strict, so an unknown member never reaches the audit.
- **Permissions**: the matrix ran: `support` passes the gate of `posts.status` and gets 403 from the two others; a role with only `usage.read` gets 403 from all three. 5807 only adds the name, once.
- **The counts** read features as `platform_api.tenant_runtime` does, for companies that are not closed.
- **Deviations of the builder**: accepted. The one on the 2 seconds can only stop more, never less.
- **Not repeated**: the 20 planted faults and the long run of 451 files, which rest on the builder's report.
- **Rule 7**: nothing was copied; `THIRD_PARTY.md` needs no row.

## Frozen files

None changed, neither by the step nor by me: nothing under `packages/*/test/contract/**` or `docs/contracts/**`, and no path of the `protect` list. `packages/api-contract-admin/test/contract.test.ts` is no frozen file; its changes are those the brief names.

Open points: the builder's open point on `packages/server-admin/test/restore/imports.test.ts` stands; I did not look into it.
Open points: a read that hangs keeps its company and network off for up to 10 s from its start, also when the database is back sooner. This follows the brief and is on the safe side.
For Fable: the bound of ten seconds holds only if the doors (TPO1S07, TPO1S11) await nothing between `isPostingOff` and the request; nothing in this step can enforce it.
For Fable: the number "in all" counts companies with `posts.core` that have no network on; is that the number the question before a switch should name?
