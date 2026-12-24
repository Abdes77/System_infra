# Review of TIMPPS04c

Four problems found and repaired, all in the fixture data. No check, test or protected file was touched.

| Problem | How serious | Change |
| --- | --- | --- |
| `google-contacts-outlook`: `more_phones` was expected in the order of the file. Google's Outlook form has these columns in another order than the classic form, and one profile table (`contacts-classic`) reads both, in the order of the list. Rows 21 and 34 hold two such numbers, so all ten columns of the field counted as wrong: 66 of 76 columns right (86.8 %), under the 95 % of KIMP1a. TIMPPS07a could not have passed without bending its profile | must fix | `make/google-contacts.ts` (`addressBook` takes `phoneOrder`), `make/outlook-contacts.ts`: joined in the order of the classic form. Now 76 of 76 |
| `google-contacts-outlook`: `Business Address`, `Home Address` and `Other Address` are to hold the whole address, but lacked the second and third street line and the state | should fix | `make/outlook-contacts.ts`: all parts are in it. The columns fill no field |
| `outlook-contacts-sv`: `Prioritet` and `Känslighet` held the English words `High` and `Private`; the note (2.4) says the words are in the program's language | should fix | `Hög` and `Privat` in the Swedish file, cells and expected values |
| `jobber`: the two rows of the one client with two properties had different tags, which belong to the client | minor | `make/jobber.ts`: the tags follow the client, not the row. The two rows now differ only in `J-ID` and the property |

The files of these three exports were written again with `write.ts`. Every other written file, those of the earlier steps included, is byte for byte the same. The README got three lines (the order of `more_phones`, the Swedish words, the encoding of Google's Outlook form), `docs/DECISIONS.md` one.

No test was added: `tools/**`, which holds the tests of the fixtures, is under "Do not change". The repairs were proven with the throwaway run below; from TIMPPS07a on, `1a columns: google-contacts-outlook` proves the first one for good.

## What was checked

- **Expected values against the real code.** Three throwaway profiles, made by a script from `timpp-noted.json`, went through `profileSchema`, `runExport` (real reader, `matchProfile`, `planFromProfile`, `applyPlan`) and `score`. After the repairs all eight exports have recognised, rows and columns at 100 %, `wrong` 0 and no plan error. Before them `google-contacts-outlook` failed, and only that one.
- **Joined fields:** in the eight exports every field filled from several columns equals its cells joined in the order of the list.
- **The brief:** the client on two rows, company clients, `J-ID` without a property, `CFT[…]`, two addresses and two numbers in one cell, the one-word name, the contacts that are a company only, the Exchange address, ` ::: `, middle names, `Private` true and false, `Formatted` against its parts.
- **Headers** against the notes and the list, and the README's account of what is marked [M] or from memory: right.
- **The step's checks, after the repairs:** typecheck, lint and check exit 0; the labelled test command 124 tests, every label counted; `timpp-noted.ts fixtures` for all seven systems exit 0; the `tsc` of the plan exit 0; 1,588,532 bytes of written files; every named file is there. The full verify was not run, as TIMPP-DETAILS A tells reviewers.
- No file was copied from elsewhere, no frozen contract file changed, no secret and no real person, number or domain is in the files.

## Left as it is

- The eighth export, `outlook-contacts-web-sv`, is right: `timpp-noted.ts` demands the Swedish names of the web form in a Swedish table. The brief of TIMPPS07a speaks of "all twelve exports"; there are thirteen now, and its profile must reach the figures for this one too.
- Some further telephone numbers (fax, assistant, home) stand with two contacts, as in `salesforce` and `zoho-crm`; the main `phone` is shared only by the two rows of the one Jobber client.
