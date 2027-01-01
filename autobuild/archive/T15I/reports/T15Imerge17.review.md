VERDICT: APPROVED

Independent review of merge 17 of track T15I (HEAD `edbf4d145b`; parents `9db1460ee5`, the track, and `76bcacd23a`, main). The reviewer did not see the work and changed nothing but this file. The first reading asked for one change, M17-1: a test of main was red on the merged tree. It is repaired in the working tree on top of that commit (`packages/blocks/src/hooks.ts`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`), and the reviewer read that difference. The approval is for the merge with these repairs, not for `edbf4d145b` alone. No leak was found.

## Findings

### M17-1, medium, REPAIRED: a portal test was red

Repair, read and run by the reviewer: the comment in `hooks.ts:740` names the text without writing it as a key; no code and no test changed. `apps/portal/test/built-texts.test.ts` passes, 3 of 3. The line of merge 17 in `docs/DECISIONS.md` tells of it. As it was found:

`apps/portal/test/built-texts.test.ts:106-111`, "the texts of the built portal > are all in its catalog file":

    expected [ "invoicing:payment.maybeEarlier (packages/blocks/src/hooks.ts)" ] to deeply equal []

- Main's test reads the source of every module left in the portal's build and wants each text it names in the portal's cut catalog (`apps/portal/catalog.ts`). The track's `packages/blocks/src/hooks.ts:740` names `invoicing:payment.maybeEarlier` in a comment, between backticks, and the test does not tell a comment from code. Each side is right alone.
- Nothing is wrong on the screen: the portal shows no text of invoicing. But `pnpm verify` and one part of `tests` on GitHub are red.
- The line of merge 17 in `docs/DECISIONS.md` (6,462 tests passed) does not cover this test; it should say so once the repair is in.
- Repair, one of two: a line in `NEVER` of that test (`:51`), such as `'invoicing:': "invoices and their payments are a member's; the portal's client has no invoicing"`; or name the text in the comment of `hooks.ts` without its key. The first keeps the check as strict as it is for the other namespaces only a member sees. Do not add the namespace to `PORTAL_CATALOG`: that would publish texts of members.

### M17-2, low, REPAIRED: what a portal role shows of an invoice was written down nowhere

Repair, read by the reviewer: a point under "What is not protected or not tested yet" of the T15I part of `docs/THREAT_MODEL.md` says both things below, rightly, and leaves the role and its tests to the track that brings invoices to the portal. As it was found:

`docs/THREAT_MODEL.md:2326-2340` (TI-1 to TI-15) names no customer of the portal. A workspace may write a portal role that reads invoices, and the record store then answers by that role, as for any type. Two things its writer should know:

- Drafts are shown as well as posted invoices, unless the role's condition asks for the status.
- The totals, the tax and the paid, credited and open amounts are system columns, not computed fields. `portalPolicy` (`packages/config/src/portal-policy.ts:89`) hides only stored computed fields made of records the role does not read, so these figures stay visible where the lines, the tax rows or a credit note are not. The role can hide the fields.

The figures are those of an invoice the role opens, so this is no leak, and no role of the template opens one. Repair: one row in the threat model, or a finding for the track that builds invoices in the portal. Not needed for this merge.

### M17-3, low, for information, open: little room left in the portal's first load

With the page runtime it is 321.65 kB gzip on the merged tree, of at most 330 kB (`tools/bundle/report.mjs:26`); TUI23 read 320.59 kB (`docs/BUILD_REPORT.md:10087`). `RuntimeDataProvider.tsx:127` imports `./invoicing.ts` statically, so the portal loads it and never uses it. Main loads the files of a record in a chunk of its own; the invoicing runtime could do the same.

## 1. The conflicts

- `git show --remerge-diff HEAD`: five conflicts (`packages/blocks/src/hooks.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx`, `autobuild/FINDINGS.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`), both sides kept in each. In `hooks.ts` both members and both hooks stand, each closed.
- The 18 files changed on both sides were compared line by line, by count, with the base and both parents: no line lost, none doubled. What is new is the line of merge 17 in `DECISIONS.md`, the sentence on merges and one `kpi:k2` row in `BUILD_REPORT.md`. Every file changed on one side alone equals that side.
- In `BUILD_REPORT.md` the first row of `test:e2e`, `test:pwa`, `kpi:k1` and `kpi:k2` says what `docs/acceptance/suites.json` says.

## 2. The portal and invoices

- **Procedures.** The portal's router has `me`, `linkOpen`, `profileSet`, `config`, `records.*` and `files.*` (`packages/server/src/portal/procedures.ts:70`, `data.ts:124`), none of invoicing. `part-15-invoicing.test.ts:910` calls every `invoicing.*` as a portal user: 404 on the portal, 401 on the workspace's host. Passed.
- **Payments** are a table of their own and no record type, so no portal procedure reaches them.
- **Invoices, lines and tax rows** are read through the portal user's own store. The roles of `templates/crm` are all for members (none has `audience: 'portal'`), so the template opens none; a type the roles do not open is `NOT_FOUND`.
- **Writes.** They pass the same store: system columns are dropped, tax rows refused, and a posted document and its lines stay closed. The portal's own checks of references and rules come on top. The track's change to when `document_posted` is told (`packages/records/src/store/write.ts`) takes nothing from them.
- **Files.** `packages/server/src/files/held.ts` gives a file only through an `attachment` field its reader sees, on a row claimed for that type, record and field. The invoice types have no such field, and a stored rendering of a document is in no field, so it is not reachable.
- **Public links** show one record through one portal role, by a closed list of parts; the track's number pattern (`at`) is on it as left out (`packages/config/src/link-config.ts:154`).
- **The invoicing runtime** is not offered in the portal, for two reasons, each enough: `portalRuntimeApi` (`apps/portal/src/runtime-api.ts:83`) gives no `invoicing`, and `portal.me` never names `invoicing.core` (`packages/config/src/portal.ts:62`). Were it offered, the server would answer 404. The code is in the bundle and does nothing.
- No fault already open in main was found.

## 3. CI, checks and acceptance

- `.github/workflows/ci.yml` equals its copy in `tools/checks/ci-workflow`. The new job `portal` stands in the `needs` of `e2e`; it asks nothing of the track's packages.
- The new rules (`portal-config-types`, the portal's marks, the deploy rule, the e2e gate, three lines in `blocks-first-allow.json`) and the suite `test:portal` ask nothing of the track either. M17-1 was the only expectation of main the track did not meet.

## What was run

- `pnpm check`: green, self-test included. `pnpm typecheck`: green, all 65 tasks from the cache.
- `node tools/bundle/report.mjs --app portal`: within both limits.
- 114 test files (the portal app and server, the runtime's data, the portal's registry, translations, the isolation of the portal and of part 15, `packages/config/test/server`, the portal's seed, bundle, build, dev and acceptance tools, two check tests): 2,272 passed, 1 failed (M17-1), on `edbf4d145b`.
- After the repair: `apps/portal/test/built-texts.test.ts` alone, 3 passed. The other checks above were not run again; the repair changes a comment and two documents.
- Told by the track, not run by the reviewer: after the repair all tests of apps, `packages/i18n` and `packages/ui` (6,605) and of tools (5,919) pass.

## Not checked

- The whole `pnpm verify`, lint, every browser suite (`test:portal`, `test:e2e`), K1, K2, K4 and K6.
- The settings pages of the portal and the roles editor of main, beyond their meeting with the track. The code of each side alone, reviewed in its own track.
- A portal role on the real invoice types against a database: part 2 is read from the code for that case, and M17-2 was not reproduced.
