STATUS: DONE

# TWS11S01b · Opening hours

`hoursFrom(page)` is in `packages/knowledge/src/profile/hours.ts`, with the private helpers `hours-{week,words,line,text,jsonld}.ts`. The tests are in `packages/knowledge/test/profile/hours.test.ts`. The pages are written in the test itself, so there is no `fixtures-hours/` folder.

## Done when

1. `pnpm test packages/knowledge` with at least 40 cases, at least 15 refusals
   - `Test Files 9 passed (9)`, `Tests 180 passed (180)`. `hours.test.ts` alone: `Tests 90 passed (90)`.
   - Table cases, each one page with its full answer: 23 text pages read, over 30 text pages refused, 8 JSON-LD pages read, 8 refused.
2. Hostile input
   - The `hostile input` block passes: `"mån-"` repeated (long lines, short lines, one line), digits and dots, `8-` repeated, times after a day, 200,000 blanks, 2,000 nested nodes, 2,000 sibling nodes, an `@graph` that is no list, a `__proto__` key.
   - Each case measures processor time, best of three, after a warm-up. The doubled input (the limit) stays under 300 ms. It also stays under three times the half input wherever the half input took more than 20 ms.
3. The ways of writing left out are listed below.

The three checks on the final tree: `node tools/verify.mjs --only typecheck` gave `ok in 145.5 s`, `--only lint` gave `ok in 10.6 s`, `--only check` gave `check ok: ... selftest` in 180.3 s. The full `pnpm verify` was not run, as TWS11-common says.

## Left out on purpose (for TWS11S10b)

All of these give no hours rather than a guess, unless a line says otherwise.

- Languages other than Swedish and English (German `Mo-Fr`, Norwegian, Danish, Arabic text).
- Times as four digits (`0800-1700`), with `h` (`8h-17h`), as words ("nine to five"), "from 8" or "till 17" without both ends, "until late", "sunset".
- Tables with days as columns, times before days over several lines, and tables with separate "Opens" and "Closes" cells.
- A time with no day, also under a heading (`Öppettider / 8-17`, "We are open 24 hours").
- A day line with any other word on it (`Butiken: mån-fre 10-18`, `Mån-fre 8-17 (kassan stänger 16.45)`, `Lör 10-14 udda veckor`), and a lunch closing written as a closing (`Lunchstängt 12-13`).
- Bare hours that read two ways: `9-5`, `12-5`, `1-5`, `10-6`; one side with am/pm and the other without (`9-5pm`); on `en-US` and `en-CA` pages an unpadded span ending at 12 or earlier (`7-11`, `9-12`).
- A closing after midnight unless the opening is 16:00 or later, or the closing is written `00:00`/`24:00`, or it is two-digit, at most 03:00, with the opening 11:00 or later.
- Two places, two departments or two seasons with different hours.
- Season, holiday and dated sections are skipped, not read as the week. A week listed only under such a section gives nothing.
- A line that names a holiday, season or service and begins with a day refuses the whole text.
- Data and visible text that disagree give nothing.
- JSON-LD: `24/7` in `openingHours`; two entries separated only by a blank (`Mo-Fr 08:00-17:00 Sa 10:00-14:00`); a specification without `dayOfWeek` (and without `validFrom`/`validThrough`); `hoursAvailable`; hours under `department`, events, offers, `parentOrganization`, `subOrganization`, `branchOf`.
- A line over 2,000 characters and text past 200,000.

## Limits of the word lists (may still give a wrong day)

- A holiday, season or department named by a word the lists do not know, on its own line above its own hours, with no other hours on the page: those hours are read as the week.
- A second branch that shows no hours of its own, only a sentence without a day or a time, is not seen.

Reused: `sameSite` of `../frontier.ts` and the types of `./found.ts`. Searched the npm registry ("opening hours parser", "business hours text parse"). `opening_hours` is LGPL (not allowed). `opening-hours-parser` and `lehrenfried-simple-opening-hours` were last published in 2020; going by their names and descriptions they parse their own formats (OpenStreetMap for the first), not Swedish or English page text, and `package.json` is frozen here. Own code was written; nothing was copied.

Decisions:
- TWS11S01b: JSON-LD and visible text that give different weeks count as hours that contradict each other on one page, so `hoursFrom` gives an empty list; it therefore returns at most one entry (sure 3 when both agree).
- TWS11S01b: JSON-LD places with different hours and none told apart by this host give an empty list for the whole page, the text included (two places differ).
- TWS11S01b: opening-hours parser written in the package; `opening_hours` is LGPL, the two permissive packages found were last published in 2020 and are not for Swedish or English page text.

Findings: none.

Deviations: none from the brief beyond the readings above under Decisions. The private helpers are split into five `hours-*.ts` files.

Skipped: none.
