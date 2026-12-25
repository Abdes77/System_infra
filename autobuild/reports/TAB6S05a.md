STATUS: DONE

Verify: exit 0 in 3071 s

(97,267 tests passed, 63 skipped, in 2,410 files, 34 of them skipped; this step skips none. Log: `.tmp/tab6/verify-TAB6S05a.log`.)

## Done when

- **`texts.test.ts` passes** (`pnpm test packages/server-admin/test/experiments/texts.test.ts`, also in the runs below). Apply from built-in, from another version, of the built-in words, the same words twice (one row); nine refusals, among them a foreign group, faulty text, wrong `ref` and a stand-in, each without a single statement sent; undo to built-in and to a version, after somebody else's change, twice; a transaction broken before each of its five statements leaves nothing; the origin for a test of the AI, of staff, of a kind, for `testId: null` and for an unknown test; a key with `'` and `$1`. Every case rolls back.
- **`texts-race.test.ts` passes**: 5 tests, 354 ms in the full verify, in `node-alone`. With `for update` taken out of `textApply` for a trial, the case "the second waits already when the first has only read what is in use" fails; the other four pass without it, because there PostgreSQL's `on conflict` waits too. The lock was put back before the runs reported here.
- **`texts-procedures.test.ts` passes**: owner and support answered, a role without `experiments.read` gets 403; cases T03, T10, T26, T37 and T49 of `cases.ts`; the `version` of `check` is accepted by `textApply.apply`.
- **The suites of the step**: the command of the brief ended with exit 0, `Test Files 23 passed (23)`, `Tests 842 passed (842)`. After the last changes it ran again together with `packages/server/test/experiments`: `Test Files 33 passed (33)`, `Tests 1347 passed (1347)`. The lists only grew.
- **`logged.test.ts` passes unchanged**: run with `tools/test/vitest-projects.test.ts`, `Test Files 2 passed (2)`, `Tests 152 passed (152)`. The new handlers import nothing of `../experiments/`.
- **`node tools/checks/experiments-imports.mjs`**: `experiments-imports ok: 2104 files; only listed files import the engine`.
- **`node autobuild/steps/tab6-checks.mjs phases`**: lint exit 0, typecheck exit 0, check exit 0 (108 s), on the final code.

## Earlier runs of the full verify

Four were started; the last is the one reported.

1. Stopped by me shortly after its start, to add the race case that proves the lock.
2. Ended by a restart of the machine before it finished.
3. `exit 1 in 2988 s`, one failure, caused by this step: `packages/server/test/experiments/kinds.test.ts` lists every export of `@erp/server/experiments`, and `textInUse` was missing from it. The name was added.
4. `exit 0 in 3071 s`.

Flaky: none seen.

Rule 14: not searched. Everything here is specific to the platform (its own tables, contract and permissions); the step adds no dependency and copies no file.

Settled details:

- `textApply.apply` checks the version, then locks the pointer row (made when there is none), and only then stores the words: two changes of one group wait at one place and cannot lock each other out. A row that is made starts at `rev` 1 with the built-in words, so it has `rev` 2 after its first apply.
- A refusal is `ExperimentError` `invalid` whose issues hold a path (`subject`, `version.content`, `version.ref`, `before`, `after`) and codes, never a key or a text.
- A wording that is already stored keeps the origin it first had. A `testId` that names no test counts as staff.
- `undo` also refuses, as `invalid`, a `before` or `after` that is not `{ versionId: uuid | null }`. For a group without a row it answers `changed_since`.
- `apply` does not compare the content's `builtIn` with today's sum: the brief names group, faults and `ref` only, and TAB6-common.md leaves changed built-in words to the engine's `changed_since`.
- `experiments.texts.check` takes `texts` as unknown JSON, as `create` takes a content, so a wrong shape is answered as the fault `text_shape`. When `texts` is missing altogether the answer is a 400. An unknown group is `VALIDATION` at `group` with the code `unknown_group`.
- Three lines in docs/DECISIONS.md: the `ALONE_FILES` entry, the order of lock and store, and the input of `check`.

Deviations:

- `packages/server/test/experiments/kinds.test.ts`, which the brief does not name, got the one line `'textInUse'` in its list of exports; the brief asks for that export.
- `packages/api-contract-admin/src/index.ts` exports the new schemas and types.
- A text with `$1` is an amount of money to the check of TAB6S01a and is refused, so `$1` is tried as part of a key (refused, nothing written), and a text with quotes, `$$` and a backslash is stored to the letter.
- Titles in two existing tests now name the new numbers of procedures (ten in all, five that read). `permissions.test.ts` also attacks the two new procedures and has one new case: support reads them and leaves no row in either log.

Skipped: none.
