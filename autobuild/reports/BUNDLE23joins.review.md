# Bundle 23, the joins (7158ad2158 over main 4321c84b0e): independent review

**Verdict: no blocker, no must. Two low notes.** By reading, scripts over git, and `tsc --noEmit`; no database, server or vitest.

## Findings

1. **low** `packages/server/src/ai/evidence.ts:115-117` (07d9fa1257). The lookup is right, but no line in `docs/DECISIONS.md` says why a command-log row is enough for money; the sister commit 2677236235 has one. Repair: one line there.
2. **low** `packages/db/migrations/platform/5997_closing_end.sql` and `5997_closing_end_idx.sql` share a number. Harmless: the runner sorts and records by full name. Leave it.

## Checked and sound

- **Every merge.** All conflict resolutions in code, tests and contracts read (`--remerge-diff`); the prose documents only by a script for lost lines. For each code file both sides changed I compared base, parents and result line by line: nothing unexplained is lost. No conflict markers. All 54 hashes of `tools/contract-frozen.json` match. `tenancy.md` and `client-role.allow.json` are the exact union of both sides (word counts) in the five merges compared. The test-only commits weaken nothing.
- **1 Evidence.** `post`, `credit` and `payments.record` each claim the command id in the same `commitChange` transaction as the write, with the member as actor. So a row exists only if the write committed, and a repeat with the same id replays. The lookup demands the same tenant, command id and user. The evidence is read before a press may run the action again; after 13 days it is `unknown` and never run again. All 14 `repeat: 'command'` rules other than `workflows.start` have a lookup. `action-confirm.test.ts` goes through every such rule: nothing before, found after, not for a colleague.
- **2 Periods.** One `withInitialPeriods` and one `offeredNodes` are left. Page start, prefetch and server all pass the features, in the right argument place, and the server also passes `sent`. Both branches' rules survive: an undeclared variable is passed over, a sent one is kept, a tab whose feature is off sets nothing. `nodes.ts` stays free of zod. A bar hidden by `visibleWhen` still sets its period.
- **3 Deletion and SQL.** I listed every function defined in more than one file, platform and tenant. No new migration has a lower number than an existing later definition of the same function, and no function is redefined by two different branches. So neither number order nor a database that already ran higher numbers brings an old body back. `experiment_touch` in 4380 is 4323 plus its repair. No constraint, trigger or policy is replaced by two branches.
  In `delete.ts`: keeper-46's closing comes before the files go; keeper-49 clears the mark, waits for an open refund, and only without one ends `not_closed_for_deletion`. Hostname holds stay without the tenant id, `experiment_touches` are deleted, and the day comes from `workspace_end`; no query still uses the removed retention alias. Product callers of the purge close first.
- **4 Sign-in.** 1291 is byte-identical to chain E's file, and so are the files of `packages/server/src/auth` except the new `own-name.ts`. 1291 keeps every check of 0501. Section 1.3 has 1291's three functions and 5940's. `shell.tsx` keeps both sides.
- **5 Inbox.** Only keeper-48 touches `ingest.ts`. The wait ends after 2 s or on abort, holds no transaction open, and the locks of step 2 remain.
- **6 Lists.** Every new tenant table and column has its line in the schema, `tenant-tables.ts` and `export-columns.ts`, except `personal_users.name_later` (its table is left out of exports on purpose). `hosting.tenants.closed_for` and `billing_notices.names_day` belong to tables the Drizzle schema never held. New platform tables with a tenant column are in `outside.ts`; new billing columns are in the left-out list. Every new `platform_api` function has its line in `platform-api.ts`, except the two auth ones that never stood there.
- **Types.** `tsc --noEmit` passes for db, print, runtime, blocks, server, server-admin, client and admin.

## Not checked

- Nothing ran on a database: migrations on a fresh or an already migrated one, the isolation and contract suites, browser suites, `pnpm verify`.
- Test callers of the purge functions were only listed, not each traced to its role.
- An untracked `vitest.nodb.config.ts` was in the worktree before I began. I started `tools/checks/run.mjs` by mistake and cut it off after a few lines; no tracked file changed.

---

# Joins of bundle 23 after 7158ad2158, at cfbef48577

Read only, by commit; nothing run. **No blocker. One must, three low.**

## Must
1. **`packages/i18n/test/i18n.test.ts:63-65` contradicts the joined catalog, so the unit test (and `pnpm verify`) will fail.** Merge da82250864 put `access` before `notifications`, `signin` in `packages/i18n/locales/en.json` (13704, 14087, 14112); the test compares `Object.keys(en)` in order and expects `notifications, signin, access`. Still so at branch head e54613e700. No user effect. Repair: move the `access` block behind `signin` in `en.json`, then `pnpm i18n:test-language`.

## Low
2. **Company sign-in from the picker after two minutes loses the joint sign-out** (`apps/client/src/views/picker.tsx:121`, `after-sign-in.ts:163`). `from` lives 120 s but is kept in component state and in `signinRefused` of the history entry. Pressed later, or after a reload, it is stale and the route sets no cookie; unless the workspace already has an `erp.browser` cookie, signing out there leaves the platform session alive. No wrong join, sign-in works. DECISIONS.md promises the join for company sign-in too. Repair: ask `tenants.handoff` again on that press and use the fresh `from`.
3. **Two answers to an old sign-in on `/settings/network`** (`apps/client/src/screens/settings.network.tsx:118,323,504`). TUI02 shows a message with a button that signs out; TUI01's client (`api.ts:217`) now also opens its sign-in window over the page. After signing in there the old message still stands; its button signs the person out and drops the typed ranges. Repair: drop the button, keep the sentence, as `views/settings/sign-in/Form.tsx` does.
4. **`printRefused` counts tabs the print leaves out** (`OpenPageProvider.tsx:93`; `childNodes` in `print/tree.ts`): a tab whose feature is missing can wrongly show or hide the PDF button. Older than these joins. Repair: share `childNodes`.

## Sound
- **Hand-off route.** `next` passes `localPath` (one leading `/`, no `//`, no backslash, printable ASCII, 512 characters), then is encoded into `/login?next=`: no open redirect or header injection. The client's `safeNext` is the same rule, stricter for `/login` and `/api`; `+` in `from` survives the encoding.
- **`from`.** Signed; a made-up or stale one sets no cookie. A foreign one should join nothing: the join looks only among sessions of the person who just signed in. `signinRefused` shows only to the user id it names. Library sign-ins and single sign-on both reach `joinBrowser`, so a sign-out still ends both sessions, except in item 2.
- **TUI02.** Scripted over en and ar-XB against both parents and base: no key lost or changed in any merge. Menu order 22, 24, 25; all rows of both parents' `entries.test.ts` kept. `/settings/network` needs `manageMembers`, `/settings/audit-log` also `audit.log`; both are under the signed-in route. `members.tsx` keeps both sides.
- **TBLK2.** `RuntimeDataProvider` keeps both memos and their dependencies. `members.ts` keeps main's `placesIn` checks; `mappedMember` is the removed function unchanged.
- **Print.** A page whose own record, or all of whose records, may not be exported is still refused, also beside a module view. `printNeeds` loads records only, so module-view rows reach no PDF; no block declares a module view yet.
- **Silent joins.** Line counts of base, parents and result for every file both sides changed in `packages` and `apps`: only the resolutions `--remerge-diff` shows differ. Changed beyond either parent: `after-sign-in.ts`, `handoff.ts` and their tests, all read. Chain E's join changes tests only; keeper-51's code joined cleanly.

## Not checked
No test run: item 1 comes from comparing the lists. Not checked: real browsers, a live company sign-in, the SQL of `signin_browser_join` (its rule is taken from the code's comment), the branches' own content, commits after cfbef48577.
