No changes needed.

Nothing was changed in the working tree but this report. No file under "Do not change" and no frozen contract file was changed by the step or by this review.

## Broken on purpose, and put back

**In the browser** (`pnpm test:e2e e2e/site-visits.spec.ts`, one change at a time). Each of the eight was red:

| Broken | Where the test stopped |
| --- | --- |
| A page view sent before any answer | Sweden: `told home view` beside `where` |
| A refusal leaves the visitor and the visits in the database | two tabs: rows of the first visitor are still there |
| The refusal is not kept in the cookie | Sweden: the question does not close |
| The country header is ignored | Sweden: the country of the row is null |
| Nobody is asked in any country | Sweden: no question |
| The server does not read the field `signal` | the question does not close |
| The script does not see the browser's signal | `where` is asked where nothing may be |
| What waits is sent without looking at the cookie again | `told team …` after the no |

The test stops at the first fault in the order of its visitors, so a later visitor may have seen it too.

**In the unit tests** (the four files of the repairs, one change at a time). Each of the seven was red: the field turns a refusal into `signal`; the field turns "not asked" into a yes; an IP address is kept as the referring host; the script is silent about the signal; it also says it with a no; the form sent the ordinary way drops it; the door's question drops it.

## The repairs

- **The field `signal`**: a repair, and the fault does not move. It is read in one place (`basisOf`), after the wish is known, so it can only mark a yes by hand. It goes along on all three ways: by script, by the form sent the ordinary way, and through the door's question.
- **One `referrerHost`**: both callers followed. The visitor's row no longer gets an IP address.
- **One `notDone`**: the visits route handles `TenantBusyError` before it asks, so its answers are the same as before.
- **Removed exports**: no code outside `sites/` imported them through `sites/index.ts`; typecheck passes.
- **`removeSite`**: the six tables point at `sites` alone, so their order among themselves does not matter.
- **`CLIENT_COUNTRY_HEADER` in `siteEnv`**: only the local stacks use it.

## Seen and left, all low

- **The page `/_s/c`**, as the builder says: somebody whose signal only scripts see gets an ordinary yes there, reads that it is saved, and the next page takes it back. The page has no script, so this needs a decision (S17).
- **A browser that does not name the pressed button** (no `event.submitter`, old versions) sends the form itself, without `signal`. With a signal only scripts see, the result is the same as on `/_s/c`. Not named by the builder; for S17 together with the point above.
- **`referrer_host` of a visitor** may be another name of the same website; the visit leaves such a name out. Named by the builder.
- **The title and head of `packages/server/test/sites/visitor.test.ts`** still say "until TWS3 sets its reader". Words only.

## For the chain session:

- **The browser suite has no room left.** With about 66 s more it comes to about 2,397 of 2,400 s by the brief's figure, before main's newer tests. Neither the builder nor I ran the whole suite.
- **The admin's page is not tested**, because S12 and S13 are not built. The builder's correction for S13 is right and has to be taken over, or that part of the brief is lost.
- The line on `signal` for "Contracts" in `autobuild/SPEC.md` is in the builder's report and still has to be entered.

## Run

- `pnpm test:e2e e2e/site-visits.spec.ts e2e/sites.spec.ts`, once: 2 passed, 140 s (1.1 min and 42.5 s). The three runs in a row are the builder's; I did not repeat them.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/site tools/dev`: 113 files, 3,291 tests passed.
- `node tools/checks/e2e-gate.mjs`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: `pnpm verify` (brief), and the builder's further suites (`tools/kpi`, `tools/accept`, `tools/test`, `request-path`, `apps/site`).
- No server is running. `autobuild/state.json` was changed before this review began and was not touched.

## Only read

The browser test in full against item 2 of the brief; `client/consent.ts`, `client/visit.ts`, `words.ts`, `render/consent.tsx`; `consent/` (answers, routes, visitors, here, country, back); `visits/route.ts` and `message.ts`; the additions to `e2e/db.ts` and `helpers.ts`; the lines in `docs/DECISIONS.md`. The builder's statements that every writer's order of locks, `siteSeamKeys` and the texts are right were not checked again; the brief leaves the whole track to S17.
