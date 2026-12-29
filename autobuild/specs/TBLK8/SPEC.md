# Spec of track TBLK8: the settings pages for e-mail, domains, connections and imports, made of blocks

Part 60, order 935. Design: `docs/design/part-60.md` (4.2, 4.6 to 4.9; 5; 9 KB7). Steps `TBLK8S01` to `TBLK8S14`. No migration, no online step. Branch `claude/final-build-tblk8`. Needs: `TBLK4`, `TBLK5`, `TBLK6`, `TUI01`. It may run beside `TBLK7`, `TBLK9` to `TBLK11`.

Words: a *standard page* is a configured page that ships with the app: `apps/client/src/pages/<name>.json`. Its *twin* is the hand-coded view it replaces.

## Where the track starts

- The pieces of `TBLK2` to `TBLK6`; the module `email` is bound to its two values (`TBLK4`).
- The twins, in `apps/client/src/views/settings/`: `email.tsx` with `email/{senders,domains,log,suppressions,settings,common}.tsx` (about 1,150 lines), `domain.tsx` (335), `connections.tsx` (1,128), `oauth-accounts.tsx` (392), `imports.tsx` (414) with `imports/*` (about 2,190). `domain.tsx` shows company domains.
- Procedures: `emailSenders.*`, `emailDomains.*`, `emailLog.list`, `emailSuppressions.check` and `.remove`, `emailSettings.sendTest`, `domains.*`, `connections.*` (`types`, `calls`, `test`, `oauth.start`, `oauth.status`), `importSchedules.*`, `records.importStatus`.
- Browser suites: `e2e/email-settings.spec.ts`, `e2e/connections.spec.ts`, `e2e/data-from-outside.spec.ts`, `e2e/extras/domains.spec.ts`, `e2e/a11y/{email-settings,connections,data-in}.spec.ts`; component tests `apps/client/test/{email-page,connections,oauth-accounts,imports,import-editor}.test.tsx`.
- Other tracks may have changed the twins: S01 lists what each does on that day, and that list is the measure.

## Requirements

- **Q60.140 The same, proven first**, and **Q60.141 Conversion.** Before a page changes its suite covers all its twin does; the suite passes before and after with the same assertions; address, access rule, menu place, title and reading ahead stay; the twin and its allow lines go in the same step.
- **Q60.142 E-mail.** Page `email` with `tabs`: senders and domains (`list` with operations; the DNS records of a domain as a `list` in a drawer with *Copy*), sent mail (`list` of `email.log`, paged and filtered), stopped addresses (`email.checkSuppression` as an operation with an answer, *Remove*), values (block `settings`), *Send a test*.
- **Q60.143 Domains.** View `domains.all`, operations `domains.request`, `.verify`, `.remove` (typed); the state of the certificate in words.
- **Q60.144 Connections.** View `connections.all`, `connections.calls`; operations `connections.test`, `.remove`; sign-in with an outside service as `result: 'redirect'` with the way back to the page.
- **Q60.145 The block `connection`.** The form whose fields come from the type of the outside system at run time stays code, as a general block: settings `kinds` (which types are offered) and `connectionId`; event `saved`. Secrets are written, never read back. It is offered in the builder under `blocks.general` and used by the data source editor too.
- **Q60.146 Imports.** Views `imports.schedules`, `imports.runs`; operations `imports.pause`, `.resume`, `.runNow`, `.remove`; reasons for a stop in words as today.
- **Q60.147 The block `import_setup`.** Choosing source, mapping columns, preview and rhythm stay code (an editor), as a block with the settings `typeIds` and `scheduleId` and the event `saved`.
- **Q60.148 Attack cases.** `viewCases` for each new view, the comparison of Q60.49 for each operation, and: no secret and no token in a view, an operation's answer, a cache or a log.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB1 | four addresses fewer to convert | `node tools/checks/blocks-first.mjs --count` |
| KB7 same as before | the suites pass before and after | `pnpm test:e2e e2e/email-settings.spec.ts e2e/connections.spec.ts e2e/data-from-outside.spec.ts e2e/extras/domains.spec.ts` |
| Secrets | 0 planted secrets found in answers, cache, page and log | `pnpm accept:run --only connectors:leak --strict` |
| KB3, K6 | 0 leaks, 100 %, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

The four pages look and work like every other list, on a phone too. Nothing they did is gone.

## Frozen clauses changed

None.

## Out of scope

New kinds of connections; the data source editor itself; developer pages (`TUI07`); a company's sign-on domains (`TUI03`).

## Decisions taken by default

- The log of sent mail opens on the last 30 days, as today; it is never counted.
- The names `connection` and `import_setup` say what the block does; `blocks-first` lists them as staying with that reason if it finds them.
- A missing function of a block becomes a general setting (rung 2) in the same step.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK8S01 | What the pages do today | test | the list per twin; missing browser cases. The four suites | opus, high | opus, high | Q60.140 |
| TBLK8S02 | Views and operations of e-mail | build | `email.senders`, `.domains`, `.log`, `.dnsRecords`; eight operations. `pnpm test packages/server/test/module-views`, `pnpm kpi:k1 --gate` | opus, high | opus, high (rights) | Q60.142, Q60.148 |
| TBLK8S03 | Page: e-mail, senders and domains | build | first half of `email.json`. `pnpm test:e2e e2e/email-settings.spec.ts` | opus, high | opus, high | Q60.142 |
| TBLK8S04 | Page: e-mail, the rest | build | log, stopped addresses, values, test; twins gone. The same suite | sonnet, medium | opus, high | Q60.141, Q60.142 |
| TBLK8S05 | Domains | build | view, operations, `domain.json`, twin gone. `pnpm test:e2e e2e/extras/domains.spec.ts` | sonnet, medium | opus, high | Q60.143 |
| TBLK8S06 | Views and operations of connections | build | with the redirect and its host. `pnpm test packages/server/test/connectors`, `pnpm kpi:k1 --gate` | opus, high | opus, high (secrets) | Q60.144, Q60.148 |
| TBLK8S07 | The block `connection` | build | taken out of `connections.tsx` and `oauth-accounts.tsx`, gallery page. `pnpm test packages/blocks apps/client` | opus, high | opus, high (secrets) | Q60.145 |
| TBLK8S08 | Page: connections | build | `connections.json`, twins gone. `pnpm test:e2e e2e/connections.spec.ts` | opus, high | opus, high | Q60.141, Q60.144 |
| TBLK8S09 | Views and operations of imports | build | `pnpm test packages/server/test/import-schedules`, `pnpm kpi:k1 --gate` | sonnet, medium | opus, high (rights) | Q60.146, Q60.148 |
| TBLK8S10 | The block `import_setup` and the page | build | the block, `imports.json`, twins gone. `pnpm test:e2e e2e/data-from-outside.spec.ts` | opus, high | opus, high | Q60.146, Q60.147 |
| TBLK8S11 | Break it | harden | an agent that did not see the work, with the list of S01: a sign-in broken off, a domain that never verifies, a paused schedule, a secret in an error text, phone, `ar-XB`, keyboard alone. The suites above, `pnpm test:a11y` | opus, high | opus, high | all |
| TBLK8S12 | Integration | integrate | `pnpm verify`, the suites, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK8S13 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,connectors:leak,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK8S14 | Documents | docs | `docs/BLOCKS.md` (two blocks), `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01; then e-mail S02 to S04, connections S06 to S08 and S05 side by side, two at a time; S09, S10; S11 to S14.
