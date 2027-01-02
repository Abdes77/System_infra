# TWS2S04 · The part, with and without script

First read autobuild/steps/TWS2-COMMON.md.

## Outcome
A visitor chooses a day and a time, types name and e-mail or phone, sees the confirmation and can cancel: with script on one page, without it as three plain pages.

## Read
- autobuild/SPEC.md Q45.201, Q45.206, Q45.207 and the paragraph on parts; packages/site/src/parts/form/ (index, client, style, texts), src/client/{index,modules,ticket}.ts; parts/booking/ and sites/booking/ (S01, S02)

## Interfaces
1. Times by day in the business's time zone, which is named; a second variant `panel`. Radio buttons in a `fieldset` a day, usable by keyboard and screen reader.
2. Script `parts/booking/client.ts`: fetches a ticket for the rule it needs when a control is first touched, one ticket for each address; keeps the words typed when a time is taken and shows the new times; announces changes in a live region; the focus goes where the answer is. All scripts together stay under 15 kB gzip.
3. Without script: times page, form page, done page; each `no-store`, the form page with the plain ticket for the rule `booking` that S01 added to the door, so that a person confirms at most once on the whole way.
4. Every refusal a plain sentence of the catalog (ar, en, sv); `presentation`, `pages`, no `schedule.core` and `call_us` show the company's phone and e-mail from the profile; a preview sends nothing.
5. The example sites show both variants. The privacy text says what a booking stores.

## Done when
- axe, right to left, 320 px and the conformance tests of the parts pass for both variants; no `style` attribute; the KPIs KWS1 and KWS2 pass.
- Side by side with the real stack once, with and without script (`pnpm dev:stack`; stop it).
- `static.sh` green; the tests of packages/site and packages/server/test/sites.

## Out of scope
Mail (S06), the browser test in the suite (S07).
