No changes needed.

# TUI01: review of the merges b3bbbc56f (17a03fcde) and 03a48e080 (215b525ba, pull request 254)

Independent review, 25 December 2026. The reviewer did not see the work. `MERGE3.md` was read as claims and checked against the code. "Other side" is 17a03fcde for the first merge and 215b525ba for the second.

## Verdict: permissions, sign-in, tenant isolation

**Approved**, by reading, by the typechecks and by the five test files named below.

- **The three entries.** `legal-entities` and `currencies` (`procedures/money.ts`): features `money.entities` and `money.currencies`, right `customize`. `imports` (`procedures/import-schedules.ts`): feature `imports.scheduled`, right `config.edit.workflows`. The same in four places: the contract's administrator procedures (`contract/money.ts`, `contract/import-schedules.ts`), the pages' own check (`data-in-access.ts`), the entries, and the text of track TUI06 (`archive/TUI06/SPEC.md`, "Never touched"). `money.currencies.list` and the rates table are for every member by contract, as before; the page asks `customize`. None is `soldApart`, so none is shown with a lock.
- **The three pages.** `screens/settings.{legal-entities,currencies,imports}.tsx` export the same page, `loadData` and loading text as the removed file. New is the shell's gate in front (`gate.ts`); the page's check stays behind it. Without the right the answer is the same "not found", and nothing is read. The app host answers "not found" as before.
- **Server.** Against 215b525ba, `builder.ts`, `members.ts`, `money.ts` and `import-schedules.ts` differ only by their entries, `index.ts` by the procedure `shell`, `billing.ts` by `payerOf` and the exported `priceView`, `me.ts` by `shell` and the two counts read once. `customerFeatures` stands in `me.get` and `billing.plans`; the shell's answer names no feature. `rollbackFeatureIssues` and the room of an invitation are there.
- **Two people in one browser, inside our structure.**
  - `api.ts`, `own-api.ts`, `views/builder.tsx`, `views/settings/scheduling.tsx` and the runtime's `data/` are the other side's files, byte for byte. `billing.tsx` differs by the padding of the locked page, `Calendly.tsx` by the type of one link.
  - `ownWork()` is taken as a screen opens. That holds only while a screen is drawn anew for the next person: `AppRuntime` has the key of tenant and user, `LockedLayout` that of the user, and `useOwnerOf` stands before `me` is read. The screens found by file, the landing at `/`, the module page and the Ask panel are all under these keys.
  - Ask panel: the conversation is state of the panel, so it goes with its person. Only whether the panel is open is kept above the key; the next person can find an empty panel open, with nothing of the one before in it.
  - Module page: its answer is in the app's client, which is emptied for the next person.
  - Landing: `homePageId` reads `me` and the configuration from that same client. A screen's loader reads `me` again after it has asked anew.

## Dropped lines and files

- Every line either side added since the merge base, in the 29 and 11 files both changed, was looked for in the result. What is absent is replaced on purpose: the routes of `router.tsx`, the paragraphs on `data-in-pages.tsx`, readings of `kpi.json` and `docs/acceptance/suites.json`, one row of `docs/BUILD_REPORT.md`, one of two equal hooks.
- Files only one side changed are that side's, but for the edits `MERGE3.md` names (`data-in-access.ts`, `docs/HUMAN_TODO.md`, `shell-of.ts`, `entries.test.ts`, `FABLE_OWED.md`).
- Deleted against 215b525ba: `views/settings/data-in-pages.tsx` only; nothing but archived records names it. No conflict marker is left.

## Tests and checks

- Compared per file with both parents: tests, `skip`/`only`, time limits, number of assertions. The merges removed, weakened or skipped nothing and gave nothing more time. What differs from one parent is the other parent's own, reviewed change.
- `navigation.test.tsx`: `compileAppFirst` loads what the dropped hook loaded, with shorter limits.
- `tools/accept/suites.json`: the floors are the larger of both (`test:a11y` 33); no time limit differs.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) differs from 215b525ba.

## Meaning

- `blocks/list/Component.tsx`: our title-row button, card and head; the other side's `ConvertGate`, `TotalsFooter` and note, inside the card and once each.
- Catalogs: no key of either side is missing and none stands twice. Two texts (`records.list.csv.working`, `.confirm`) are the other side's newer ones. The labels and loading texts of the three pages exist.
- `SCREEN_REFS` is the other side's file, with `convertMoney` for figure, chart, list and board; our side changed no block setting.

## Findings outside the merge

None.

## Run here

Typecheck of client, runtime and server: no error. `biome check` of the merged client, list and procedure files: clean. Client tests `another-user`, `scheduling-calendly`, `billing-portal`, `navigation`, `shell-entries`: 5 files, 85 tests passed.

## Not run

`pnpm verify`, whole suites, every browser test, every test that needs a database (among them `packages/server/test/shell/entries.test.ts`, which proves the three entries over features and grants, and `test/limits/import-job.test.ts`), the bundle size, any KPI, the typecheck of the other packages. No test signs a second person in while the Ask panel or the module page is open: that part of the verdict is by reading.
