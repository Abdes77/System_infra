# Review of TIMPKS09D

One problem found and repaired: 109 of the 1,102 added headers were wrong or too general. No fault found in `src/propose.ts`, the tests or the outcome.
`O1 outcome: FALLBACK` stands: the fresh tables have 2 wrong fields with 0.45 and 0.05 in the second reading as in the first.

## Found and changed

1. **Wrong or too general headers (medium).** 56 taken out of `en.json` and 53 out of `sv.json`, list below. Such a header fills a field with a value that means something else, or takes the
   field away from the right column (`E-post` beside `Fakturamejl`: neither was mapped). The list was settled before anything was measured, and was not changed afterwards.
2. **Test added:** `O9: a column about something else than the row takes no field and none away` in `propose.test.ts`; it fails with the Swedish file as the builder left it. No existing test used a
   removed header, so none was changed.
3. **Measured again**, once with each pair of limits, 0.45 and 0.05 first; `src/propose.ts` is as it was. The second `O1READINGS` line and the updated lines are in the builder's report, and one new line is
   at the end of docs/DECISIONS.md.

| Limits | all: right, wrong, type | held-out: right, wrong, type | fresh: right, wrong, type |
| --- | --- | --- | --- |
| 0.5 / 0.1, before | 73.1 %, 0 %, 78.6 % | 61.3 %, 0 %, 66.6 % | 33.3 %, 1.6 %, 47.6 % |
| 0.5 / 0.1, after | 71.2 %, 0 %, 77 % | 61.3 %, 0 %, 66.6 % | 33.3 %, 1.6 %, 47.6 % |
| 0.45 / 0.05, before | 78.3 %, 0 %, 83.6 % | 75.1 %, 0 %, 80.9 % | 49.2 %, 1.6 %, 66.6 % |
| 0.45 / 0.05, after | 78 %, 0 %, 83.6 % | 75.1 %, 0 %, 80.9 % | 49.2 %, 1.6 %, 66.6 % |

Headers removed: 109

- **An address for invoices, not the one to write to:** en `Invoice email`, `Billing email`, `Accounts email`; sv `Fakturamejl`, `Fakturamail`, `Fakturamejladress`, `Faktura e-post`, `Faktura e-postadress`, `E-post faktura`,
  `E-post för faktura`, `E-post för fakturor`
- **The employer's, where a list of people wants the person's:** en `Company email`, `General email`, `Switchboard`, `Company street`, `Company zip`, `Company postal code`, `Company city`, `Company country`; sv `E-post företag`,
  `Företagets e-post`, `Företagsmejl`, `Företagsmail`, `E-postadress företag`, `Företagets e-postadress`, `Kontorets e-post`, `Telefon företag`, `Företagets telefon`, `Företagets telefonnummer`, `Telefonnummer företag`,
  `Telefon växel`, `Tel växel`
- **The way somebody may be reached, or a name:** en `Email contact`, `Phone contact`, `Mobile contact`; sv `Kontakt via`
- **A number of any sort:** en `Main number`, `Business number` (often a telephone number), `Business ID`; sv `Organisations-ID` (both often the key of the exporting system)
- **An area of work, or what a thing is for:** en `Job function`; sv `Funktion`
- **Languages known, not the one to write in:** en `Native language`, `Spoken language`; sv `Modersmål`
- **Another consent or subscription:** en `Opt-in`, `Opted in`, `Subscriber`, `Subscription status`; sv `Prenumerationsstatus`
- **The middleman or partner of a sale, not the customer:** en `Dealer`, `Dealer name`, `Reseller`, `Reseller name`, `Distributor`, `Distributor name`, `Retailer`, `Partner company`; sv `Återförsäljare`, `Återförsäljarens namn`,
  `Distributör`, `Partnerföretag`
- **A segment, plan or yes/no:** en `Enterprise`, `Business segment`; sv `Företagskund`
- **What was sold to a customer, or the value of a deal, not the organisation's turnover:** en `Revenue`, `Revenues`, `Net revenue`, `Gross revenue`, `Total revenue`, `Sales revenue`, `Net sales`, `Gross sales`, `Total turnover`,
  `Turnover (total)`, `Turnover last year`, `Revenue last year`; sv `Total omsättning`, `Omsättning totalt`, `Omsättning senaste året`, `Omsättning senaste år`, `Årets omsättning`, `Omsättning förra året`, `Förra årets omsättning`
- **A weighted amount, or one that stands beside the plain amount:** en `Expected amount`, `Total contract value`; sv `Förväntat belopp`
- **Nationality, or a student nation:** en `Nation`; sv `Nation`
- **Place of origin:** en `Came from`; sv `Kom från`, `Kommer från`
- **The other side of a sale, or the contact at the customer:** en `Seller`, `Seller email`, `Our contact`; sv `Vår kontakt`, `Vår kontaktperson`, `Ansvarig kontakt`
- **The end of a contract or course, not the close of a sale:** sv `Avslutas`, `Avslutas den`, `Avslutningsdatum`, `Avslutningsdag`
- **Words with another usual meaning or none of their own:** en `Empl`, `Other`, `Headline` (a person's line in a profile); sv `Anst`, `Näring` (nutrition), `Stadium` (a sports ground), `Sökord` (a search query)

## Checked without a finding

- `src/propose.ts` against O1 to O10, the exports in `plan.ts`, `headers.ts` and `index.ts`. The limits are 0.5 and 0.1; both O1 tests are tight, as the brief asks.
- `score-tables.ts` counts as `scoreMapping` does (a test holds the two together). `kpi-mapping.test.ts` asserts what FALLBACK orders, and `kpi-fresh.test.ts` what step 5 orders.
- The order of work, as far as the tree and the report show it. The one departure is reported by the builder: the first reading came in the same run as the package's tests, after typecheck, lint and check. It was not
  repeated and nothing was tuned after it.
- Nothing shows a held-out or fresh table: outputs, report and messages hold figures only. I opened neither folder. Fixtures, score.ts, tools and docs/design are unchanged.
- No secret, no new dependency, nothing copied, no frozen contract file changed.

## For later steps

- `person.email`, `person.phone` and the like also stand for the address and number of an organisation, and TIMPKS04's own files hold `Contact email` and `Företagstelefon`. So a contact person's address can still fill
  an organisation's field. The added headers that name a contact person were kept, because they say exactly their concept; the cure is a concept of its own, which is not this step's work.
- The rule for a telling kind (H9) can still give the only column of addresses to the free e-mail field, whatever its header.

## Checks

All 17 checks of the step exit 0 after the changes (`propose.test.ts` 61 tests, `kpi-mapping.test.ts` 3, `kpi-fresh.test.ts` 2). The full `pnpm verify` was not run again, as the brief orders;
the builder's `exit 0` is from before the headers were removed.
