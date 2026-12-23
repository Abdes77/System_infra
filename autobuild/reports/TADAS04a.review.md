# TADAS04a: review

One gap in a test fixed, one fact recorded for later steps. The two source files, `packages/server/src/advertising/planner/knowledge.ts` and `packages/server/src/advertising/planner/pictures.ts`, needed no change.

Changed after the full run: packages/server/test/advertising/planner/imports.test.ts

No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Found

1. **Low, fixed. The import test missed three ways to read the clock.** I ran 31 texts of my own through `breaches`. `globalThis.Date.now()`, `new globalThis.Date()` and a `Date` handed on (`(clock = Date) => clock.now()`, `use(Date)`) gave no breach. No file of the planner does this today; the test guards the files to come. Now every `Date` counts as reading the clock except `new Date(x)`, `Date.parse`, `Date.UTC`, `instanceof Date` and a type. Everything refused before is still refused. Four planted breaches and one allowed text were added.
2. **Note for later steps, no code change.** The page list is short or empty while a crawl runs: `requestCrawl` (`packages/server/src/knowledge/sources.ts`) puts every page back to `queued`, and Q41.1404 and the brief settle that only `read` and `unchanged` count. This matters to TADAS04d, which stores the pages of a run. One line in `docs/DECISIONS.md` says that an empty list means "not read now", not "the site has no such page".

Known limits of the import test, left as they are because they need deliberate evasion:

- `knowledge.ts` handing a function on under a new name (`export const l = listItems`)
- an import by an absolute or `file:` path
- `Intl.DateTimeFormat().format()` without an argument, `process.uptime()`, and `'now'::timestamptz` in SQL

## The questions of the brief

- **Does anything but active facts and clean files of this tenant get out?** No. `listItems` is called without `includeArchived`; every query names `tenant_id` and runs through `db.read`; the object key is built from `db.tenantId`, so a file of another tenant handed to `pictureSize` gives null. `cleanFile` asks for `clean` and not deleted.
- **Is the page list stable?** The order is: path length, then address in collation `C`, so it does not depend on the database's locale. The limit is in SQL. For the content during a crawl see finding 2.
- **Would the import test see a dynamic import and a re-export?** Yes, also `export * as`, a template as the name, a type import, an import for its effect and detours in the path. A computed name is refused.
- **Can a broken picture stop a run?** No. I read the parsers of `image-dimensions` 2.6.0 that these types reach, and ran them on segment lengths of 0 and 1, on 6 MiB of `ff`, of zeros and of the smallest segments, and on 200,000 random JPEG and WebP heads: no loop, no exception, at most 53 ms. A JPEG cut at 65,536 bytes gives no size, never a wrong one, so the whole file is read next. Errors of the store give null.

Also checked: `byPerson`, unknown categories, feature off and unknown tenant, the 2 % limit with sides of 0, the tests' honesty (real rows, real store, no mocks of what they prove), and the two DECISIONS lines of the builder.

## Commands run

- `node autobuild/steps/tada-checks.mjs tests` with the three files: 3 files, 84 tests passed (80 before the change).
- `node autobuild/steps/tada-checks.mjs` `free`, `scope`, `report TADAS04a 'Rule 14:' 'Provides:' 'Size:'`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `check` ran again after the line in `docs/DECISIONS.md`.
- `node autobuild/steps/tada-checks.mjs verified TADAS04a`, run before this report existed, failed on two points only: this file's line `Changed after the full run:` and the name of the changed file. Both are above; it was not run again, because this report is the last action.
- The full `pnpm verify` was not run (contract file, section 1: a reviewer never runs it). The builder's full run was before the change to `imports.test.ts`; the next step's full run covers it.
