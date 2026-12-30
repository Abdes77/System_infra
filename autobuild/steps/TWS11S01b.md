# TWS11S01b · Opening hours

## Outcome

A pure function that reads the opening hours of a business from one page (Q45.1101). A wrong day is worse than no hours: the target of the track is at least 90 % right and at most 2 % wrong.

```ts
// packages/knowledge/src/profile/hours.ts
export function hoursFrom(page: ProfilePage): readonly Found<FoundHours>[];
```

The types come from `./found.ts` (step TWS11S01a), `import type` only. At most 5 entries, the surest first, no value twice; nothing found is an empty list.

1. **JSON-LD** (`page.structured`): walk objects, arrays and `@graph`, at most depth 8 and 2,000 nodes, own properties only. `openingHoursSpecification` with `dayOfWeek` (a name, a list, or an address of schema.org), `opens`, `closes`; the text form `openingHours: "Mo-Fr 08:00-17:00"`. An entry with `validFrom`, `validThrough` or a date is a special day: not taken. A node under `department`,
   `event`, `review` or an offer is not the business's. `sure: 3`. When several nodes give different hours: only that of the node whose `url` or `@id` has the page's host (`sameSite` of `../frontier.ts`), else none.
2. **Text** (`page.text`, a line for each block or table cell): under or beside a heading (`Öppettider`, `Öppet`, `Opening hours`, `Hours`, `Business hours`, `We are open`) with 2, without a heading and with at least five days named with 1. Swedish and English: day names long and short (`mån`, `måndag`, `Mon`, `Monday`), ranges (`Mån–fre`, `Mon - Fri`, `Vardagar`, `Weekdays`, `Helger`, `Alla dagar`, `Daily`), lists
   (`lör & sön`), `8–17`, `08.00-17.00`, `9am–5:30pm`, `12 noon`, `Stängt`/`Closed`, `Dygnet runt`/`24 hours` (`00:00` to `23:59`), a lunch break as two spans. The day and its time may stand on one line or on two.
3. **The result has all seven days.** A day that is not named is closed only when at least one day is named and no line says otherwise ("other days by phone" gives nothing). "By appointment" is closed. A time after midnight is cut to `23:59`; `open` is always before `close`; at most 3 spans a day, sorted, not overlapping.
4. **Not the business's hours**: a heading or a word on the line that names phone, support, kitchen (`Kök`), delivery, a holiday or a date (`Julafton`, `24 dec`, `Easter`), another place (a second heading with hours of its own: when two places differ, give none), an event. Hours that contradict each other on one page: none.
5. **Bounds, stated in the header and tested**: `text` to 200,000 characters, a line to 2,000, `structured` as in 1; at these limits at most 300 ms. Every regular expression is linear: match short lines with `^…$` and bounded `{1,n}`, no nested or adjacent unbounded repeats. An Arabic page is read by its JSON-LD only.

## Read

- `autobuild/steps/TWS11-common.md`; `packages/knowledge/src/profile/found.ts`; `packages/knowledge/src/{text,frontier}.ts`; `packages/knowledge/src/html.ts` (what `text` looks like); one test of `packages/knowledge/test/`

## Owns

- `packages/knowledge/src/profile/hours.ts` and private helpers `hours-*.ts` beside it; `packages/knowledge/test/profile/hours.test.ts`; fixtures under `packages/knowledge/test/profile/fixtures-hours/`

## Do not change

- `found.ts`, `index.ts`, `package.json`, `html.ts`, `text.ts`, `imports.test.ts`; anything named `details`, `social`, `numbers`, `brand`, `sitemap` or `merge` under `profile/`: four other agents work beside you. Walking JSON-LD is small: write your own, S01 writes its own, S05b may join them.

## Done when

- `pnpm test packages/knowledge` passes with **at least 40 cases**, each one page and its full expected answer, at least 15 of them expecting nothing or refusing a trap of item 4
- hostile input at its limit ends within 300 ms each, and doubling it takes at most three times as long: `"mån-"` repeated, digits and dots, `8-` repeated, 200,000 blanks, 2,000 nested JSON-LD nodes, an `@graph` that is no list, a `__proto__` key
- the report lists the ways of writing you left out on purpose, for TWS11S10b

## For the reviewer

Try to make it give a wrong day: hours of a holiday, of the kitchen, of a second branch, an American time without am or pm, a range over the week's end (`fri–mon`), a table with the days as columns.

## Out of scope

- Everything but hours (S01); joining pages (S04); exports in `index.ts` (S05b).
