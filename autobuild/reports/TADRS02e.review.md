# TADRS02e, review

The full verify over the reviewed code is started as the last command, after this report (`TADR-common.md`, section 3); its result is not known here.

All repairs are in `packages/server/test/advertising/platforms/shared/money-checks.ts`, with their tests in `money-checks.test.ts` beside it.

## Found and changed

1. **Serious: a request without the amount counted as taking the currency.** A wire may leave a value out, or send a harmless request in place of a refused one. Meta's and TikTok's `sendResults` do that for most currencies, so "reads an amount of a currency no send takes" was never found at them. A wire that did it for USD would have passed as well. A send now takes a currency only when another amount makes another request (`sendsAmount`, exported). The build's own line in `docs/DECISIONS.md` said so already, but it was asked only once, in the recording's currency.
2. **Serious: one refusing send switched off the reading rule.** The brief says that a currency the wire sends must be read. The build asked this only where every send takes the currency, so a budget in a currency that `sendResults` refuses could go unread without a word. Now any budget, bid or cap that takes a currency is enough. Only an amount beside a currency of its own (the value of a result) says nothing about what must be read, unless the probe has no other send. No wire in this checkout breaks the tightened rule.
3. **Medium: budgets that disagree were not found.** A currency that `createCampaign` takes and `setBudget` refuses is a budget nobody can lower. It has a sentence now; no wire has the fault today.
4. **Medium: "nothing" was said of wires whose spend was not read.** The reads were a list by hand. Microsoft's report file, Google's account budget and search terms, and `listObjects` and `findByMarker` at most wires were missing, although recorded answers with amounts exist. The build report says such operations have none. The probe now takes every operation that reads an amount from a recorded answer. Google, Microsoft and LinkedIn stay clean.
5. **Low:** an amount that is `NaN` or a fraction passed as read; it has a sentence now.

The test "asks nothing of a read where one send takes a currency and another refuses it" held the rule of point 2, so it is replaced by tests of the new rule. `docs/DECISIONS.md` has one new line, which replaces the first of the build's three.

## Wires today, in place of the lines in the build report

- google, microsoft, linkedin: nothing. Reads now probed: Google `findByMarker`, `getObject`, `googleAds.readAccountBudget`, `listObjects`, `readFigures`, `readSearchTerms`; Microsoft `downloadReport`, `findByMarker`, `getObject`, `listObjects`; LinkedIn `findByMarker`, `getObject`, `listObjects`, `readFigures`.
- meta: as in the build report, and `readFigures` reads an amount of a currency no send takes (AMD, AOA, AWG, AZN, BAM, BBD, BMD, BND and 80 more; 2 digits; 88 pairs).
- tiktok: as in the build report. `listObjects` and `findByMarker` read with wrong digits (704 pairs each) and of an unknown currency (25 each), like the other reads. All five reads give an amount of a currency no send takes (AFN, AMD, AWG, AZN, BBD, BMD, BOV, BSD and 70 more; 0/2/4 digits; 78 pairs each).

## Checked

- **A wrong amount behind a right pair.** `currencyProblems` cannot see it, and the head of the file now says so. I looked once with a temporary test, since removed: what each probed operation sends and reads in all 176 currencies with the right digits. The amounts fit the digits at all five wires, Meta's own units (CRC, TWD, PKR) included. The exception is Meta's `setAccountCap`, whose cap my scan did not show.
- `countryProblems` against each sentence of the brief: nothing to change.
- `tadr-checks.mjs quick` on the shared folder: 11 files, 738 tests passed, typecheck, lint and check exit 0. `types`, `free`, `scope TADRS02e`: ok.
- No frozen contract file and neither protected path was changed; nothing was copied from elsewhere.

## Left open

- **Time.** The file alone took 5.4 to 6.2 s in the last two runs, set-up and imports included; the build report says 4.63 s. The brief wants the test under 5 s. Each single test is under 5 s: TikTok, the slowest, takes 1.6 to 1.8 s alone, but 4.1 s beside the three phases of `quick`, which is close to the limit. Most of it is TikTok's wire working out days in `createAdGroup` and `createCampaign`.
- **For TADRS05b, currencies no send takes.** At Meta and TikTok these are read with the right digits, so no amount is wrong. The brief forbids it all the same. Either the two wires stop reading them, or TADRS05b settles the rule anew.
- **For TADRS05b, single results.** The probe uses the first recorded input of each send. With a recorded input of one result, Google's `sendResults` answers an unknown currency with its harmless request and does not throw; the rule would list that, though no amount leaves.
- `autobuild/handoff/TADR/open.patch` came in with the step's changes and looks like a leftover; it is for the track session to remove.
