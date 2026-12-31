# TUI19S15c, review

Whole verify: owed, run by bundle 16 on GitHub (order 1031)

## Found and changed

1. **Minor (test narrower than the brief).** Point 3 asks for "no label of an entry holds another's, over ALL entries of the menu". The test in `apps/admin/test/personal-switch.test.tsx` compared only "Personal changes" with the others: with the label of "Business catalogue" set to "Operations" in `care/nav.ts` (two entries named the same) all 43 cases of the two menu files stayed green. The test now compares every entry with every other, the texts with the number of open alerts included, and prints the clash. Its count of all entries and its check of the label "Personal changes" stand as they were. Its name says the wider rule, so it differs from the name in the builder's report.

No product code changed. No frozen contract file and no path of `protect` changed, by the step or by this review.

## Tried to break (each put back)

| Change | Result |
|---|---|
| `refused` always true, always false: report of the wave, list to choose among in a taking back | red, each |
| the customers' `refused` taken from the report's error | red |
| `personal-switch` asks for `jobs.read` | 5 red |
| "Money" out of the menu | 2 red |
| `personal-switch` out of `care/nav.ts` | red |
| catalogue labelled "Personal changes"; the alert count labelled so | red, each, before and after my change |
| catalogue labelled "Operations" | green before, red after my change |

## Read

- The view: `Stale` and `withoutOld` of `targets-view.tsx` are drawn by `targets-view`, `wave-view` and `take-back-view`; all three get `refused` from the file that holds the query. It is worked out from the same error by the same function as before, so what is drawn is the same. `PageState` still decides on the refusal itself. The import was not moved behind another module.
- Merge of main 2f26226093: that commit itself merged without a conflict. Its merge into this branch is 4a212ad1d1; there I compared, for the 15 files both sides changed, the lines each side added with the result, and the other files with their one side. Nothing is lost. What differs is meant: the entry of TUP5 moved from `shell.tsx` to `care/nav.ts` with the same address, label and permission; two header comments joined; `autobuild/kpi.json` and `docs/acceptance/suites.json` carry main's newer readings (among them main's `test:pwa` over its 60 s, already known from S15b).
- a0f1752ed7: right. The workspace app has no `/widget/v1/chat.js`, so its `vercel.json` needs no header rule for it; every other rule is still compared with the client's.

## Run after the change

- `pnpm test --project browser --project browser-isolated apps/admin apps/workspace packages/blocks-staff packages/i18n`: 64 files, 1747 tests passed
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each
- `tui19-checks.mjs views` on the seven folders: `19 views get everything by props`
- `staff-care.spec.ts` and `workspace.spec.ts`: 2 passed, 44.0 s of 52 and 15.6 s of 22

No full verify, as the brief says.
