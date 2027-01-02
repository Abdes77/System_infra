# TWS3S13 F: where it stands (kept true while the work goes on)

Branch `claude/final-build-tws3-s13-f`, from 4ece76378. Work of chain F's second machine for chain E.

- **Done:** the page (`apps/client/src/views/websites/`, `screens/websites.visitors.tsx`), its words (`sites:visitors.*`), the menu entry, the unit tests, the shell tests, the lines in docs/DECISIONS.md.
- **Open:** the browser case in `e2e/site-visits.spec.ts` (written, first run under way); pictures looked at; `pnpm test:a11y` once; lint; the independent review; the two reports.
- **Waits for another session:** one line in `tools/checks/blocks-first-allow.json` and its ceiling (the text stands in the report, `For the chain session:`). Until then `--only check` is red for that line alone.
- **To go on:** read the brief, run `pnpm test apps/client/test/website-visitors.test.tsx packages/server/test/shell packages/i18n`, then `pnpm test:e2e e2e/site-visits.spec.ts`, then what is open above.
