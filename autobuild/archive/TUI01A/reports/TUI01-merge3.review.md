One test made stricter in the third step (`apps/client/test/voice-settings.test.tsx`); the first two steps needed no change.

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

## Third step (55b4bd86f)

Merge d784b0392, parents 0bb43de06 and 55b4bd86f (pull request 250, bundle E1). Only the joins were judged.

**Verdict on permissions and isolation: approved.**

- **Server.** `procedures/limits.ts`, `knowledge.ts` and `print.ts` are the bundle's, byte for byte. `settings.ts` and `voice.ts` add only the import and their entry, `index.ts` only the procedure `shell`. `refuseStaffOnRecordings` and the refusal of staff and previews in `voice.ts` stand.
- **The entry `voice`.** Feature `assistant.voice`, no right: the same condition as the user-menu entry of the bundle's `shell.tsx`, the page, the contract (`contract/voice.ts` names no grant) and the text of track TAS3 for this case (`TAS3S06b.md`, "Where it hangs"). The entry has an icon besides, as every entry in Settings must.
- **Its side effect.** With the feature on, every member has "Settings" with "Voice" in it. This shows nobody more than the user menu did: the list holds only what the member may open. The switch still asks `settings.module` and `customize`; a support session sees the entry but gets neither switch nor recordings, as before.
- **The page behind the gate.** `screens/settings.voice.tsx` exports the bundle's page, `loadData` and loading text; the page's own check stays behind the gate. Without the feature: "not found" and no call.
- **Another person signs in.** The page is drawn under the key of tenant and user, and its answers are in the app's client, which is emptied for the next person. E1-F5 (late answers of this page; low, display only) came with the bundle, is on the list and is not made worse by our shell. The recorder is code without a caller: no screen, nor the chat in the Ask panel, uses it yet.

**Dropped lines:** none. In the 28 files both sides changed, what is absent is replaced on purpose: the route and the menu entry of the voice page, the sentence in `docs/ARCHITECTURE.md` on where that entry stands, our earlier K1 reading. Deleted against 55b4bd86f: `data-in-pages.tsx` only (first step). The catalogs hold every key of both sides once. No frozen contract file differs from the bundle's.

**Tests**

| File | Judgement |
| --- | --- |
| `apps/client/test/voice-settings.test.tsx` | **Changed (low).** The merge allowed anything inside the head of the not-found page, and a page's buttons can be moved into that head. The test now names the three slots that may be there: the head and its two empty places. So it is again as strict as before for everything of the voice page. |
| `e2e/a11y/voice.spec.ts` | Goes through Settings in place of the user menu. No other line differs and no assertion is lost. By reading. |
| `packages/server/test/shell/entries.test.ts`, `apps/client/test/shell-of.ts` | Right: the entry on, off and alone, for all four roles and each grant. "Settings" is expected for a member exactly when the feature is on; without it a member still has none. |

No test was dropped, skipped or given more time by the merge; the floors are the larger of both.

**Findings outside the merge**

| No. | Area | Severity |
| --- | --- | --- |
| 1 | The recorder, once a screen inside the Ask panel uses it (track TAS7); nothing wrong today | Low |

**Run:** typecheck of client, runtime and server, no error; `biome check` of the client's source, the procedures and the tests named above, clean; `voice-settings`, `voice-settings-harden`, `shell-entries`, `page-data-chunks`: 4 files, 71 tests passed.

**Not run:** `pnpm verify`, whole suites, browser tests (`e2e/a11y/voice.spec.ts` among them), tests that need a database (`entries.test.ts` among them), any KPI.
