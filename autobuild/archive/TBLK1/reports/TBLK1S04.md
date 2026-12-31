STATUS: DONE

TBLK1S04 "Shared page parts". The full `pnpm verify` was not run, as the brief says: it starts when the gate has committed the work.

Built: `@erp/ui/page-parts` (`packages/ui/src/components/page-parts/`: `page-frame.tsx`, `form-drawer.tsx`, `return-focus.ts`, `controls.ts`, `index.ts`) with the exports the brief names. The code moved as it was; every text is a required prop. In the client, `parts/PageFrame.tsx` and `parts/FormDrawer.tsx` only give the texts of `common`; `parts/return-focus.ts` and `parts/controls.ts` are gone, and their eleven importers read `@erp/ui/page-parts`.

Done when
- `packages/ui/test/page-parts.test.tsx` (19 tests, passed) draws the frame, each state, the drawer in five forms and its question, and compares every text node and every attribute that holds words with the given texts. Tried: with one text of the drawer written into the part, it fails (`1 failed | 18 passed`); that change was taken back.
- `apps/client/test/settings-parts.test.tsx` passes and has no changed line at all.
- `grep -rnE "useTranslation|@erp/i18n" packages/ui/src/components/page-parts`: no output, exit 1.
- `pnpm test packages/ui apps/client`: `Test Files 78 passed (78)`, `Tests 1481 passed (1481)`, on the final code; it holds `style-sources.test.ts`.
- `pnpm test:e2e e2e/email-settings.spec.ts`: `2 passed (23.3s)`.
- `pnpm typecheck && pnpm lint`: exit 0 on the final code.
- Also run, because their pages are drawn with the moved parts: `pnpm test:e2e e2e/money-settings.spec.ts e2e/data-from-outside.spec.ts`: `5 passed (53.9s)`. `node tools/verify.mjs --only check`: `verify: ok in 100.4 s`.

Shell: shellKb 344.68 (`pnpm bundle:report`; allowed by this step 344.75, after TBLK1S03 344.67, before this track 344.25). 0.07 kB is left under this step's figure.

Deviations:
- The files in `packages/ui` have the names of that package (`page-frame.tsx`, `form-drawer.tsx`), not those of the client.
- `docs/HOWTO.md` ("Add a settings page with a form drawer") still names `parts/return-focus.ts`, and `docs/ARCHITECTURE.md` (**Shared parts** of TUI06) lists `return-focus.ts`, `controls.ts` and `problem.ts` under `views/settings/parts/`. Both are left as they are: the brief of TBLK1S10 owns the moved paths in HOWTO; it does not name the line in ARCHITECTURE.
- Not run: `pnpm test:a11y`. The markup of the pages did not change; the full verify and TBLK1S09 follow.

Existing code (rule 14): no search; the parts exist (TUI06) and were moved, no package was added.

Skipped: none.
