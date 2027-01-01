# TUI02S11a · Page "Check access": what a member may see and do, and who can see a record

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. One step with one whole run in place of two (orders 1031, item 2, and 1214). It opens the second part of the track (order 1264) and needs nothing of S13b to S13d, so it can be built ahead. Its two parts are the two views of one page file. They have their own briefs, and **each of them holds in full**, every "Done when" item included:

| Part, in this order | Brief |
| --- | --- |
| The page for a person (QU02.7) | `autobuild/steps/TUI02S11.md` |
| The list of people for a record (QU02.8) | `autobuild/steps/TUI02S12a.md` |

Only this differs from them: there is one report, `autobuild/reports/TUI02S11a.md`, with one line `Verify: GitHub` (section 8 of `autobuild/steps/TUI02-DESIGN.md`), and what is said below under "The code since the briefs were written".

## Outcome

From the members page an admin reads in words what a person may see and do and through which role; by address with a record, who can see that record and why; and goes from the list to one person and back.

## Read

- the two briefs above and what they name under "Read"; autobuild/steps/TUI02-DESIGN.md (sections 2 to 6, 8, 9)
- autobuild/reports/TUI02S10.md, "Deviations" (what the server answers now)

## Owns

- what the two briefs own, together, the one test named below, and nothing else

## The code since the briefs were written

- **One address, three views.** `member` given: the person's page, with or without `record`. `type` and `record` without `member`: "Who can see this record?". Neither: a person is picked first. Build the page once with all three, not the list on top afterwards.
- TUI02S13b wrote `e2e/access-closed.spec.ts`. Its test "the screens of the second part are not there" says what this step makes false: delete that one test, whole, name it under `Changed tests:`, and change nothing else in the file (TUI02S16 extends it). `tui02-checks.mjs absent` belongs to the first part and is not run any more. Built ahead without that file, the deletion is done when the patch is applied.
- TUI02S13a comes before this step: the namespace `access` is in `packages/i18n/src/init.ts` and in the list of `packages/i18n/test/i18n.test.ts`, so only keys are added; `apps/client/src/views/access/` holds the audit log's files. Those stay in the chunk of the audit log: neither page imports the other's files.
- `roleSetup` of `e2e/unit-field.ts` publishes one role that may only create, and gives it as the only one. The rules, the second role, the field's tag and the tag rule go in through its argument `more`, in the same publish; then `members.setRoles` with both roles. `roleSetup` puts the person's own roles back.
- `access.viewers` ends in a general error when the record is saved again during each of its five tries: the state "error with Try again", no text of its own.
- `people.list` takes at most 100 `ids` a call. `packages/builder` is protected: a fault in the condition words goes under `Review items:`.

## How the tests wait for the server's 30 s

`access.explain` and `access.viewers` judge through the server's cache of a member's roles and units (30 s), and **one call of `access.viewers` fills it for every member of `nordic`**. The spec files run in the order a11y/access, access-explain, access-rules, access-scopes. So:

- `e2e/access-explain.spec.ts`: roles and units are set before the first call about that person; then `access.explain`, and for the list `access.viewers`, is asked with `expect.poll` (35 s) until the new roles and units are in the answer. Only then the page is opened: what it reads is not asked again.
- `e2e/access-rules.spec.ts`: the last test asks `me.get` of `sales@` with `expect.poll` (35 s) for the new role before it opens the builder; the field editor's test waits the same way for the unit of `branch@`, with a company it makes and removes through the API. `access-scopes.spec.ts` waits already.
- Never a fixed sleep, a longer limit or a new order of the files. Set up both tests of the page together where that saves a wait; no assertion goes.

## Blocks first

Nothing new is chosen; the reasons stand in the two briefs. The report has their two lines word for word: `NOT FROM BLOCKS: /settings/access-explain: …` and `NOT FROM BLOCKS: /settings/access-explain, list of people: …`.

## Done when

- every "Done when" item of TUI02S11.md and of TUI02S12a.md is met; the report goes through them under a heading for each part
- `pnpm test apps/client/test` passes, with `access-explain-page.test.tsx` and `access-viewers.test.tsx`; one case goes from the list to a person and back to the same place
- `PICTURES_DIR=.tmp/gate-pictures pnpm test:e2e e2e/access-explain.spec.ts e2e/access-rules.spec.ts e2e/a11y/access.spec.ts e2e/members.spec.ts e2e/access-closed.spec.ts` passes, twice in a row, and `node autobuild/steps/tui02-checks.mjs pictures check-access check-access-record who-can-see`; you looked at each stored picture
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 2.5 0.5` pass (the smaller number holds once main has the first part; it wins over the number in the two briefs); the line `First load:` says the reading before and after, 0.1 kB or less of the step's own is the aim
- the report has `Browser seconds: access-explain.spec.ts …` and `Browser seconds: access-rules.spec.ts …`, each on a line of its own, with the seconds of the other two files too
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- what the two briefs put out of scope; the button on a record and the proof of all pages on the real router (TUI02S12c).

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, `packages/builder`, `packages/blocks`, `packages/runtime`, the server, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. How a page gets its address and its entry stands in section 3 of the design file, and no route is written.
`docs/DECISIONS.md` also gets the line: "- TUI02 plan, 31 December 2026: TUI02S11 and S12a are one step, TUI02S11a, and TUI02S12b and S15a are one, TUI02S12c, each with one review and one whole run (orders 1031 and 1214). Every check, bound and "Done when" of the four stays."
**Reviewer** (an agent that saw nothing of the building): take the two parts one after another, each against its own brief. First what the page says where the answer is `null`, `other`, `field: null` or refused, and that it never says "Yes" or names something there; then what the list says of people, and the wait for the 30 s. The review report has a heading for each part with what was checked, "nothing found" included. Changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
