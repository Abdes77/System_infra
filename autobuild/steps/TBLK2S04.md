# TBLK2S04 · listView and oneView, with the views of people

## Outcome

What a function of today returns whole becomes a view with paging, filter and sort, and the members, the invitations, the roles, the names of colleagues and the seats are such views. Each person gets what the pages of today give them.

## Read

- autobuild/SPEC.md Q60.23, Q60.25, Q60.27 and "Corrections", 1, 8; docs/design/part-60.md section 4.2, 5
- packages/server/src/procedures/members.ts (the handler of `list`, `mapped`), src/auth/members.ts (`listMembers`, `listInvitations`, `countSeats`), src/scim/mapping.ts (`directoryManaged`); packages/api-contract/src/contract/members.ts
- packages/server/src/notifications/people.ts, src/procedures/people.ts; src/procedures/config.ts and context.ts lines 200 to 230 (`config`, `drawn`); `ResolvedRole` in packages/config/src/contract.ts
- packages/records/src/expr/evaluate.ts; packages/server/src/module-views and the report of S03
- packages/server/test/procedures/{members,people,many-invitations}.test.ts

## Owns

- packages/server/src/module-views/{list,one}.ts; packages/server/test/module-views/list.test.ts (new), cases in twins.test.ts
- packages/server/src/procedures/members.ts: its rows, invitations and seats taken out into functions that `members.list` and the views both call; one exported "all people" function in notifications/people.ts
- packages/module-registry/src/modules/{members,roles,people}.ts and the other places of a view

## Do not change

- any answer of `members.list`, `people.list`, `config.resolved`; who may call them; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

`listView(spec, load, { hidden?, can? })`, `load(ctx, params) → rows`; `oneView(spec, load, …)`, `load → row | null`.

- At most 500 rows are looked at, in the order `load` gives. More: `truncated: true` beside the rows, and one line in the log per view and process in an hour (view, number; no name of a person, no value). `nextCursor` works within the 500.
- Filter with `evaluator` on the pseudo type of S02. Sort: text with one `Intl.Collator('und')`, choice by the place of its option, no value last in both directions, equal values by id; the spec's `defaultSort`, else the order of `load`.
- `null` of a `oneView` is `row: null`, for "not there" and "not yours" alike.
- Errors of the sign-in library are mapped as in `members.list` (`mapped`), so that a view refuses as its twin does.

| View | Twin | Feature, grant | Columns |
| --- | --- | --- | --- |
| `members.all` | `members.list` | `core`, `manageMembers` | id is the user id; `name`, `email` (sort, filter), `roles` (text: the names, see below), `joinedAt` (sort, filter), `directoryManaged` |
| `members.invitations` | `members.list` | the same | `email`, `roles`, `createdAt`, `expiresAt` |
| `members.seats` (one) | `members.list` | the same | `used`, `limit` (absent when there is none) |
| `roles.all` | `config.resolved` | `core` | id is the role id; `name` in the caller's language, falling back as the app does, `key`, `portal` (yes or no) |
| `people.all` | `people.list` | `core` | `name` only: never an address, never a role |

- No field type holds a list of ids whose options a spec cannot name (`choice` and `multiChoice` want them in the spec). So `roles` is one text: the names in the caller's language, by the order of the configuration, an id without a role left out. It is neither sortable nor filterable. The ids are left out and named in the report; the track that builds the form of a member's roles (TBLK7) adds what it needs.
- `members.list` asks each member's roles one by one. Where a function reads them for all at once, both use it, if the answers stay equal; else leave it.
- `people.all` in a preview, in a support session and for a member without rights: as `people.list`.

**The places of a new view** (all in this step, or the main tests go red): its spec in `packages/module-registry/src/modules/<module>.ts` with its line in `index.ts`; its procedure in `packages/api-contract/src/contract/views.ts`; its handler in `packages/server/src/procedures/views/<module>.ts`; its isolation input (made by the helper of S01) in `packages/server/test/isolation-inputs/views.ts`; its row in `packages/server/src/assistant/rules/views.ts`, of the class of its twin; English texts of its labels in `packages/i18n/locales/en.json`, in the module's own namespace (`ar-XB.json` as the repository makes it); `pnpm modules:catalogue`. No new feature key and no `publicApi`. The class of `members.*` in the assistant is `read` as its twin's; the words must not tell the model to use both.

## Done when

- list.test.ts: 0, 1, 25, 499, 500 and 501 rows; filter and sort on each type; Swedish, German, Arabic and Greek names in the order PostgreSQL gives with `und-x-icu`; the log line once; a name in `can` outside the module is an error at start
- twins.test.ts for the five views, at least 200 rounds together, among them a member without `manageMembers`, a member of two workspaces, somebody removed a moment ago
- `members.list` answers the same bytes as before on the fixtures of its tests; those tests are unchanged
- the suites named in S01 and the checks named in S03 pass with the new views

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/module-views`
- `pnpm test packages/server/test/procedures/members.test.ts packages/server/test/procedures/members-roles-limit.test.ts packages/server/test/procedures/people.test.ts packages/server/test/procedures/many-invitations.test.ts packages/server/test/procedures/config.test.ts packages/server/test/scim`
- `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant`
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S08 (order 1214): it comes after the review of TBLK2S08, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Read each view beside its twin. Does `people.all` or `roles.all` give a person anything they cannot read today, in a preview or a support session too? Is the change to `members.ts` only a move?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Changing a member, an invitation or a role (TBLK3); any page (TBLK5, TBLK7).
