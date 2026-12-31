STATUS: BLOCKED

# TIMPKS09 · The proposal by rules, with KIMP2b asserted

`proposePlan` is built and tested (O1 to O10), but KIMP2b is missed on one of its three figures after the third round: the share of
tables with the right type. As the brief says for that case, the full verify was not run.

KIMP2b: all tables right 73.1 % (270 of 369), wrong 0 %, type 78.6 % (48 of 61, limit 80 %: MISSED by 1 table); held-out right 61.3 % (84 of 137), wrong 0 %, type 66.6 % (14 of 21, limit 80 %: MISSED by 3 tables)
Fixture findings: none
Dictionary additions: 518 headers in en.json and 584 in sv.json, listed with their reasons at the end
Rounds: 3 of 3 used, see "The rounds"
Time: `proposePlan` for 500 columns (381 with data) and 1,000 rows against 50 targets of 200 fields with 5 labels: 3.8 s with a bare `Name` column (the types are ranked twice), 1.8 s without (aim under 10 s)

## What blocks the step

O1's two limits (score 0.5, margin 0.1) keep the type open where it is right. They are fixed in the brief, so they were not changed.
Measured on this tree with only the two constants of `src/propose.ts` altered, then put back:

| Score / margin | all: right, wrong, type | held-out: right, wrong, type | KIMP2b |
| --- | --- | --- | --- |
| **0.5 / 0.1 (the brief)** | 73.1 %, 0 %, 78.6 % (48) | 61.3 %, 0 %, 66.6 % (14) | missed |
| 0.5 / 0.05 | 76.9 %, 0 %, 81.9 % (50) | 71.5 %, 0 %, 76.1 % (16) | missed |
| 0.45 / 0.1 | 74.5 %, 0 %, 80.3 % (49) | 64.9 %, 0 %, 71.4 % (15) | missed |
| 0.45 / 0.05 | 78.3 %, 0 %, 83.6 % (51) | 75.1 %, 0 %, 80.9 % (17) | met |
| 0.4 / 0.05 | 78.3 %, 0 %, 83.6 % (51) | 75.1 %, 0 %, 80.9 % (17) | met |
| 0.4 / 0.05, dictionaries as before this step | 73.1 %, 0 %, 81.9 % (50) | 73.7 %, 0 %, 80.9 % (17) | met |

- Decision needed from whoever owns the brief: O1 with 0.45 and 0.05 meets every figure with no wrong field. It is two constants
  (`MIN_SCORE`, `MIN_MARGIN`) and the two O1 tests on the exact limits. Caution: this table used the figures of the held-out tables
  to compare limits, so they are no longer an independent proof of whichever limits are chosen from it. It meets the held-out
  limit with no table to spare.
- More headers will not close the gap: rounds 2 and 3 added about 380 headers to the 760 of round 1 and no held-out table got its type.

## Misses by cause (tables that are not held out; the held-out ones show only figures)

1. **Rule O1/H9, type (4 tables).**
   - en-04, sv-03: member lists with a bare `Name` and an address; person 0.46 against organisation 0.47. No limit settles these.
   - en-06: score 0.39, half of the columns are terms and balances for which the target has no field.
   - sv-08: person and organisation tie at 0.59, because the name of the association counts for the person's `organisation` reference too (H3).
2. **Columns without a header (H2, 2 tables).** mx-03 and mx-08, types and fields.
3. **Rule O2, `decimal` absent (right by the brief):** en-08 `Amount`, mx-10 `Belopp`, mx-11 `Total `.
4. **Dictionary, left out for D2:** en-05 `Registration number`, mx-06 `Reg No`, en-07 `Value`, sv-09 `Värde`, mx-07 `Str.`.
5. **Rule H6, misspellings beyond its limit:** mx-02 `Last nmae`, mx-06 `No of employes`.
6. **Fixture:** none.

All other fields missed in the six tables above follow from the missing type.

## The rounds

Before: dictionaries of TIMPKS04 and O1 to O10 as built give type 63.9 % (39) for all and 57.1 % (12) held-out.

1. About 760 synonyms and abbreviations; the margin compared with a tolerance (0.5 against 0.4 is under 0.1 to the last bit). Held-out 14 of 21.
2. About 265 more (contact person, office, combined headers such as `Notes/Comments`). Held-out types stayed at 14 of 21.
3. About 110 more, and O1's second look leaves out the bare `Name`/`Namn` only. All tables 45 to 48; held-out stayed at 14. With every
   `record.name` header left out (the other reading of the brief): 73.7 % (45) and 66.6 % (14), wrong 0 % too.

Afterwards about 35 headers were taken out again as not general enough (`Hotel`, `School`, `Expected value`, `Sales manager`); no figure changed.

## Done when

1. **`pnpm verify` exits 0: NOT RUN**, as the brief orders when a limit is missed. Alone: typecheck, lint and check exit 0. `kpi-mapping.test.ts`
   is red in this tree, so a full verify would fail.
2. **`propose.test.ts`: holds.** `60 tests passed, every label counted` (O1 10 tests, every other rule at least 3).
3. **`kpi-mapping.test.ts`: DOES NOT HOLD.** `KIMP2b: all tables` and `KIMP2b: held-out tables` fail on `LIMITS.type` only; the third test (O10
   for every fixture) passes. `kpi-kinds.test.ts` passes (KIMP2a 100 %, held-out 100 %). `pnpm test packages/intake/`: 1,838 of 1,840 passed.
4. **The report's lines**: above.

Step checks: exit 0 for typecheck, lint, check, the `propose.test.ts` labels, the four names in `kpi-mapping.test.ts`, the esbuild bundle
and the file list. Exit 1 for `pnpm test packages/intake/`, the `kpi-mapping.test.ts` labels and `mappingFailures(mapWithPlan)` (all for the type
figure), and for the `Verify: ` line, which is absent on purpose.

Existing code (rule 14): `libphonenumber-js` (`isSupportedCountry`), `@erp/money` and zod, all installed; no search, nothing copied, no new
dependency. The rules are this package's own.

Deviations:
- `src/plan.ts` (outside "Owns"): `LIMITS`, `THOUSANDS` and `jsonBytes` are now exported within the package, so that the limits of O10 stand once.
- O1: the bare `Name`/`Namn` reading described above.
- O3 is stricter than written: when a table has currency columns that cannot be used, the default currency is not used either.
- O6 is stricter: a contested column does not become `ownerId` (H8).
- O9: `date_order` is not asked for a date copied into a text field.
- `findOption` gives `null`, not `undefined` as the brief says.

Skipped: none (no live checks in this step)

## The added headers

Reasons, by group; none was added because a fixture has it, but the misses of the tables that are not held out were on screen, and
`Supplier`, `Closed`, `Prob`, `Handled by`, `Revenue`, `Utdelningsadress`, `Fakturamejl` and `Addr 1` were seen there first. They were
kept because they are usual words. No held-out table was opened.

- *Abbreviations and other spellings* of listed headers (`Addr 1`, `Tel arb`, `Est close`, `Ant anst`, `Fnamn`): exports cut headers short.
- *The same thing with its place or person named* (`Office tel`, `Kontaktperson mobil`, `Company city`): forms name them so.
- *Combined headers* (`Notes/Comments`, `Bransch/Sektor`): both words mean the one concept.
- *Synonyms* (`Handled by`, `Avslutad`, `Anbudssumma`): the other usual word for a listed concept.
- `Revenue`: the American word for the listed `Turnover`. `Supplier`, `Vendor`, `Dealer`, `Association`, `Club`, `Leverantör`, `Förening`: always an
  organisation, unlike `Customer`. `Invoice email`, `Fakturamejl`: treated as the listed `Billing address`, `Fakturaadress` are.
- `Utdelningsadress`: the postal word for the street line.
- *English words in Swedish files* (`Country`, `Notes`, `Owner`): D4.

- en person.full_name 4: Key contact; Customer contact; Client contact; Supplier contact
- en person.first_name 7: First names; Given names; Forenames; Employee first name; Customer first name; Contact first; Contact person first name
- en person.last_name 9: Last names; Family names; Employee last name; Customer last name; Surnames; Contact last; Contact surname; Contact person last name; Surname/Last name
- en person.email 23: Mail; Email addr; Company email; Office email; Main email; General email; Email (work); Customer email; Supplier email; Employee email; Invoice email; Billing email; Accounts email; Email add; Contact mail; Contact person email; Email contact; Email contact person; Email (business); Email (office); Work e-mail address; Business e-mail address; Office e-mail address
- en person.phone 34: Tel 1; Telephone 1; Tel number; Phone (work); Office telephone; Work telephone; Business telephone; Daytime phone; Daytime telephone; Switchboard; Main number; Customer phone; Supplier phone; Ph no; Ph number; Contact tel; Contact telephone; Contact telephone number; Contact person phone; Contact person telephone; Phone contact; Phone contact person; Phone (office); Phone (business); Telephone (work); Telephone (office); Work tel; Office tel; Tel work; Tel office; Work ph; Phone day; Business telephone number; Office telephone number
- en person.mobile 17: Mobile 1; Mobile tel; Mob phone; Mob number; Cell no; Work mobile; Business mobile; Mobile (work); Customer mobile; Phone (cell); Cell ph; Mobile/Cell; Cell/Mobile; Mobile phone no; Mobile contact; Contact cell; Contact person mobile
- en person.job_title 11: Job function; Position title; Role title; Title/Position; Title/Role; Job title/Role; Profession; Employment title; Position held; Position in company; Role in company
- en person.birthday 6: Born; Born on; Birth; Bday; Date born; Birthday date
- en person.language 5: Primary language; Language preference; Spoken language; Native language; Customer language
- en person.newsletter 22: Receives newsletter; Wants newsletter; Subscribe to newsletter; Newsletter consent; Newsletter signup; Email newsletter; Mailing list; On mailing list; Opt-in; Opted in; Subscriber; Email marketing; Email marketing consent; Marketing emails; Marketing permission; Newsletter yes/no; Newsletter y/n; Newsletter subscribed; Email updates; E-newsletter; Subscribes to newsletter; Newsletter recipient
- en organisation.name 35: Org name; Organisation/Company; Organization/Company; Company/Organisation; Company/Organization; Supplier; Supplier name; Vendor; Vendor name; Association; Association name; Club; Club name; Comp name; Co name; Customer company; Client company; Company/Customer; Dealer; Dealer name; Reseller; Reseller name; Distributor; Distributor name; Retailer; Name of organisation; Name of organization; Name of business; Name of firm; Name of supplier; Enterprise; Enterprise name; Corporation; Member company; Partner company
- en organisation.number 14: Org num; Company reg number; Organisation registration number; Organization registration number; Corporate registration number; Business registration no; Corporate ID number; Company registration; Business number; Business ID; Corporate ID; Enterprise number; Companies House number; Companies House no
- en organisation.website 11: Web URL; Site URL; WWW; Internet address; Company URL; Website link; Web link; Web addr; Homepage URL; Domain name; Web domain
- en organisation.industry 13: Industry name; Industry category; Industry segment; Business activity; Market sector; Field of business; Sector/Industry; Industry vertical; Business line; Type of industry; Business category; Business segment; Trade sector
- en organisation.employees 18: Staff; Number of staff; No of staff; Nr of employees; No employees; Employee total; Personnel; Workforce; # of employees; Nbr of employees; No of empl; No of emp; Empl; Size (employees); Employees (number); Size of company; Company headcount; Number employed
- en organisation.turnover 19: Revenue; Revenues; Net revenue; Total revenue; Net turnover; Total turnover; Net sales; Revenue per year; Turnover per year; Annual rev; Turnover last year; Revenue last year; Yearly sales; Turnover (annual); Revenue (annual); Sales revenue; Gross revenue; Gross sales; Turnover (total)
- en address.street 17: Addr 1; Addr line 1; Street addr; Street and no; Street and house number; Mailing street address; Mailing address line 1; Billing street address; Business address line 1; Home street; St address; Address/Street; Street name and number; Street/PO Box; Street addr 1; Company street; Office street
- en address.street_2 4: Addr 2; Addr line 2; Mailing address line 2; Business address line 2
- en address.postal_code 16: Postal no; Postal number; Post no; Zip no; Home postal code; Address postal code; Address zip; Post cd; Zip cd; Billing postcode; Mailing postcode; Company zip; Company postal code; Business zip; Office postal code; Home zip
- en address.city 15: City or town; Town or city; Town name; City/Locality; City/Village; Postal town; Postal city; Home city; Home town; Address city; City of residence; City/Municipality; Town/Village; Company city; Office city
- en address.country 9: Country of residence; Home country; Business country; Address country; Nation; Ctry; Cntry; Company country; Office country
- en money.amount 34: Amount total; Total amt; Total sum; Sale amount; Sale value; Sales value; Sales total; Deal total; Deal worth; Value of deal; Expected amount; Estimated amount; Contract sum; Total contract value; Quoted amount; Quotation amount; Quotation value; Offer amount; Offer value; Order sum; Invoice value; Project value; Transaction amount; Tot amount; Tot amt; Bid amount; Bid value; Tender value; Tender amount; Proposal value; Proposal amount; Quote total; Quoted value; Contract total
- en record.name 5: Sales opportunity; Sale name; Quote name; Offer name; Project title
- en record.status 8: Sales status; Client status; Member status; Membership status; Supplier status; Subscription status; Quote status; Status code
- en record.stage 16: Current stage; Current phase; Sales step; Deal phase; Deal step; Pipeline phase; Pipeline step; Opportunity phase; Lead stage; Project stage; Project phase; Sales process stage; Stage/Status; Phase/Status; Stage in pipeline; Sales pipeline stage
- en record.probability 13: Prob; Probability percent; Probability percentage; Probability of success; Probability of winning; Success probability; Winning probability; Closing probability; Chance of closing; Chance of success; Chance to win; Win likelihood; Likelihood of closing
- en record.source 13: Lead origin; Source of contact; Source of enquiry; Marketing source; Source channel; Found us via; Came from; Heard about us; How did you find us; Where did you hear about us; Lead channel; Lead src; Found us through
- en record.owner 31: Owned by; Handled by; Managed by; Looked after by; Assigned; Assigned person; Assigned rep; Rep; Sales agent; Sales executive; Sales owner; Salesman; Seller; Account executive; Account rep; Key account manager; Customer manager; Client manager; Relationship manager; Responsible user; Responsible salesperson; In charge; Person in charge; Our contact; Owner/Responsible; Salesperson name; Sales rep name; Rep name; Account manager name; Assigned salesperson; Contact at us
- en record.owner_email 9: Email of owner; Salesperson email; Sales representative email; Seller email; Responsible email; Assigned user email; Rep email; Handled by email; Salesman email
- en record.tags 3: Contact tags; Customer tags; Company tags
- en record.closed_at 40: Closed; Closes; Closes on; Closing; Closing on; Closure date; Close dt; Close; Date of closing; Expected closing; Estimated close; Estimated closing date; Est close date; Exp close date; Planned close date; Projected close date; Target close date; Forecast close date; Anticipated close date; Won on; Date won; Signed; Signed on; Contract signed; Contract signed date; Date of signing; Agreement date; Date of contract; Sale date; Date of sale; Sold on; Date sold; Est close; Exp close; Est closing; Exp closing; Est closing date; Exp closing date; Expected date of closing; Expected signing date
- en record.note 35: Info; Information; Other info; Additional info; Extra info; More information; Further information; General notes; Other notes; Customer notes; Company notes; Deal notes; Sales notes; Notes/Comments; Comments/Notes; General comments; Additional comments; Other comments; Observations; Misc; Miscellaneous; Other; Cmt; Cmts; Notes/Remarks; Remarks/Notes; Remarks/Comments; Comments/Remarks; Our notes; Our comments; Internal comments; Internal remarks; Annotation; Annotations; Observation
- en record.subject 2: Headline; Heading
- sv person.full_name 8: Kontaktpers; Kontaktp; Huvudkontakt; Primär kontakt; Primär kontaktperson; Kundkontakt; Kundens kontaktperson; Kontaktperson hos kund
- sv person.first_name 7: Kontakt förnamn; Förnamn kontaktperson; Kundens förnamn; Fnamn; Förn; Kontaktens förnamn; Kontaktperson förnamn
- sv person.last_name 8: Kontakt efternamn; Efternamn kontaktperson; Kundens efternamn; Familjenamn; Enamn; Eftern; Kontaktens efternamn; Kontaktperson efternamn
- sv person.email 43: E-postadr; Mailadr; Mejladr; E-mejl; E-mejladress; Primär e-post; E-post jobb; E-post företag; Företagets e-post; Företagsmejl; Företagsmail; Jobbmejl; Jobbmail; Arbetsmejl; Arbetsmail; Kontaktmejl; Kontaktmail; Kontakt e-post; Mejl kontaktperson; Mail kontaktperson; Kundens e-post; Kundens mejl; Fakturamejl; Fakturamail; Fakturamejladress; Faktura e-post; Faktura e-postadress; E-post faktura; E-post för faktura; E-post för fakturor; Kontaktperson e-post; Kontaktperson mejl; Kontaktperson mail; Kontaktpersonens mejl; Kontaktpersonens mail; Kontaktens e-post; E-post kontakt; E-post kontor; Kontorets e-post; E-postadress arbete; E-postadress jobb; E-postadress företag; Företagets e-postadress
- sv person.phone 43: Tel 1; Tfn 1; Telefon nr 1; Tele; Tel arbete; Tel arb; Tfn arb; Tfn arbete; Telefon arb; Tel jobb; Tfn jobb; Telefon företag; Företagets telefon; Företagets telefonnummer; Telefon kontor; Kontorstelefon; Telefon dagtid; Tfn dagtid; Tel dagtid; Telefon växel; Tel växel; Fast tel; Fast nummer; Kontakttelefon; Kundens telefon; Kundens telefonnummer; Tel kontaktperson; Kontaktperson telefon; Kontaktperson tel; Kontaktpersonens telefonnummer; Kontaktens telefon; Kontakt tel; Telefon kontakt; Tfn kontor; Tel kontor; Tfn kontaktperson; Tele nr; Arbetstel; Arbetstfn; Kontorstel; Telefonnummer arbete; Telefonnummer jobb; Telefonnummer företag
- sv person.mobile 16: Mobil 1; Mobil arbete; Mobil jobb; Jobbmobil; Arbetsmobil; Kontaktpersonens mobil; Mobil kontaktperson; Mobilnummer kontaktperson; Kundens mobil; Kundens mobilnummer; Mobiltfn; Kontaktperson mobil; Kontaktpersonens mobilnummer; Kontaktens mobil; Kontakt mobil; Mobil kontakt
- sv person.job_title 20: Funktion; Jobbroll; Arbetsroll; Yrkesroll; Titel/befattning; Befattning/Titel; Titel/Roll; Roll/Titel; Titel/Funktion; Funktion/Titel; Roll/Befattning; Befattning/Roll; Position/Titel; Titel/Position; Roll i företaget; Roll på företaget; Profession; Yrkesbefattning; Tjänstebefattning; Befattning i företaget
- sv person.birthday 5: Född den; Född datum; Födelsedat; Föd; Föd datum
- sv person.language 5: Modersmål; Språkval; Kontaktspråk; Kundens språk; Huvudspråk
- sv person.newsletter 21: Får nyhetsbrev; Vill ha nyhetsbrevet; Nyhetsbrev ja/nej; Nyhetsbrevet; Prenumeration nyhetsbrev; Prenumererar på nyhetsbrevet; Anmäld till nyhetsbrev; Nyhetsmejl; Nyhetsbrevsprenumerant; E-postutskick; Mejlutskick; Mailutskick; Samtycke utskick; Samtycke till utskick; Samtycke marknadsföring; Samtycke till nyhetsbrev; Godkänner marknadsföring; Godkänt utskick; Nyhetsbrev j/n; Nyhetsbrev via e-post; Nyhetsbrev via mejl
- sv organisation.name 30: Leverantör; Leverantörsnamn; Leverantörens namn; Förening; Föreningsnamn; Föreningens namn; Klubb; Klubbnamn; Klubbens namn; Företag/Organisation; Organisation/Företag; Företag/Förening; Företag/Firma; Firma/Företag; Företag/Bolag; Firmans namn; Kundföretag; Företag/Kund; Företagskund; Återförsäljare; Återförsäljarens namn; Distributör; Namn på organisation; Namn på leverantör; Namn på förening; Namn på firma; Namn på bolag; Organisation/Förening; Medlemsföretag; Partnerföretag
- sv organisation.number 12: Org num; Orgnummer företag; Företagets organisationsnummer; Företagets orgnr; Bolagets organisationsnummer; Kundens organisationsnummer; Kundens orgnr; Föreningens organisationsnummer; Registreringsnummer företag; Bolagets orgnr; Föreningens orgnr; Organisations-ID
- sv organisation.website 22: Webbplats URL; Webbplatslänk; Webbsajt; Webbsite; Sajt; Hemsida URL; Hemsida länk; Hemsideslänk; Länk till hemsida; Länk till webbplats; Företagets hemsida; Företagets webbsida; Webadress; Websida; Webbadr; WWW; Hemsida/Webbplats; Webb/Hemsida; Webbsida/Hemsida; Företagets webbadress; Domännamn; Webbdomän
- sv organisation.industry 14: Branschtyp; Branschkategori; Branschområde; Bransch/Sektor; Huvudbransch; Typ av verksamhet; Verksamhetstyp; Verksamhetsgren; Verksamhetsinriktning; Sektor/Bransch; Företagets bransch; Näring; Typ av bransch; Verksamhetskategori
- sv organisation.employees 16: Personal; Personalantal; Personalstyrka; Antal personal; Antal i personalen; Anställda antal; Antal anst; Ant anställda; Ant anst; Anst; Totalt antal anställda; Storlek (anställda); Storlek (antal anställda); Antal medarb; Medarbetare antal; Storlek på företaget
- sv organisation.turnover 17: Total omsättning; Omsättning totalt; Omsättning/år; Företagets omsättning; Bolagets omsättning; Omsättning senaste året; Omsättning senaste år; Senaste omsättning; Senaste årsomsättning; Årets omsättning; Omsättn; Oms; Omsättning förra året; Förra årets omsättning; Årsoms; Årsintäkter; Bruttoomsättning
- sv address.full 3: Hemadress; Bostadsadress; Kontorsadress
- sv address.street 14: Gatuadr; Gata/Nr; Gata och husnummer; Gata/Box; Gatuadress/Box; Adr 1; Adressrad; Utdelningsadress; Utdelningsadr; Utdelningsadress 1; Adress gata; Gata/Adress; Gatuadress/Postbox; Gata/Postbox
- sv address.street_2 2: Adr 2; Utdelningsadress 2
- sv address.postal_code 5: Zip; Zip-kod; Fakturapostnummer; Faktura postnr; Faktureringspostnummer
- sv address.city 13: Bostadsort; Hemort; Adressort; Ortsnamn; Postortsnamn; Stadsnamn; Postort/Stad; Stad/Postort; City; Fakturaort; Faktureringsort; Postort/Ort; Ort/Postort
- sv address.country 7: Hemland; Bosättningsland; Nation; Country; Fakturaland; Faktureringsland; Adress land
- sv money.amount 38: Affärens belopp; Affärssumma; Affärens summa; Totalt värde; Totalvärde; Totalpris; Slutsumma; Slutbelopp; Beräknat belopp; Uppskattat belopp; Uppskattad summa; Förväntat belopp; Försäljningsbelopp; Försäljningsvärde; Försäljningssumma; Säljbelopp; Säljvärde; Ordertotal; Orderns värde; Offertens värde; Offertens belopp; Avtalssumma; Avtalets värde; Kontraktets värde; Projektvärde; Projektbelopp; Köpesumma; Amount; Totalt pris; Pris totalt; Offertpris; Offererat belopp; Offererat pris; Anbudssumma; Anbudsbelopp; Anbudspris; Anbudsvärde; Totalt affärsvärde
- sv record.name 7: Säljmöjlighet; Affärsbenämning; Affärstitel; Offertnamn; Projekttitel; Projektets namn; Uppdragsnamn
- sv record.status 7: Kundens status; Säljstatus; Medlemsstatus; Leverantörsstatus; Prenumerationsstatus; Ärendestatus; Statuskod
- sv record.stage 19: Aktuell fas; Nuvarande fas; Aktuellt steg; Nuvarande steg; Stadium; Säljstadium; Affärsstadium; Steg i säljprocessen; Fas i säljprocessen; Pipelinefas; Projektfas; Affärens fas; Affärens steg; Stage; Status/Fas; Fas/Status; Steg/Status; Fas i pipeline; Steg i pipeline
- sv record.probability 12: Sannolikhet i procent; Sannolikhet att vinna; Sannolikhet vinst; Sannolikhet avslut; Sannolikhetsgrad; Vinstsannolikhet; Avslutssannolikhet; Affärssannolikhet; Chans att vinna; Chans till affär; Chans till avslut; Chans i procent
- sv record.source 21: Leadursprung; Leadets källa; Källa till lead; Källa till kontakt; Kontaktens källa; Marknadsföringskälla; Kom från; Kommer från; Kom via; Kontakt via; Hittade oss via; Var hittade du oss; Var hörde du talas om oss; Hur fick du höra om oss; Hur hörde ni talas om oss; Hur hittade ni oss; Source; Leadkanal; Källa/Kanal; Fick kontakt via; Kontakten kom via
- sv record.owner 30: Vår säljare; Vår kontakt; Vår kontaktperson; Vår referens; Vår ansvarige; Säljarens namn; Säljrepresentant; Försäljare; Ansv; Ansv säljare; Ansvarar; Ansvarig handläggare; Ansvarig hos oss; Ansvarig användare; Ansvarig medarbetare; Projektansvarig; Kundägare; Kundens säljare; Tilldelad säljare; Tilldelad person; Ägs av; Hanteras av; Handläggs av; Sköts av; Key account manager; KAM; Owner; Säljare/Ansvarig; Kontakt hos oss; Ansvarig kontakt
- sv record.owner_email 12: Ansvarig e-post; Ansvarigs mejl; Ansvarigs mail; Ägarens mejl; Ägarens mail; Ägare e-post; Säljarens mejl; Säljarens mail; Säljare e-post; Handläggarens e-post; Mejl ansvarig; Mejl säljare
- sv record.tags 5: Taggning; Sökord; Märkord; Kundtaggar; Kontakttaggar
- sv record.closed_at 58: Avslut; Avslutad; Avslutat; Avslutades; Avslutas; Avslutas den; Avslutad datum; Avslutat datum; Avslutdatum; Avslutsdag; Avslutningsdatum; Avslutningsdag; Datum för avslut; Datum avslut; Datum avslutad; Förväntat avslutdatum; Beräknat avslutdatum; Beräknat stängningsdatum; Planerat avslutsdatum; Planerat stängningsdatum; Förväntad stängning; Beräknad stängning; Planerad stängning; Stängning; Stänger; Stängs; Stängdes; Stängs den; Stängd datum; Affären stängd; Affären avslutad; Affär avslutad; Vunnen den; Vunnen datum; Datum vunnen; Signerad; Signerat; Signerad den; Signerat den; Signerat datum; Signerad datum; Undertecknat; Undertecknad; Undertecknat den; Avtal tecknat; Avtal signerat; Avtalet tecknat; Tecknat den; Försäljningsdatum; Säljdatum; Såld den; Datum såld; Close date; Förv avslut; Förv avslutsdatum; Ber avslut; Preliminärt avslut; Preliminärt avslutsdatum
- sv record.note 41: Not; Noter; Anm; Anteckn; Info; Information; Övrig info; Mer information; Mer info; Extra information; Extra info; Tilläggsinformation; Övriga upplysningar; Upplysningar; Övriga kommentarer; Övriga anteckningar; Övriga noteringar; Kundanteckningar; Kundanteckning; Minnesanteckningar; Minnesanteckning; Kommentar/Anteckning; Anteckning/Kommentar; Bra att veta; Notes; Note; Comment; Comments; Egna anteckningar; Egna noteringar; Egna kommentarer; Kommentar/Övrigt; Övrigt/Kommentar; Anteckningar/Övrigt; Kommentar intern; Övrig kommentar; Interna kommentarer; Interna noteringar; Notering intern; Egen notering; Egen kommentar
- sv record.subject 3: Ärenderubrik; Ärendemening; Överskrift
