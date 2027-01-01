# TUI09: what the chain session ordered (23 December 2026)

Track TUI09, part 59: "Everyday work on customers: the timeline with comments, logged calls and
meetings, quotes and the calendar, for sales people". Branch `claude/final-build-tui09`, started from
main 507155d4; push to no other branch. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`; report as
`autobuild/CHAIN_D.md` says, send nothing to any other session. Difference 5 of CHAIN_D.md ("No screen")
is void here: this track builds screens. The corrected rule 16 of `autobuild/RULES.md` holds.

## The spec and its sources

`autobuild/specs/TUI09/SPEC.md` is written as the first step of the plan and reviewed with the plan by an
agent that did not see the work. Sources, in this order:
1. `docs/REQUIREMENTS.md` sections 4.1 and 23 (and 21 where a user's own arrangement touches a page).
2. `autobuild/designs/vanyre/BRIEF.md` and its mock-ups: detail 24 `BlockDetail`, form in a drawer 25,
   calendar 23 `BlockCalendar`, list 13 and 05, the phone versions.
3. `docs/design/part-59-screens-first-cut.md` sections 2, 3, 4 and "TUI09", nine steps: the timeline block
   with comments and changes together; writing a comment and mentioning a colleague; reply, edit, delete
   with the browser and accessibility suites; the timeline with related records; logging a call, a
   meeting, an e-mail; quotes, list and page; quote lines, total, "New quote" on a deal and the print
   button; the calendar of tasks and meetings; the browser and accessibility suites of the CRM pages.
4. Rows 40 to 42 and 77 to 81 of `autobuild/UI_DEFERRED.md`, with the specs and reports of the tracks that
   left them (T07C steps S06 to S08; T10D steps S01, S03, S04, S06, S09; under `autobuild/archive/`).

The spec numbers its requirements QU09.<n> and says for each screen: which procedures of main it calls
(they exist: find them; write no new server code unless a screen proves a procedure missing, and then
tell the chain session before building it), its states (loading, empty, error, no permission), phone
width, keyboard and screen reader, catalog texts, and its tests. Find first what already stands in main
(blocks of `@erp/blocks`, parts of `@erp/ui`, CRM pages in `templates/crm` and `apps/`): extend it, build
nothing twice.

## Rules for screens (CLAUDE.md, REQUIREMENTS 23, board orders 79, 80 and 88)

- The design is the owner's mock-ups. A screen with no matching mock-up is built from the same parts and
  tokens; nothing is invented for one screen.
- Built-in text comes from a catalog, labels are language maps; logical directions (start/end); colours
  only from design tokens (`pnpm check` runs design-colors); blocks get data only through the hooks of
  `@erp/blocks`; every block names a feature key (a new key starts off).
- No CRM-specific code outside `templates/crm`: a timeline, a calendar and a quote page are general
  blocks; what is CRM is the template that places them.
- The screen computes no right itself: the server's answer decides, and a page opened by its address is
  checked again on the server.
- Every screen has its browser test and passes `pnpm test:a11y` at desktop and phone width, in English and
  in the right-to-left test language. Existing browser and accessibility tests are never loosened.
- THE SHARED SHELL, NAVIGATION AND TOKENS ARE NOT THIS TRACK'S: TUI01 (chain A, branch
  `claude/final-build-tui01`) alone changes them. Build against today's shell, change nothing in it. What
  is needed from it (a menu entry, a place for a page's main button on the phone) is written to the chain
  session in one message; the track goes on with what does not need it.
- The print button is a step of TUI10 that the quote page uses. Before the step that needs it: fetch
  `claude/final-build-tui10` if it exists and use its button if it is there; else build it exactly as the
  first cut describes for TUI10 and tell the chain session.
- Nobody asks the owner about a screen: where the first cut lists a question (its section 3), take its
  default, write one line in `docs/DECISIONS.md`, go on.
- At closing, save pictures of each screen in its main states (desktop and phone) where the report can
  name them.

## Rules of the board of today

- Lists to which both sides added keep both in a merge. Do not merge origin/main unless a step needs
  something newer or the chain session says so. Never rebase.
- A test that makes a staff member ends with `afterAll(removeSupportStaff)`.
- The acceptance limits are nearly full (16,195 of 16,200 s): a new suite brings its own room by
  measurement; a track raises no limit.
- K1 (`pnpm kpi:k1 --gate`) is near its 240 s limit in main and repaired there: if it ends on time and not
  on a leak, note it and go on. K6 (first load, the shell's size) must hold: pages load their code only
  when opened. A test group's own time budget is measured with one worker, its wall time apart.
- Loaded runs are slow today. A red in a full verify only on inbox/send/window KINB5 'through the job',
  ads-wire-tiktok 'answers createAdGroup', packages/runtime/test/feed.test.ts 'the poller: timing',
  packages/permissions/test/matrix/scopes.test.ts, KINB9 or e2e builder-many-roles is not this track's
  change: run the file alone, note it, go on. Never weaken a test or a check.
- `node tools/checks/frozen.mjs --reviewed` fails with "no merge commit holds ..." in a shallow clone: run
  `git fetch --unshallow origin main` first.
- Change nothing under `tools/checks` unless a rule of `docs/HOWTO.md` for a new block says so.
- GitHub's jobs deploy nothing: a Deploy line says what a release needs.

## Models and agents

Plan and spec: Opus, high. A build step that follows the spec in one package with its tests named: Sonnet,
medium. A step across packages, or one that failed once: Opus, high. Every review: Opus, high, by an agent
that did not see the work. No Fable: a review owed on the stronger model (tenant isolation, sign-in,
permissions, money) goes as a line into `autobuild/FABLE_OWED.md`. Each agent gets one step only: its text,
the files it names and the commands that prove it. Steps that do not depend on each other and own
different files may run side by side. Commit and push at the end of every step.

## Closing

The pull request lands through the one lane: after "ready" do not merge main or push until the chain
session writes "at the head, merge main". Never ask the owner anything, never end on a question: take the
default of the plan documents, write one line in `docs/DECISIONS.md`, go on.

## Later orders, through the chain session (23 December 2026)

- Order 128: TUI10 builds `print.button` on `claude/final-build-tui10`. BEFORE TUI09S12 STARTS the track session asks the chain session for the state. A commit of TUI10 is there: S12 takes it. None: S12 builds it exactly to `docs/design/part-10.md` 4.2 (settings typeId, recordId, templatePageId?, label?), and the commit goes to the chain session.
- After TUI09S04: send the chain session the commit in which `form` and `detail` `Component.tsx` have their final shape, with where a field row is drawn in form, where the value inside `<dd>` is drawn in detail, and where the button row ends (order 119, TUI02's "Who can see this").
- Orders 132 and 139: GitHub's browser suite runs on three machines, each part from a fresh database. Until chain A's repair is in main, a screen track's browser proof at closing is GitHub's `e2e` on its pull request plus its own specs run locally; `test:e2e` not run whole here stands as "not run whole locally", never as met. BEFORE TUI09S17 STARTS: look what main says by then and correct the checks of S17 and S18. Main is not merged for this.
- Closing merge: once TUI01's part A is in main, the buttons of `detail/Actions.tsx` and `list/CreateButton.tsx` go into `MainAction` and `PageAction`.
- Order 175 (24 December 2026): `print.button` is built and reviewed on `claude/final-build-tui10`, commits 390a0ad54 and e6914b700; TUI09S12 takes both and builds none. This replaces the line on order 128.
- Main a72ccf2f3 holds rule 16 and the agent files.
- Order 193: the record page's header (label as title, breadcrumb, status badge) comes with TUI01's part B; do not wait for it. Part A (MainAction, registerShellEntries, one file per page) is ready the evening of 24 December at the earliest.
- Orders 198 and 207, for the closing merge of main (3dc414200 or later): tests that call audit or schedule procedures need the new input `calendarBusy`; lists of limits, field types (`legalEntity`), restore kinds and connection uses (`packages/server/src/connectors/uses.ts`) need main's entries (`webhooks.deliveries_month`); a fake that is closed gives the shared one back; a stored import line carries only commandId, cells, version; every sign-in mail goes through `afterAnswer()`; never trust an e-mail address of a lead (`leadIsTheirs()`). Known red of main: `node tools/checks/report.mjs` on the line `kpi:k1:selftest`; record that one line as main's own and close on the rest; if the gate cannot do that without a change of gate code, tell the chain session and wait. Never touch `packages/db/test/contract/sql-isolation.test.ts`; over its 5 s, tell the chain session (repair: pull request 174).
- Order 250: after every merge of main, before any run, read `git diff origin/main <merged head> -- <each file that was in conflict>` for lines REMOVED from main's side; each is explained or put back.
- BEFORE TUI09S16: ask the chain session for TUI01's reviewed commit of the right-to-left Dialog repair (order 151, 252).
- The commit for TUI05, TUI02 and TUI06 was 2588982a0 (sent 24 December 2026).
- Orders 255 and 270, at the next merge of main (cc4631227 or later): between two steps, a real merge commit (no squash, no rebase); take main's `autobuild/ab.mjs` and main's whole `packages/server/test/isolation/world.ts` (`fingerprint`) and add only our own fixtures; `pnpm kpi:k1` always with `--gate`; `pnpm check` fails when a test named in `docs/security/findings.json` is gone; the lint rule for floating promises holds for all code; the local test database is rebuilt by itself at the start of a run (step 0 of the gate notes is then not needed).

- Order 284 (chain session, 24 Dec): TUI01's reviewed Dialog repair is commit 65177944218422b56aa13be2183b597cff0c46c0 (dialog.tsx, switch.tsx, ModalHost.tsx, e2e/dialog-place.spec.ts). Cherry-pick it unchanged between two steps before TUI09S16; never change those four files; at the merge of main keep it once.
- Order 286 (chain session, 24 Dec): an amount typed before money.context answers must not be saved in USD: step TUI09S05b. When it is closed, tell the chain session the step's id and the reviewed commit. The premise was corrected: in main the input never asks the context at all, so every new amount is USD.
- Form review rule (chain session, 24 Dec): every review of a form runs an untouched save (create and edit) and compares it with what the server does by itself; stands in the briefs S08 to S10 and S13 to S17.
- Order 316: the rows for calendar, list, detail and form in TUI10's setting-ties.ts are its step TUI10S06a, interrupted until 29 December; not ours to build.
- 24 Dec: main (615c860cc or later, with TUI01's dialog repair) is merged between two steps, after S05b, with a real merge commit.
- Order 338 (24 Dec): with pull request 184 K1 refuses a platform/auth table with tenant_id, organization_id or reference_id that has neither an entry in readFingerprint (packages/server/test/isolation/world.ts) nor a true reason in NOT_COMPARED (whole.ts). This track adds no table; a red K1 naming a table is this rule, not chance. Never take a table out of the fingerprint.
- Order 387 (24 Dec): two people of one workspace in one browser: client state beyond the runtime's cache is keyed by the user id of me.get or dropped when it changes, never record values in localStorage; the runtime's own gap is chain C's repair, not ours. Stands in the briefs S07 to S17.
- 24 Dec: TUI10's rows for calendar, list, detail and form are closed: 8d35c67cd on claude/final-build-tui10-d (TUI10S06a). Never cherry-pick it (it needs TUI10S03); it comes with main. No step of ours depends on it. A block stands an empty or missing section, column list or source without an error. A page whose stack is empty stays in the menu; a button to a page that went shows "not found".
- 24 Dec, before every full verify and every K1 or K2 gate run: a clean local test database. Step 0 of the gate notes (rebuild `erp_test`) does more than the prune the rule names; note "erp_test rebuilt, 0 tenants before". "Green alone" of a chance red counts only on a rebuilt or pruned database (`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, local only, then `vacuum analyze`).
- 24 Dec: `store-answer.test.ts` "memory-separate" (TS9B-16-1) is a known red: time-out only, the ONLY red of the run, green alone 2 of 3 on a clean database, exit 1 always named. TUI05's 5b1382a36 also adds an entry to screen-refs.ts (list viewId: refused): who lands second merges both lists by hand and runs packages/server/test/assistant.
- 24 Dec: TUI10's S06c (claude/final-build-tui10-d) changes one condition each in detail/Component.tsx ("Edit") and list/Component.tsx ("New record", rows, cards): a control whose action leads nowhere is not drawn. Who lands second joins both by hand and runs both tracks' tests of the two blocks. Read that branch before touching the same buttons (the MainAction/PageAction move at closing).
- Order 448 (24 Dec): two faults of the shared record store in main, repaired by the keeper (repairs 5; nobody else changes packages/records/src/store): a list paged by createdAt/updatedAt leaves out or repeats rows of the same instant (batch writes, imports, seeds); a filtered list is slow on a table without statistics. A paging test of ours on rows of one instant proves nothing until then; a red there after a batch write may be this: tell the chain session, no workaround in a block. Main 60cd040ec holds pull request 184 (order 338 counts from the next merge).
- 25 Dec: TUI05 merges our a133c6562 (S01 to S07) into its branch. So: tell the chain session in one line at a step's close when an export, block setting, procedure or hook of S01 to S07 is renamed, removed or changes its meaning; everything we bring is behind its feature key (off) or whole in itself at every step's close, because it may reach main with TUI05 before our acceptance; whoever reaches main second finds those files already there.
- 25 Dec, 03:17 UTC: account full at about 05:45 UTC until 29 Dec 21:00. No full verify after 04:30 unless saved by itself; push every 20 minutes from 04:45; no new step whose build cannot be pushed by 05:15. Next merge of main: order 705 (`utcText`, `afterSql`, no own copies). Known chance case: `packages/intake/test/plan-size.test.ts`, "50 tables of 500 columns", red by its milliseconds alone.
- 25 Dec, chain E: the track is built on `claude/final-build-tui09-e`; the chain session is that of `autobuild/CHAIN_E.md`, also where a brief or a line above names another. Order 685: the repository is public; the steps of an attack on a fault not yet repaired in main go into no pushed file or commit. Order 730: a new suite is named "not in the acceptance run yet". Order 679: no `URL.canParse`. Order 810: no tenant column named `version` that is not a save counter. After main 9d38f8b31: the floor of `test:e2e` is 199, of `test:a11y` 30.
