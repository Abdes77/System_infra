# TBLK3S09 · First operations, and no new right

## Outcome

The four acts on members can be named by a page: invite, change roles, remove, revoke an invitation. A test proves for every operation of the catalogue, for every kind of person, that going through the operation gives exactly what calling its procedure by hand gives; later tracks add a line and get the same proof.

## Read

- autobuild/SPEC.md Q60.48, Q60.49; docs/design/part-60.md section 4.1 (the bullet "An operation asks before it acts"), and in section 5 the numbered list and the rows that name operations, `runOperation`, a hidden button, a label "Open"
- packages/api-contract/src/contract/members.ts; packages/server/src/procedures/members.ts lines 88 to 140 (`checkRoles`, `refuseDirectoryManaged`) and 373 to 532 (what each refuses), packages/server/src/auth/refusals.ts; apps/client/src/views/settings/members.tsx lines 65 to 121 (`MEMBER_PROBLEMS`: codes and texts that exist, and how a refused role is told)
- packages/module-registry/src/{operation,parts}.ts, src/modules/{index,members}.ts (the three views of members are in main); docs/HOWTO.md "Name a module's view or operation"; tools/checks/module-catalogue.mjs (head)
- packages/runtime/src/data/{modules-operations,modules-run,keys}.ts (`readAgain`; `moduleViewKey`), data/modules/access.ts (how a view is read and kept), packages/runtime/test/modules/{confirm.test.tsx,stand-in.ts}; apps/client/src/module-call.ts
- as patterns: packages/permissions/test/matrix/part-45-payments.test.ts, packages/server/test/procedures/{support.ts,members.test.ts}, packages/server/test/isolation/api.ts, packages/server/test/device/support.ts (`supportSession`); tools/kpi/k1.mjs and k2.mjs (heads: which files they run)

## Owns

- packages/module-registry/src/modules/members-operations.ts (new) and, in members.ts of main, only the list `operations` of its one `defineModuleParts`; src/catalogue.json (generated), test/members.test.ts (new). modules/index.ts has its entry already
- **reading views again**: `readAgain` in packages/runtime/src/data/modules-run.ts, the member `modules` of `RunAround` there and in render/OperationsProvider.tsx, and the cases of packages/runtime/test/modules/{run.test.ts,run-helpers.tsx,operations.test.tsx} that hand in `reread`
- packages/permissions/test/matrix/part-60-operations.test.ts with part-60-operations-cases.ts (new); packages/server/test/isolation/part-60-operations.test.ts (new); packages/runtime/test/modules/attacks.test.tsx (new)
- packages/i18n/locales/{en,ar-XB}.json: `modules.members.*`, only texts that `shell.members.*` does not have (the top-level namespace `members` belongs to the views of main and is not touched); docs/DECISIONS.md; autobuild/kpi.json, docs/KPI_LOG.md (written by the commands)

## Do not change

- packages/server/src/**, packages/permissions/src/**, packages/api-contract/src/**: an operation learns no right and needs no change there. If one seems needed, that is a finding.

## Interfaces

| Operation | Args | Row | `confirm` |
| --- | --- | --- | --- |
| `members.invite` | `email` (e-mail address), `roleIds` (1 to 50 different ids, `names: 'role'`) | none | yes: it sends an e-mail outside and gives access |
| `members.setRoles` | `userId` (`names: 'person'`), `roleIds` | `idArg: 'userId'` | yes: it gives and takes rights |
| `members.remove` | `userId` (`names: 'person'`) | `idArg: 'userId'` | yes, `danger` |
| `members.revokeInvitation` | `invitationId` (`names: 'invitation'`) | `idArg: 'invitationId'` | yes, `danger` |

- Each over the procedure of the same name, input as it is (no `toInput`), no `commandId` and no version: these procedures have none, and this track does not change them. So a lost answer gets no *Try again* (TBLK3S02b). `result` is absent, no `quiet`.
- `errors` as `MEMBER_PROBLEMS` has them (the form of TBLK3S02b), with the same texts; since the merge these include `exceeds_own_rights` (at `roleIds.<role id>`), `last_admin` and `out_of_range`. Two refusals have no line there and get one here with a text of ours: `VALIDATION:rate_limited` at `email` (the invitations of a day) and `VALIDATION:directory_managed` at `userId` (the company's directory decides the roles). Read the procedures once more for others.
- **The words.** `setRoles` replaces every role the person has, and a page can bind one value only, which becomes a list of one: its text says in so many words that the roles below take the place of all roles {{name}} has now. `remove` says what is lost, `invite` that an e-mail goes out and what the address may do then.
- **`refresh`** names the views of main that an act changes: `members.invitations` and `members.seats` for all four, `members.all` too for `setRoles` and `remove` (both can also cancel invitations the person made, and seats count open ones). After a removal `people.all` has one name less: name it there too. Say in the report what you found in the procedures.
- **Reading a view again.** Until now the run handed the names to `modules.reread`, which nobody gives. `readAgain` itself asks every answer of the view again, under `moduleViewKey(tenantId, view)` of data/keys.ts, only while the press is still of the person signed in, and as it does for records: after a run that ended well, after one nobody knows the end of, after `CONFLICT`. A read that was on its way was asked before the act, so it does not stand as the answer: it is dropped first. A view nobody has on screen asks nothing. Then the optional `reread`, the member `modules` of `RunAround` and the stand-ins for them in the tests go; each case of run.test.ts that used one proves the same with the requests of a view (`viewServer` of stand-in.ts) or with the key that is asked again: none is dropped or asks less. Once through the real provider: a page that draws `members.all`, `members.remove` on it, one more request and the row is gone.
- The operations stand in a file of their own; `members.ts` keeps its views as they are and takes the list in. Then `pnpm modules:catalogue`.

**The proof** (`part-60-operations-cases.ts` holds what a later track adds: for each operation good inputs and how the workspace is prepared; an operation of the catalogue without its line fails the test).
- People: the roles admin, sales and viewer of the template, a role with `manageMembers` alone, a member without a role, a support session that may only read, a person of the portal, somebody signed out; for an operation whose feature can be off, also with it off. Generated from the `meta`, not listed by hand.
- For each: two workspaces made alike; in one the way of the browser (the catalogue entry, `toInput`, the name's procedure over the client app with that session), in the other the procedure with an input written by hand. Equal must be: status, code, issues, the answer but for ids and times, and what was written (rows, audit rows, outbox topics).
- `operation(name)` is `null` exactly for the people whom the procedure refuses for the grant or the feature. Both ways: no button for nothing, no button missing.
Make the workspaces once per file and share them; the matrix file ends in under 10 s, the isolation file in under 2 s. No transaction stays open longer than about 5 seconds (board order 1414): the change feed of every database of the server waits for it. The suites that hold them have limits of their own, 100 s (K2) and 240 s (K1), which are never raised, and no case is cut for them. K1 stands at its limit: main's acceptance run of 1 January 2027 stopped it at 240 s, so it is read with `pnpm kpi:k1`, which runs to its end; K2 was read at 61, 84 and 113 s on 31 December and at 86 s on 1 January. So **before you write a test, run `pnpm kpi:k1` and `pnpm kpi:k2` once, alone on this machine**, and once more at the end. K2 has to stay under 100 s; when it was over that before the step, the step adds at most the 10 s of its file and the report says so. `K1 suite:` and `K2 suite:` give the seconds before and after.

**The attack cases** of design section 5 that name an operation: in the isolation file, ids of another workspace in every arg (the procedure's own refusal, nothing written on either side); in `attacks.test.tsx`, with the real catalogue: a page that names an operation of the staff app, an unknown one, `constructor`: "not available", no request; a hidden button pressed by script; `members.remove` and a rise to admin behind a button labelled "Open", each with the **real catalogue entry**: the question holds the member's name and address, the role's name, and that all other roles go; another member's id through `value` beside a row of somebody else.

NOT FROM BLOCKS: none: this step has no screen.

**From the review of S04:** an operation that gives access declares `confirm.tone: 'danger'` as one that removes does; the question then begins at the button that does nothing.

## Done when

- `node tools/checks/module-catalogue.mjs` passes and `pnpm modules:catalogue` changes nothing; the four entries carry feature, scope, grant and effect of their procedures
- run.test.ts holds the cases above, `grep -rnw reread packages/runtime/src/data/modules-run.ts packages/runtime/src/render/OperationsProvider.tsx packages/runtime/test/modules` finds nothing (elsewhere the word is another thing and stays), and views.test.tsx, rows.test.tsx and chunk.test.tsx pass unchanged
- the three new test files and members.test.ts pass; the report has `Matrix:` (operations, people, cases), `K1 suite:` and `K2 suite:` (seconds before and after)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0, one after the other
- `tblk3.sh static`, `tests` and `shell` exit 0

**Existing code first** (builder rule 14): platform code: the patterns named under "Read"; no search. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/module-registry packages/config packages/api-contract-admin packages/runtime packages/builder packages/i18n packages/blocks packages/blocks-staff packages/site packages/ui packages/permissions apps/admin apps/client apps/portal apps/workspace tools/modules packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts packages/api-contract packages/server/test/module-views packages/server-admin/test/module-views`: every test of the packages this step touches and of those that use them; the rest of packages/server and packages/server-admin is in this step's whole run.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load. modules-run.ts is not in it, OperationsProvider.tsx is: the member that goes makes it smaller.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** **This step carries its own whole run** (those of S04, S06 and S06b are behind it): after the review the orchestrator gives `tblk3.sh publish TBLK3S09`, waits with `tblk3.sh await TBLK3S09` and only then gives the gate, which asks for it, because the step adds tests to `packages/server` and `packages/permissions`, whose whole suites are most of all tests.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work, and you decide on a matter of permissions: read the code against the rules below as somebody who wants to get round them, and write a failing test for each way you find before you repair it. Compare each entry with its procedure and its `meta` yourself. Does the test fail when you give an operation a wrong procedure, drop a grant from an entry, or let the two ways differ in one issue (try each)? Does the hand-written side really bypass the catalogue? Is there a person, a session or a state for whom the two could differ and who is not in the table? Do the questions say in plain words what is given, taken or sent? Does `readAgain` ask for a view in the name of somebody who is no longer signed in, or of another workspace (try it)? Does every operation that removes, gives access or sends outside declare `confirm`? Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- The views of members themselves, and how views are read (data/modules.ts, data/modules/access.ts: TBLK2; who changes the hooks of one changes the other too); the members page (TBLK7); operations of other modules; any change to `members.*`.
