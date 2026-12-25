# TIMPVDS03b: review

## Found and changed

1. **Low, behaviour.** `objects` gave the same key `<parent>.<child>` twice when two columns of subitems of one board name the same child board, so its rows would be read twice. No page of the vendor shows such a board. `objectsOf` in monday.ts now keeps each key once (a set, so a hostile answer stays linear). Test: `objects` "are one table for each board of subitems, and none for a board that names itself".
2. **Low, tests.** Six faults I planted in monday.ts stayed green. Each now has a test that is red for it:
   - The time of the first request taken anew on each page. The test with 31 minutes a page passed only because the fake's own cursor also died; it now also demands that no request went out.
   - The cap worked out anew on each page: "keep the time and the cap of the first page, whatever a later one costs".
   - A wait given on the last page for a next page that never comes: "waits for the price of the next page only where there is one".
   - The last id taken after an id that came twice was removed: "go on after the last id as the vendor gave it, also when it came twice".
   - A classic board that names itself, and a multi-level board that names another board: the test of point 1.

No frozen contract file and no path on the builder's "Do not change" list was changed. Nothing was copied from elsewhere.

## Planted

Each fault was planted alone in monday.ts and the file restored after it.

- Red with the builder's tests: the row's board id not compared (the one the brief names), the cap reaching eight tenths, the type of the board, `field_limit` at one row, boards of subitems counted as left out, the 5,000,000 of one query.
- Green at first, red now: the six of point 2.
- Red in the second round, not tried before my tests: `before` missing taken as the end, the kind of the board not compared, the repeated key of point 1.
- Green and left so: `>` for `>=` at exactly 60 minutes. The two differ by one millisecond.

## Ran

- The gate's own command (monday, registry, monday-cells, monday-connector, monday-fake): 436 of 436 before my changes, 440 of 440 after, none skipped; exit 0.
- The gate's `tsc` line for the test file: exit 0. Typecheck and lint: exit 0. `--only check`: exit 0. All after the last change.
- A throwaway fuzz, deleted after: 60,000 valid answers with one member removed or replaced, half to `read`, half to `objects`. Nothing was thrown, no row of another board was given, the vendor's cursor was kept as it came, every cap was 1 to 500, no object key came twice. It ran before the last edit (a set in place of a search in the list).
- Not run: the full `pnpm verify` (the brief leaves it to TIMPVDS04), the gate's two numstat checks, and the kit's 40 cases. For the cases I rely on the builder's figure.

## Read

The diff, the connector, monday-cells.ts, define.ts, run.ts, the briefs of 03c and 03d, the hardening rows of this step, and the facts on boards, paging, limits and errors.

- Who can reach the source: no code under `packages/*/src` or `apps` outside define.ts uses the registry by name, so nothing starts a read before TIMPVW.
- The deviations in the builder's report hold against the code: the digest `types` in the cursor, `settings_unreadable` from `objects`, `refused` for a subitem object.

## For later steps, not changed

- When the vendor gives fewer boards a page than asked and then answers `too_large`, the list ends with `cursor_expired`, and may do so again on each new start. No board is lost without a word. A test of the builder states it.
- A plain HTTP 404 is `not_found`, by the runner and the kit's case `http-404`. A 404 from something in front of the vendor would therefore read as a board that is gone; TIMPVW should not delete anything on that code alone.
