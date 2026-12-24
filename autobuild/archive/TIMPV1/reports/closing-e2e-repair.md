STATUS: DONE

# Closing repair: the staff page "Connectors" fails the accessibility scan

## Cause (measured before the change)

`TableCell` of `@erp/ui` never wraps (`whitespace-nowrap`), and the page put all operations of a
connector on one line. Pipedrive has 8 operations, whose labels are 205 characters long (Calendly:
144). At 1600x1000 the table was 1721 px wide in a container of 1568 px (`en`), 1896 px in `ar-XB`.
The container scrolls sideways and holds nothing to focus, which is what axe reports.
A second effect of the same width: the page grew past its place beside the side navigation, and the
whole window scrolled sideways (1856 px in a window of 1600 px).

## Change

`apps/admin/src/routes/connectors.tsx` only; no new text, no change to the shared table.

- The cells of hosts and operations wrap (`whitespace-normal`, as on the Plans page). The
  operations keep at least 16rem, so a narrow window does not turn them into a tall column.
- In a narrow window the five columns still do not fit and the table scrolls. The table itself has
  a name (`aria-label` with the existing text `connectors`, as the settings pages of the client app
  do) and takes the focus (`tabIndex={0}`), so the arrow keys scroll it. The focus ring is drawn
  inside, where the container does not cut it off.
- `contain-inline-size` on the page: the table scrolls in its container, not with the whole window.

Not in the shared `Table`: it has 37 uses in the repository, and tables with links or buttons in
them would get a needless tab stop.

New unit test `apps/admin/src/routes/connectors.test.tsx` (12 hosts, 40 operations): both lists
wrap; the table in the scroll container has its name and takes the focus. It checks classes and
focus, not widths, since the test environment has no layout.

`docs/DECISIONS.md`: one line, `TIMPV1 (closing repair)`.

## Proof

- Measured in the browser with a throwaway script, axe scan at each size: 1600, 1280, 1024, 768,
  375 and 320 px wide, `en` and `ar-XB`. Before: the finding in all 12. After: none in all 12, and
  the window never scrolls sideways. From 1024 px up the table fits; at 768 px and below it scrolls
  in its container and the arrow keys move it, in both directions.
- Screenshots (deviceScaleFactor 1) in `.tmp/closing-connectors/`; looked at: `en` and `ar-XB` at
  1600, `en` and `ar-XB` at 375, `ar-XB` at 768.
- `pnpm test:e2e e2e/admin/connectors.spec.ts`: 1 passed. `pnpm test:e2e e2e/admin`: 37 passed.
- `npx vitest run apps/admin`: 10 files, 90 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run, as the brief says: the full `pnpm verify` and the full browser suite.
- No test, scan rule or timeout was changed. The servers started for this are stopped.

## Left open

- The table is a tab stop in a wide window too, where nothing scrolls.
- "From the base URL" (HTTP API) now stands on two lines, also at 1600 px.
- Other tables without a link or button in them can meet the same finding once their content is
  wider than the window; they were not measured.
