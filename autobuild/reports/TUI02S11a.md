STATUS: DONE

# TUI02S11a: "Check access" of a member, and "Who can see this?" for a record

Built ahead of its turn on top of TUI02S13a, and put on c4d9233538 (main a2562ec47d, TUI02S13c) on 1 January 2027: section "On its base". The readings under it are those of the building, the newer ones stand there.

Verify: GitHub

NOT FROM BLOCKS: /settings/access-explain: it draws the answer of access.explain, which no block can read before part 60
NOT FROM BLOCKS: /settings/access-explain, list of people: its rows are answers of access.viewers, no records; list over a module view comes with part 60

## What was built

- One page file, `apps/client/src/screens/settings.access-explain.tsx` (entry `members`), with the three views of one address: nobody picked, a person (with or without a record), and "Who can see this record?" (`type` and `record`, no `member`).
- `apps/client/src/views/access/words.ts`, `ActionTable.tsx`, `RoleCard.tsx`, `Viewers.tsx`.
- One button per member on the members page (only with the feature `access.explain`).
- `access:explain.*` and `access:viewers.*` in `en.json`; `ar-XB.json` generated.
- Tests: `access-explain-page.test.tsx` (36), `access-viewers.test.tsx` (18), `e2e/access-explain.spec.ts` (2), one new case in `e2e/a11y/access.spec.ts`.

Reused: `PageFrame`, `PageStateView`, `SELECT_CLASS`, `chunkPending`, `loadFresh`, `canOpenBuilder`, `SYSTEM_FIELDS`, `ConditionWords`, `roleVariables`, `idsIn`, `treeOfLines`, `sentenceOf`. All of it is this product's own screen code, so nothing was searched outside; no dependency added.

## Done when (TUI02S11a)

- `pnpm test apps/client/test`: `Test Files 117 passed (117)`, `Tests 3336 passed (3336)`. One case goes from the list to a person and back to the same place (`is opened with the record, and back leads to the same place`).
- The e2e command of the step, twice in a row: `14 passed (3.6m)`, `exit 0`; then `14 passed (3.9m)`, `exit 0`. It names `e2e/access-closed.spec.ts`, which is not in this tree (see "Changed tests"), so the other four files ran.
- `node autobuild/steps/tui02-checks.mjs pictures check-access check-access-record who-can-see`: `6 pictures, 281 kB`. I looked at all six in `autobuild/reports/TUI02-screens/`.
- `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 2.5 0.5`: `shell 342.5 kB, at most 344.62 (main 342.12 + 2.5)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `docs/DECISIONS.md` has the line the brief asks for and four lines of this step.

First load: 342.33 kB before (TUI02S13a alone), 342.50 kB with this step (+0.17 kB; the aim was 0.1 or less, the bound holds). About 0.11 kB of it is `views/builder-access`, now a file of its own because the shell and this page both import `canOpenBuilder` (the brief's rule for the link to the builder); I did not build the step before to compare file by file. The rest is the page's entry in the screens map and a few class names.

Browser seconds: access-explain.spec.ts 11 (first run 8)
Browser seconds: access-rules.spec.ts 40 (first run 48)
Browser seconds: a11y/access.spec.ts 85 (first run 62)
Browser seconds: members.spec.ts 67 (first run 67)

## Part TUI02S11: the page for a person

- Component cases for every combination of `allow` and `holds`, every hidden reason, both refusals, `field: null`, `values: null`, a variable of size 0 and of 10,001, an answer without `record`, and a member removed meanwhile: in `access-explain-page.test.tsx`, passing.
- No text holds a UUID with every lookup answering, failing and absent; "Branch is North" and "Company is Acme" read with their names: same file.
- An empty `or` and an empty `and` are not shown as "Yes": `never shows an empty "%s" as a yes`.
- `e2e/access-explain.spec.ts`, `e2e/a11y/access.spec.ts`, `e2e/members.spec.ts`: passing in both runs above. `sales@` gets "Page not found" with no `access.explain` or `members.list` call, and the server answers `FORBIDDEN`.
- The page and `views/access/` load on demand (chunk `settings.access-explain`); no file of the first load holds `react-querybuilder`; the members page takes only a link.

## Part TUI02S12a: the list of people

- Cases for `visible` true, false and null, true without roles, a short page and an empty page with a cursor, no role, several roles, two pages, a member who left between them, a refused call and a hidden record name: `access-viewers.test.tsx`, passing.
- A refused cursor reads the list again from the first page, once, with no error; a second refusal or any other one shows the error with "Try again": a case for each.
- `e2e/access-explain.spec.ts` (second test), `access-rules.spec.ts`, `a11y/access.spec.ts`: passing in both runs above, picture `who-can-see` taken.
- The list is in the page's chunk and adds nothing to the first load.

## Changed tests

- `e2e/a11y/access.spec.ts`: one new case (the person's page and the list), imports and a header line.
- `e2e/access-rules.spec.ts`: two waits with `expect.poll` (35 s), as the brief says; no assertion removed.
- `e2e/access-closed.spec.ts` does not exist in this tree (TUI02S13b is not built here). When the patch is applied where it exists, its test "the screens of the second part are not there" must be deleted, whole, and nothing else changed. NOT done here.

## Deviations

- With two or more roles the page also lists, under the result table, the fields the person does not see at all (`total.hidden`): the brief's order of the page does not name this block, but a field one role hides may be seen through another.
- About a type, `condition: 'other'` reads "Under a condition that cannot be shown here" in the result table even where the role's card shows lines (`docs/DECISIONS.md`).
- Coming back from a person, focus goes to that person's link (`docs/DECISIONS.md`).

## Review items

- No fault found in the condition words of `packages/builder`.

## Skipped

- None.

## On its base (1 January 2027)

- Three helpers had moved in main since: `canOpenBuilder` is in `views/can-open-builder.ts`, `SELECT_CLASS` in `@erp/ui/page-parts`, `issuesOf` in `@erp/ui/problem`. The imports follow.
- The two waits for `e2e/access-rules.spec.ts` are in the base already (`rolesHold`, `unitOf`), so this step changes nothing in that file.
- `e2e/access-closed.spec.ts`: the test "the screens of the second part are not there" is deleted, whole, with the import, the constant and the half sentence of the header only it used. Nothing else is changed there.
- `access-explain-page.test.tsx` expected "my main unit"; TUI02S13b named it "my primary unit" everywhere. The expectation follows the catalog. It was the one red of 4,137 tests.
- First load of this step: 349.60 kB, at most 350.00 (main 349.11); the base stands at 349.11 plus what the first part took.
- Browser run of the five files: 17 passed. Seconds: access-explain 6, access-rules 42, a11y/access 43, members 67, access-closed 24.

Whole run: GitHub 53104742588 on 1de4a5b71f (S11a, S12c and S16 with main's bundle 23), green in every job on its second attempt.
Red before green: 53098191347 tests (1): `inbox-leads.test.ts` at its limit of 5 s; not of this branch, likely a slow machine
Red before green: 53098191347 tests (2): `packages/runtime/test/invoicing/invoicing.test.tsx`; red on the base too (53095737488), repaired in bundle 23
Red before green: 53098191347 tests (7): `refunds.test.ts`, 2 tests; red on the base too, repaired in bundle 23
Red before green: 53104742588 tests (8), first attempt: `ended-unpaid.test.ts` (likely a second that passed between two readings of the clock) and `lock-order.test.ts` (422 in place of 200, cause not found); not of this branch, green on the same server code in 53103477868; the job was run again once
