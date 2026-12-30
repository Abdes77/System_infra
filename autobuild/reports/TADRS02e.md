STATUS: DONE

# TADRS02e · What every wire must hold about money

`PS/money-checks.ts` has `currencyProblems` and `countryProblems`, `PS/toy/money.ts` the good toy and the four broken ones, `PS/money-checks.test.ts` the tests and the listing of the five wires. The full verify is run by the track session, which adds its line.

## Done when

- **Good toy none; each broken one found by its own sentence; the four wrong splits are found.** `C quick PS/`: 11 files, 735 tests passed; typecheck, lint, check exit 0. In `money-checks.test.ts` (20 tests): `toyMoney.good` gives `[]`; `noCheck` gives four sentences (builds with wrong digits, builds an unknown currency, reads an amount with wrong digits, reads one of an unknown currency); `hufTwoDigits` gives `createAdGroup builds with wrong digits: HUF with 2 digits (1 pair)` and the same for `getObject` reading; `checksSendingAlone` gives the two reading sentences only; `refusesAll` gives `createAdGroup refuses a currency every wire takes: EUR, JPY, USD with 0/2 digits (3 pairs)`. Splits: the row without a country dropped (`unassigned is 60, it must be 100`), the platform's own amount counted twice (`140`, must be `100`), the rest spread over the countries (both countries and unassigned), below 0 (`unassigned is below 0`).
- **The five lines** stand below under `Wires today:`.
- **Under 5 s:** `pnpm exec vitest run PS/money-checks.test.ts`: 20 passed, `Duration 4.63s` with the global setup and the imports; the slowest single test (TikTok) 1.6 s alone, 2.4 s beside the three phases.
- **Gates:** `C quick PS/` ok, `C types` ok, `C free` ok, `C scope TADRS02e` ok. The full verify is started after this report.

Rule 14: nothing generic in this step

Provides: `PS/money-checks.ts`: `currencyProblems(operations: SpeakerKit['operations'], probe: CurrencyProbe): string[]` (one sentence for each operation and fault, with codes and digits); `countryProblems(rows: readonly CountrySpend[], account: readonly { day: string; spendMinor: number }[], split: readonly DaySpend[]): string[]`; `interface CurrencyProbe { sends; reads }` as in the brief; `CURRENCY_MARK = '{currency}'` (stands for the code under test in a text of an input or of a response body); `UNKNOWN_CODES`. `PS/toy/money.ts`: `toyMoney`, `toyMoneyProbe`. The probes of the five real wires (`probeOf`, `WIRES`) are in the test file; TADRS05b takes them over from there.

Wires today: found by the test, which lists and does not judge them (the 176 codes of `@erp/money`, each with 0 to 4 digits, and `XXX`, `ABC`, `usd`, `''`, `constructor`; the sentences name the first 8 codes and count the rest).
- google (sends createCampaign, googleAds.accountCapFor, sendResults, setBid, setBudget; reads getObject, readFigures): nothing.
- meta (sends createAdGroup, createCampaign, sendResults, setAccountCap, setBid, setBudget; reads listObjects, readFigures, getAccount): sendResults builds with wrong digits (AED, AFN, ALL, AMD, AOA, ARS, AUD, AWG and 168 more; 0/1/2/3/4; 704 pairs) and with an unknown currency (XXX, ABC, usd, '', constructor; 0/1/2/3/4; 25); getAccount reads with wrong digits (AED, ARS, AUD, BDT, BHD, BOB, BRL, CAD and 51 more; 0/1/2/3/4; 236); readFigures reads with wrong digits (AMD, AOA, AWG, AZN, BAM, BBD, BMD, BND and 80 more; 0/1/3/4; 352) and of an unknown currency (the five; 25).
- microsoft (sends createCampaign, sendResults, setBid, setBudget; reads getObject): nothing.
- tiktok (sends createAdGroup, createCampaign, manager.moveBalance, sendResults, setBid, setBudget; reads getObject, readFigures, manager.readBalance): createAdGroup, createCampaign, manager.moveBalance, setBid and setBudget each build with wrong digits (AED, ALL, AOA, ARS, AUD, BAM, BDT, BHD and 88 more; 0/1/2/3/4; 384 pairs); sendResults builds with wrong digits (AED, AFN, ALL, AMD, AOA, ARS, AUD, AWG and 168 more; 704) and with an unknown currency (the five; 25); getObject, readFigures and manager.readBalance read with wrong digits (AED, AFN, ALL, AMD, AOA, ARS, AUD, AWG and 168 more; 0/1/2/3/4; 704 each) and of an unknown currency (the five, 25; readBalance XXX, ABC, usd, constructor, 20).
- linkedin (sends createAdGroup, sendResults, setBid, setBudget, linkedinAds.setGroupTotal; reads getObject, readFigures): nothing.

For the wire tracks and TADRS05b: Meta's getAccount takes the digits from the currency of the answer, so its amount is right whatever the context says, and Meta's sendResults writes a result's value with the digits of the result's own currency (the probe gives it the code under test). The shared rule counts both all the same: parse gives no amount and build throws for a wrong pair. TADRS05b either holds Meta to that or says why not. A clean line means only that the named operations hold; an operation without a recorded input or answer with an amount is not probed (Meta's lifetime budget reads, Microsoft's report file).

Deviations:
- The notes on the date in the brief are older than the merge: Google, Microsoft and LinkedIn now come out clean.
- A read is asked neither way where one send takes a currency and another refuses it; `docs/DECISIONS.md`.
- `toy/wire.ts`: the toy's reader takes fewer decimals than the currency has, as the real wires do, so one recorded answer serves every number of digits; `docs/DECISIONS.md`.
- The test reads the five wires by relative path and their recorded fixtures through `PS/fixtures.ts`, giving it Google's `$cursor` marker itself; `PS/fixtures.ts` is not changed.

For the screens: none

Verify: exit 0
