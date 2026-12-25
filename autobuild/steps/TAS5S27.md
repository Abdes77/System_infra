# TAS5S27 · The copy shows the amounts, groups and days the screen shows

## Outcome

A chart in a shared copy shows every currency, as the chart on the screen does, and says so when it does not show all groups. A calendar in the copy holds the entries of the period the screen
opens with and names it. Before this step a workspace with two currencies mailed out a chart of one of them, without a word, and a calendar with 1,000 old entries mailed out those and none of today. Report pages and their charts stay exactly as they are.

## Read

- `packages/print/src/report/chart.ts`, `screen.ts`, `common.ts` (`currenciesOf`, `measureText`), `shared.ts` (`frame`, `titleOf`), `range.ts` (`rangeFilter`, `periodOf`); `packages/print/test/report/{chart,screen}.test.ts`, `packages/print/test/blocks/fake-ctx.ts`
- `packages/server/src/share/page.ts` whole, `copy.ts` (`makeScreenCopy`); `todayIn` and `printRegistry` in `packages/server/src/print/build.ts`; `hiddenFor` in `packages/server/src/workflows/publish-check.ts` and `readableType` in `packages/server/src/assistant/screens.ts` (what a person may see of a type: the configuration can hold a field that only the policy hides, F-TAS10-1)
- what the live blocks do, to read and not to import: `packages/blocks/src/blocks/chart/query.ts` (a series for each currency), `packages/blocks/src/blocks/calendar/{query,model}.ts` (`rangeFilter`, `firstDayOfWeek`) and `settings.ts`
- `packages/server/test/share/{page,copy,wired}.test.ts`; `docs/DECISIONS.md` lines with `T10BS12` and "chart" (`grep -n`)

## Owns

- `packages/print/src/report/{chart,screen,index}.ts`, `packages/server/src/print/locales/en.json` (the group `reports.screen`), `packages/server/src/print/build.ts` (`todayIn` exported, the comments that speak of the screen's two definitions), `packages/server/src/share/page.ts`, in `copy.ts` the call of `screenPage` and what it is handed
- `packages/print/test/report/screen.test.ts`, `packages/server/test/share/{page,copy,wired}.test.ts`

## Do not change

- `report.chart`: its settings, needs, drawing and sheet, and `packages/print/test/report/chart.test.ts`; `PRINT_LIMITS`; every other report block; `print/load.ts`; `packages/blocks/**` (the server may not import `@erp/blocks`); `share/send.ts`, `store.ts`, `cut.ts`, `open.ts`. No case of today but the four named under "Done when".

## Interfaces

- **`screen.chart`**, a third definition beside `screen.figure` and `screen.text` in `screen.ts`: version 1, feature `reports.pages`, in `screenDefs` (so `registerScreenBlocks` registers it for a given page and nobody can put it on a stored page). Settings: those of `report.chart` without `seriesBy`, `range` and `heightPx`. Needs: `chartNeeds`. What it shares with `report.chart` is pulled out of `chartModel` and `printChart` into functions of `chart.ts`, and `report.chart` draws through the same ones.
  - A money measure: one drawing for each currency, in code order, each with its own axis, because amounts of two currencies have no common one. With more than one the currency stands in the heading of each (`<title> (EUR)`). At most 4 drawings; the other currencies are named in a muted line.
  - Each drawing holds the groups in the order of the answer, one without an amount in its currency as a gap, as `report.chart` does: a month without income must not vanish from a line. Only when there are more than 50 groups are those without an amount in this currency passed over. When then more than 50 are left, the first 50 are drawn, with a muted line below: "First 50 of {total} groups"; when the answer itself was cut (`truncated`), "First 50 of more than {total} groups".
  - Everything else (a hidden measure, a refused total, "as of", right to left, the alt text) as `report.chart` does it. The kinds are bar, line and pie. The live pie draws the first currency only and holds the others in its table; paper has no table, so here each gets its pie.
- `share/page.ts` maps the block `chart` to `screen.chart`.
- **The calendar.** `screenPage` gets `today` (`YYYY-MM-DD` in the share's time zone, from `todayIn`), `timeZone` and the record types **as the sender may see them**: those of `access.config.recordTypes` less every field for which `hiddenFor({ policy: exporting.policy })(typeId, fieldId)` is true, so `makeScreenCopy` calls `exportAccess` before `screenPage`. The loader hands the types of the configuration through as they are: with those a field only the policy hides would stand in the filter, and the store refuses the whole list. The list of each source then holds the entries of the period the block opens with: `week` is the week of today by `weekStart` (`monday`, `sunday`; `locale` asks `Intl.Locale` with the language of the share, else Monday), every other view the calendar month of today.
  - The rule of the live block: `start < end of the period and start >= its first day`, and with an end field `start < end and (start >= first day or end >= first day)`, so an entry that reaches into the period is there. An end field counts only when the sender sees it and it is of the start's type. Days for a `date`, instants of midnight in the time zone for a `dateTime`: made from `rangeFilter` and `periodOf` of `@erp/print/report`, no arithmetic of time zones of its own. The source's own filter is checked in the form `reportFilter` asks **before** it is wrapped (`rangeFilter` drops a `null` without a word and takes any other form unchecked); one that does not fit leaves the whole block out, as today. One that fits is kept whole, in an `and` with the period. A start field that is unknown or no date changes nothing: such a list prints as today.
  - Under the heading of the block a muted line names the period (`{from}` to `{to}`, dates as paper writes them in that language). It stands only when at least one source was bounded, directly above the bounded lists; the list of a source that was not bounded comes before it, so that the line does not speak for it.
- Texts in `reports.screen` of `packages/server/src/print/locales/en.json` (only `en.json` exists). "The screen's two" becomes three in the comments of `report/index.ts`, `screen.ts`, `page.ts` and `print/build.ts`.
- Lines for `docs/DECISIONS.md`: "a chart in a shared copy is `screen.chart`: a drawing for each currency (at most 4, the rest named) and a line when groups are missing, because a copy cannot be asked again; `report.chart` keeps the first currency and the 50 groups without a note, as T10BS12 decided for report pages (F-TAS5-7 for the keeper)."; "a calendar in a copy holds the period its block opens with on the day of sending: the week of today, or the calendar month of today for month and agenda (without the days of the neighbouring months a month view shows at its edges), and names it."; "the list of a board keeps its 1,000 rows and its own notice (F-TAS5-8)."

## Done when

- `packages/print/test/report/screen.test.ts`: `describe('screen.chart')`, at least 9 tests: one currency draws what `report.chart` draws; two give two drawings in code order, each with its currency in the heading and its amounts right; a pie too; five give four and one line that names the fifth; 50 groups no line, 51 the line with the number, a cut answer "more than"; a group with an amount in the second currency only is a gap in the first drawing and has its value in the second, and with more than 50 groups it is not in the first; a count has one drawing and no currency; a hidden measure gives no value; settings with `seriesBy` or `range` are refused or stripped as the pattern of the file does it.
- `packages/print/test/report/chart.test.ts` passes unedited.
- `packages/server/test/share/page.test.ts`: `describe('screen to page')`, at least 26 tests (21 today). New: the period of a month and of an agenda; of a week that starts on Monday, on Sunday and by the language; 00:30 on the first of a month in Europe/Stockholm belongs to that month; an end field the sender does not see is not in the filter; a filter of a wrong form (null, a string) on a **known** type leaves the block out and counts it; two sources, one bounded and one not: the line of the period stands above the bounded one only.
- `copy.test.ts`: three cases more in `describe('the copy')`: a calendar whose end field only the policy hides: its list is there with its entries and nothing is counted as refused; 1,001 entries of last year and one of today: the entry of today is on paper and none of last year; an entry that began last month and reaches into this one is there.
- `wired.test.ts`: two cases more in `describe('the copy from end to end')`, through `screens.share` and the job: a chart over deals in **two currencies** shows both, with both sums right; a calendar holds the entry of today and names its period.
- Changed, and named in the report with the reason: in `page.test.ts` "a chart is a report.chart whose title is the label", "a calendar is its label and a list for each source", and in "loses and changes no filter" the entry of the calendar (its own filter is still whole inside the `and`); in `screen.test.ts` "are version 1 of reports.pages, migrated by parsing, and no report blocks" with its `describe`, which list three definitions. A call of `screenPage` in a test gets the new inputs.
- Taken out by hand (`chart` mapped to `report.chart` again; no period), the new cases of `wired.test.ts` are red; the report has the line `Mutation: red`.
- `pnpm test packages/print/test packages/server/test/share packages/server/test/print packages/server/test/reports` passes with no other case edited.
- `pnpm verify` exits 0 (last section).

## Out of scope

- `report.chart` and pages by id (F-TAS5-7), the columns of a board with their sums (F-TAS5-8), a table of numbers under a chart, a new limit, the live blocks.

## Rules for this step

- The digits of a currency come only from `minorDigits` and `formatMoney` of the packages (rule of main since b0f3c081f), never from `Intl`.
- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S27: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
