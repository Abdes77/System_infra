# Review of TIMPVNS02

The fake was compared row by row with "Notion facts" of TIMPVNS01, with the brief, and with how the kit and the briefs of TIMPVNS03 to TIMPVNS07 use it. Eight problems fixed, all in `packages/server/test/intake/sources/fakes/notion.ts`, tests in `notion-fake.test.ts` (44 to 48 tests). Run against the fake as it was, 6 tests of the new test file fail.

## Fixed

| How serious | Problem | Change |
|---|---|---|
| Medium | `sorts: null` was taken as "no sort"; the brief wants a 400 for a member of a wrong type | 400, also in `posts[].allows` |
| Medium | A title or text with more than 25 mentions came whole in the row. The vendor gives up to 25 and says nothing, so an unsure gap of TIMPVNS04 could never have been a real cut | Mentions past 25 are left out of the row without a sign; text is never cut; the property endpoint has all |
| Medium | `paths`, the GETs the kit counts as reading, held the two POST paths and took any text as an id: a GET of `/v1/search`, or a hostile id in a path, would have counted as good | GET paths only, with whole UUIDs |
| Medium | A POST without `Content-Type: application/json` was taken, so a connector that forgets it would pass everything up to the live run | 400 |
| Medium | A name in `filter_properties` went to the first column with that id **or** that name, so a column called as another one's id took its place | Ids first, then names |
| Low | `tiesByProperties` set between two pages changed the order under a running cursor: rows lost or repeated in one chain, which is no behaviour the track assumes of the vendor | A chain keeps the order it began with |
| Low | More than 100 `filter_properties`, and an empty `and` or `or`, were taken | 400 |
| Low | `retype` gave a number without `format` and a status without `options` | Both given |

**Not from a checked fact:** the `Content-Type` rule, the maximum of 100 for a query (the vendor states it for the same parameter of a page) and the empty `and`/`or`. They are stricter than what is known; the reason is in a new `- TIMPVNS02:` line in `docs/DECISIONS.md`, which replaces the end of the builder's second line.

## For later steps

- TIMPVNS03: the two POSTs need `content-type: application/json`; the brief's list of headers does not name it.
- TIMPVNS06: a test that builds its own requests sends that header on a POST. A mention is a piece with `type: 'mention'`.

## Left as it is

- The property endpoint still answers for a trashed row: no checked fact says what the vendor does.
- `millis` takes a day that does not exist (30 February) as the day after the month's end; the connector sends only times the vendor gave or the caller's `since`.

## Checked without a finding

Sign-in and version; unknown paths, methods, query names and members; cursors bound to table, filter, sort and property list, standing behind a row, also a trashed one; the cap and `incomplete` on every page; the three rollup forms; 404s after sharing stops; that each world has its own data; `since`, `raw` and the hand-written cells of both tables; `edit` against the kit's cases `bad-text`, `row-without-id`, `never-ending` and its `deep` fault (by reading). The kit's cases were not run (out of scope). No secret, no copied file, no stub, no frozen contract file and no path of the `protect` list changed.

## Commands

All six checks of the step in `autobuild/plan.json`, after the last change to code: each exit 0 (`tools/db/ensure.mjs`; the tests, 48 passed, none skipped, every describe present; the type check of the two files; files outside the track; `verify.mjs --only typecheck` with `--only lint`; `--only check`). No full `pnpm verify`: the gate note leaves it to TIMPVNS07.
