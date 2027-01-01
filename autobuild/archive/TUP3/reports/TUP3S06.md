STATUS: DONE

One browser test walks an own page from the menu to a colleague who has none, and `KUP10` judges 500 generated pages and times `personal.pages.get`.

Verify: exit 0 in 5103 s, covers TUP3S04, TUP3S05 and TUP3S06

Done when: `pnpm test tools/kpi/test/personal.test.ts tools/kpi/test/personal-measures.test.ts packages/server/test/personal/pages-generated.test.ts` gave `Test Files  3 passed (3)`, `Tests  41 passed (41)`; `kup10Reading` has cases for a pass, each miss (leaks, hidden sorts, missing, failures, either p95) and each "too little" (answers, hidden, a round without any, a round missing, each timed set).
Done when: `node tools/kpi/personal.mjs --only KUP10 --gate` exit 0, rows in docs/KPI_LOG.md: `1000 answers judged (each page with the right away and back), 443 pages with something hidden (hidden 69, noRider 69, createOnly 69, conditional 31, none 69, no field hours 68, no type bike 68), 100 with nothing left: 0 leaks, 0 hidden sorts, 0 missing, 0 failures; personal.pages.get p95 31.1 ms over 500 generated pages, 32.9 ms over 100 calls of a page of 12 blocks (at most 150); sources b70d0cbdcca11e5e; target met`.
Done when: `pnpm exec playwright test e2e/a11y/own-page.spec.ts e2e/a11y/shared-screens.spec.ts --trace off` gave `2 passed (44.4s)`.
Done when: `node tools/verify.mjs --only typecheck` gave `verify: ok`, then `--only lint` `verify: ok in 22.6 s`, then `--only check` `verify: ok in 121.3 s`.
Done when: `Rule 14:`, `Browser time:`, `KUP10 seconds:` and `Red before:` stand below.
Done when: the whole run `pnpm verify` ended with `VERIFY-END exit 0 in 5103 s` (`Test Files  3808 passed | 42 skipped`, `Tests  173977 passed | 92 skipped`), the line `Verify:` above.

Rule 14: no generic or standard part, so no registry search. Reused: `rightsWorld` and `judgeOpened` (TUP3S04), `onDatabase` and `serve` of the measures, `p95` of tools/kpi/jobs.mjs, `scanBoth`, `signIn`, `apiSignIn`, `call` and `unique` of e2e. No package added, no file copied.
Browser time: 13.8 s
KUP10 seconds: 45 s for the whole measure
Red before: with `cutOwnPage` answering the stored screen, KUP10 exit 1: `1606 leaks, 32 hidden sorts, 508 missing, 2146 failures`, `target missed`. With the own-pages line of shell.tsx taken out, `own-page.spec.ts` failed: the menu link of the page was not found. Both files were put back (`git diff` shows neither), and the red reading was taken out of autobuild/kpi.json and docs/KPI_LOG.md.

Deviations: the 500 pages are saved one call at a time by `rightsWorld` as it is (within the cap of four at once). KUP10 runs `judgeOpened` a round at a time over that round's pages, because the verdict does not count hidden pages by round; pages-gen.ts is unchanged. The browser test compares the order of the `/p/` and `/my/` entries of the menu only, since "Settings" stands after them; its colleague is the administrator of globex. e2e/README.md still names only the two assistant features of globex (not in "Owns"). docs/DECISIONS.md has three lines `- TUP3S06:`.

Skipped: none.
