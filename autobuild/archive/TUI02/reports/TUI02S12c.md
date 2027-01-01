STATUS: DONE

# TUI02S12c: the button "Who can see this?" on a record, and every page opens only for whom it is meant

Verify: GitHub

One whole run is shared with TUI02S11a (chain session of chain E, 1 January 2027; order 1031); its number is added below when it has ended.

Blocks first: part of the existing block detail

## What was built

- `packages/blocks/src/record-access.tsx`: `RecordAccessButton`, last in the row of buttons of the block `detail` (`detail/Actions.tsx`); the row is drawn when it is the only button. `hooks.ts`: `BlockRuntime.recordAccess`, `useRecordAccess()`. The index gives out the hook and the type, not the button.
- `AppRuntime` and `RuntimeDataProvider`: the optional prop `onRecordAccess`, handed through. `apps/client/src/views/shell.tsx` passes it only with the feature `access.explain` and the grant `manageMembers` of `me.get`; it opens `/settings/access-explain?type=…&record=…`.
- `apps/client/test/access-pages-open.test.tsx`: the three pages and the button on the client's real router.
- No page needed a repair.

## Part TUI02S12b: the button on a record

- `pnpm test packages/blocks packages/runtime apps/client/test packages/builder/test/preview packages/server/test/shell packages/i18n/test`: `Test Files 456 passed (456)`, `Tests 10129 passed (10129)`.
- The button is absent without the runtime member (`packages/blocks/test/record-access.test.tsx`), in the builder's preview (`preview-bar.test.tsx`), in an answer of the assistant and so on a shared screen, and on a printed page (`packages/runtime/test/record-access.test.tsx`).
- Browser: `e2e/access-explain.spec.ts`, "the button on a record: for an admin, and for nobody else": from the drawer to the list of people, back to the record; picture `record-button`, looked at: the button stands at the end beside "Edit", in the look of a second button; at 390 px both fit in one row.

## Part TUI02S15a: the three pages on the real router

- For each page: opens with the feature and the grant; "Page not found" and no call without the grant, also when the entries still name the page; "Page not found" without the feature; exactly one route.
- Network: opens by its address for a list kept without the key, and `/settings` does not name it; not found without key and list; not found without the grant whatever is stored, with no call.
- Check access: follows the entry `members`; closed when that entry is not there.
- The rows of `shell-of.ts` for `network` and `audit-log` are compared with what `signin.ts` and `audit.ts` register. `shell-of.ts` needed no change.
- The specs already open Network and Audit log through `openSettings`, and Check access from the members page. `grep -rn "TUI01:" apps/client/src` finds nothing; no route of this track stands in `router.tsx`.

Entries:
- `/settings/access-explain`: follows the entry `members` (feature `core`, right `manageMembers`); the page asks for the feature `access.explain` itself
- `/settings/network`: entry `network` (feature `signin.network`, right `manageMembers`); the gate follows `members`, for a list kept without the key
- `/settings/audit-log`: entry `audit-log` (feature `audit.log`, right `manageMembers`), its own

Broken on purpose:
- the `entry` line of the access page taken out: red ("opens for a member …" and the button's way to the page)
- the `entry` line of the network page taken out: red ("opens by its address for a list kept without the key …")
- the grant check of the audit log page taken out: red ("asks for the grant itself …"); the same of the network page: red
- the client's condition for `onRecordAccess`, without the grant: red ("is not there for a member without the grant"); without the feature: red
- `AnswerScreen` made to pass `recordAccess` on: red
Each was put back.

Browser seconds: access-explain.spec.ts 10
Browser seconds: crm.spec.ts 18
Browser seconds: network.spec.ts 4
Browser seconds: audit-log.spec.ts 19
Browser seconds: access-closed.spec.ts 25, access-rules.spec.ts 40, a11y/access.spec.ts 42 (run with them, 21 passed)

First load: 349.60 kB before, 349.70 kB with this step (+0.1 kB; the aim was 0.2 or less), at most 350.00 (main 349.11).

Changed tests: none. New cases in `preview-bar.test.tsx` and `e2e/access-explain.spec.ts`.

Deviations:
- The member without the button is `viewer@nordic.test`, not `sales@`: in this file `sales@` holds the role of the other branch and cannot see the deal. `viewer@` sees the same record and keeps its own role.

Review items:
- From the review of S11a: a role just changed may show up to a minute late on Check access (30 s in the page, 30 s in the server); a refusal by the server while `me` still says yes draws "Page not found" under the page's title. Both low; left to TUI02S16, which compares the pages.
- `packages/runtime/test/render/answer-screen.test.tsx`, "refuses the calls of a block that asks for no right first", was red once in a run beside another worktree's work and green in every run after it (5 alone or in the same selection, and the whole selection above). Cause not found; the file is not changed here.

Skipped: none

Whole run: GitHub 53104742588 on 1de4a5b71f (S11a, S12c and S16 with main's bundle 23), green in every job on its second attempt.
Red before green: 53098191347 tests (1): `inbox-leads.test.ts` at its limit of 5 s; not of this branch, likely a slow machine
Red before green: 53098191347 tests (2): `packages/runtime/test/invoicing/invoicing.test.tsx`; red on the base too (53095737488), repaired in bundle 23
Red before green: 53098191347 tests (7): `refunds.test.ts`, 2 tests; red on the base too, repaired in bundle 23
Red before green: 53104742588 tests (8), first attempt: `ended-unpaid.test.ts` (likely a second that passed between two readings of the clock) and `lock-order.test.ts` (422 in place of 200, cause not found); not of this branch, green on the same server code in 53103477868; the job was run again once
