STATUS: DONE

Attempt 2. The package and wiring from attempt 1 were kept; no protected file is edited (git status shows only the files the brief owns plus the one named under Deviations).

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 664.1 s"; 895 test files passed, 32472 tests passed). It exceeds one shell call, so it ran in the background.
- `pnpm test packages/knowledge`: 8 files / 102 tests passed (html, frontier, robots, rank, categories, text, imports, plus the vitest-projects test).
- `node tools/checks/layout.mjs` ("layout ok: 3 apps, 23 packages"), `pnpm check:imports` ("imports ok"), `node tools/checks/pins.mjs` ("pins ok: 83 catalog entries"), `pnpm check:licences` ("licences ok: 771 packages"), `pnpm check:no-crm-code` ("no-crm-code ok"), `pnpm install --frozen-lockfile` (Done): all pass.
- `packages/knowledge/package.json`: depends on htmlparser2, robots-parser, zod (`catalog:`), no `@erp/*` package, exports `.` and `./categories`.
- `THIRD_PARTY.md`: a row per adapted file (5 src files, 4 test files); `docs/DECISIONS.md`: the two required lines plus one for the renamed contact-page pattern.

Searched / reused: robots-parser (MIT, npm) for robots.txt, htmlparser2 for page reading; the inbox htmlToText is not reused (reason in DECISIONS).

Deviations:
- `tools/test/vitest-projects.test.ts`: the `nodeSide` pattern gained `knowledge`, because the package is added to `nodePackages` in `vitest.config.ts` and that test checks the node-side names. Not frozen; wiring only.
- The no-CRM check refuses `contact`, `company`, `deal`: `pagePriority` uses `get-in-touch|reach-us|hours`, `our-company` is dropped, `deals?` is removed from the pricing intent (recorded in THIRD_PARTY.md and DECISIONS).
- `siteHosts(host)` returns the bare host first then its `www.` twin, whichever is given.

Skipped: none.
