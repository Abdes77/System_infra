STATUS: DONE

Verify: exit 0, in parts (3 and 8 shards, run 2, files f9b04f0b6997909a, packages 62711e4912e9ae4a), 6558 s, 150757 tests passed, 89 skipped

Shared: TPO1S14, TPO1S10, TPO1S01b, run on what 9079962e56 holds
Shared files (found on 30 December 2026, order 159 wants steps of one run to own different files): `docs/DECISIONS.md`; `packages/i18n/locales/en.json` and `ar-XB.json` with TPO1S01b. By order 1214 shared lists do not count, and no run of its own is owed.

Built: the reader `isPostingOff(tenantId, network)` (`packages/server/src/posts/switches.ts`), the staff procedures `posts.status`, `posts.switch` and `posts.costs.set` (`packages/api-contract-admin/src/posts.ts`, `packages/server-admin/src/procedures/posts.ts`), the permissions `posts.read` and `posts.manage` with their texts, and migration 5807 (`posts.read` for `support`). Nothing asks the reader yet (TPO1S07). 5800 and 5804 are unchanged; nothing in them was found wrong.

Commands:
- The gate's test command, on the finished work: `Test Files 22 passed (22)`, `Tests 786 passed (786)`.
- `pnpm test packages/server-admin packages/db/test packages/api-contract-admin packages/i18n apps/admin tools/seed/platform.test.ts`: 451 files passed, 1 failed, 3 skipped; 8,668 tests passed, 1 failed, 8 skipped, 872 s. The failed one is `packages/server-admin/test/restore/imports.test.ts`, first open point below. The skipped ones were not looked at.
- `pnpm test` of `packages/server/test/isolation/{staff,limits,fleet,rollouts}.test.ts` (they read the staff permissions), `packages/server/test/posts` and three restore files: 344 passed. The rest of `packages/server/test` was not run: the package got one new file, which nothing imports yet.
- `pnpm test tools/test/vitest-projects.test.ts` alone: 85 passed. Beside typecheck and the other suites, one of its cases ran into its limit of 5 s once.
- `pnpm db:migrate`, twice in a row: exit 0, nothing left to apply.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, on the finished work: exit 0 each.

## Done when

- **Fake clocks, both** (`packages/server/test/posts/switches.test.ts`, 21 cases): 9.9 s after a read with the database away the answer is used, at 10.0 s it is off without a rejection, and once the database is back the next call reads. A hanging read is off at 2 s. The wall clock set back by an hour, and set ahead by an hour while the monotonic one stood still: read anew. Set back by 8.9 s after 9 s: used until 10 s by the monotonic clock, then read anew.
- **100 calls with a read that hangs**: one read, 100 times off; its late "on" is used by nobody, and the next call reads again.
- **Refusals** (`packages/server-admin/test/posts/{switch,costs}.test.ts`): `network:facebok` is `VALIDATION`, an unknown tenant `NOT_FOUND`, an upper-case id is stored in lower case. Another's `staffId` is `CONFLICT` `other_staff` and a missing one `VALIDATION`, in both procedures. No row and no audit row in any of them.
- **Deletion and switch** (`lock-order.test.ts`, `interleaved`): the deletion first: 404 and no row; the switch first: both end and no row is left.
- **The audit row fails**: no switch, no ceiling, also no row of a new month. **Two with the same `rev`**: one 200, one `CONFLICT` `stale`, one audit row. **20 begins beside a lower ceiling**: what is booked matches the ceiling in force at each begin. **The month changes** while the change waits for the lock, and while it waits for the row: `month_over`, no row changed.
- **Only last month's row, or none**: `posts.costs.set` with what `posts.status` answered succeeds (`rev` 4 after 3, and 1 after 0).
- **The page of last month**, its `rev` right: `CONFLICT` `month_over`, no row changed or made. **Set to 0 beside the first begin**, both orders: the month's ceiling is 0, and a begin after it gets null.
- **The staff matrix** covers the three: `support` passes the gate of `posts.status` and gets 403 from the two others. **The counts** are right for a feature of a plan, one given and one taken by staff, one without `posts.core`, and a closed company (one repeatable-read transaction, rolled back).

Do the tests catch a fault? 20 were planted one at a time in the reader and the procedures; 18 made a case fail. The two others: the first of the two looks at the month (the second look catches the same; the transaction is undone), and a row of a month to come, for which `costs.test.ts` got a line afterwards; that fault was not planted again. The sources had the same checksum before and after.

Searched for existing code (rule 14): not applicable, platform-specific code.

Deviations: an answer later than 2 s after its read began counts for nobody, also not for one who came later; who comes between the 2nd and the 10th second of a hanging read hears "off" at once (DECISIONS line). The brief can also be read as 2 s for each caller.
Deviations: a switch that cannot be read is reported to our own error log, one per code in ten minutes, without a company's id. The brief asks for no notice and no reason; neither is given (DECISIONS line).
Deviations: `posts.status` calls the numbers of companies `tenants`, because `no-crm-code` refuses the identifier `companies`.
Deviations: `staffId` is optional in the shape and required by the handler, as in `support.start`; else its absence would be a bare 400 and not `VALIDATION`. An unknown member, a negative or broken ceiling and an unknown purpose are the 400 of the schema.
Deviations: the audit row of a ceiling also holds the one before it.
Skipped: none

Open points: `packages/server-admin/test/restore/imports.test.ts` ("with no hook registered but `intake.stop`") failed once in the long run and passes alone. It expects two replay hooks and found a third, `voice.keep_recordings.off`, which `registerTenantRestoreJob` registers for the whole worker. A scratch test (removed) that called that function first and then loaded the file failed in the same way, so it depends on which file ran before in the worker. None of that code is touched by this step; which file ran before it in the long run was not looked up. Its owner could give it fresh modules.
Open points: `posts.status` lists every company that is switched off, without pages.
For Fable: please read `isWithin` and `begin` in `packages/server/src/posts/switches.ts` for a way in which an error, a hang or a clock counts as "on".
For Fable: "in all" counts companies with `posts.core`, also those without any network, and does not ask `connectors.core`, `connectors.oauth` or whether a company has paid. Is that the number the question before a switch should name?
For the live check: none
Plan changes needed: TPO1S17: `posts.status` answers `{ switches, tenants, networks: [{ network, configured, configuredAt, tenants }], costs: [{ purpose, month, ceilingMicroUsd, usedMicroUsd, unsettledMicroUsd, rev }] }`; `month` is `YYYY-MM` and goes back as it came; `switches` holds only those in force, with `tenantName` and `setByName` (null when unknown).
