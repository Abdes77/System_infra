# TWS11S01b · Opening hours: review

Tried about 90 made-up pages against the step. It gave a wrong week in many of them; all found are fixed, each kind with a test case.
Files changed: `packages/knowledge/src/profile/hours-{jsonld,line,text,words}.ts`, `packages/knowledge/test/profile/hours.test.ts`. No frozen contract file changed. No existing case was changed or removed.

## Wrong hours given (serious)

1. **A season's dates under the heading** (`Öppettider / 1 juni - 31 augusti / Mån-fre 9-15`, also `Vecka 26-30`, `24/12 - 6/1`, ISO dates, `Sommaren 2026`) were read as the week. A date line without a time now heads other hours. A new day under such a line within the week gives nothing.
2. **Another service's hours**: a phone number or sentence between the service and its hours (`Telefon / 08-465 004 00 / Mån-fre 9-11`), a number on the line above, or a heading of the service's own (`Kök / Öppettider / Mån-fre 11-22`, `Julen 2026 / Vi har öppet mån-fre 10-14`). The skip now holds over two other lines and over a heading directly below.
3. **American times**: `Mon-Sat 7-10` gave 07:00-10:00 on `en` pages and pages without `lang`; `11:00-12:00` did so on `en-US` too. A closing at 12 or earlier is now read there only with a leading zero, am/pm, or a sign that the page or line counts to 24.
4. **A day wrongly closed**: `Helger: ring oss`, `Weekends on request`, `Sat call for times`, `Resten av veckan ...`, `Vi har öppet lördagar`, `Öppet även lördagar`, and `M-F 8am-5pm / Sat 10am-2pm` (weekdays closed). These give nothing now.
5. **Words missing**: customer service, call us, open house (`Öppet hus` was even taken as a heading), special hours, autumn, school holidays, Ramadan, `Lunchrast` and others.
6. **Cut text**: `ProfilePage.text` arrives already cut at 200,000 characters, but the cut was only noticed above that length. A text that fills the limit now loses its last line, and hours that run into the cut give nothing.
7. **Two spans under a holiday**: the second was added to the day above it.
8. **JSON-LD**: the hours of a shopping centre (`containedInPlace`) or of a restaurant in the house (`containsPlace`) were taken; a branch that named its parent by `@id` won over the parent; a day both open and closed counted as open.

## Hours lost without need (moderate)

9. JSON-LD: a review, or an offer's `seller`, that names the business by `@id` removed the business's own hours.
10. A phone number directly under the hours (`08-465 004 00`) was taken for a time span and refused the text; so did `Good Friday closed`, and `24 dec` with `Stängt` on the next line.

## Checks after the changes

- `pnpm test packages/knowledge`: 9 files, 228 tests passed (180 before).
- Hostile input: the brief's cases and two new ones with dates pass. A separate run of 21 patterns at 200,000 characters took at most 195 ms of processor time and about double that of half the input.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full `pnpm verify` was not run (TWS11S04z).

## Left as it is, for TWS11S10b

Add to the builder's list of forms that give nothing: `Monday - 9am-5pm` (a dash between day and time), `Closed on Sundays`, `10:00-12:00` on an English page with no closing of 13:00 or later, a service or a holiday directly above `Öppettider` (also when it is only a menu entry), and hours without a heading right after a phone line.

Still possible wrong weeks:
- Beyond the builder's two limits: a class timetable of five or more days without a heading, or an event within two lines of a heading, on a page with no other hours.
- `Lunch 12-13` under the week is not read as a break.
- After a completed week, days under a service heading (`Telefon / Lör 10-14`) are taken as the service's, so Saturday is closed.
- A single JSON-LD business whose `url` is another host is accepted, as the brief says.

No code was copied; `THIRD_PARTY.md` needs no row.
