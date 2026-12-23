STATUS: DONE

# TLFKS06: the sources of the law read again; the law table

All 12 open rows are **kept**, each on at least one official page opened on 23 December 2026. None closed, none opened, no form added. This is reading, not legal advice.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node law law.node`: exit 0, `gate ok: purity surface internal internal.node law law.node` (run on top of TLFKS01b, commit e8dd1cae5; before that step was in this tree the two `internal` files were missing and the gate failed).
   Tested in `test/law-run.ts`: no row twice; exactly the 27 rows of the design; an open row only among the 12 and with no other form; an `official` source with https page, section and real day; complete duties. The rule refuses made-up tables (only `copy`, only `search`, no source, http, no section, 30 February, a form more, a duty less, a row twice). A wrong JSON throws at import (13 cases). A closed row wins in either order.
2. The 12 rows: the table below.
3. Run again on top of TLFKS01b: `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0 (warnings and infos only). `--only check`: exit 0 (`check ok`, `selftest ok: 203 fixtures of 37 checks`).

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.

## The 12 rows

All read on 2026-12-23 with `curl` and searched in the downloaded text; each sentence was compared with the download by a script. Full addresses are in `packages/finder/src/data/law.json`.

| Row | Page, section | The sentence | Result |
| --- | --- | --- | --- |
| SE e-mail | riksdagen.se, Marknadsföringslag (2008:486), 19 § first paragraph, 20 § | "En näringsidkare får vid marknadsföring till en fysisk person använda elektronisk post […] bara om den fysiska personen har samtyckt till det på förhand." 20 § (the message must hold an address to say stop to): "Detta gäller även vid marknadsföring till en juridisk person." | kept |
| FI e-mail | finlex.fi, 917/2014, 202 §; tietosuoja.fi, "Saako yrityksessä työskentelevälle henkilölle lähettää sähköistä suoramarkkinointia?" | "Suoramarkkinointia yhteisölle saa harjoittaa, jollei tämä ole sitä nimenomaisesti kieltänyt." Authority: "Vastaanottajan suostumusta ei tarvita, kun sähköistä suoramarkkinointia kohdistetaan yhteisölle (esimerkiksi yrityksen yleiseen sähköpostiosoitteeseen)." | kept |
| NO e-mail | forbrukertilsynet.no, guide on e-mail and SMS (updated 8 May 2026), point 2.4; lovdata.no, markedsføringsloven § 15 | "Det er imidlertid tillatt å sende markedsføring til e-postadresser som ikke tilhører en bestemt fysisk person, f.eks. post@firmaX.no." | kept |
| FR e-mail | cnil.fr, prospection par courrier électronique (10 June 2026), "Pour les professionnels (B to B)" | "Rappel : Les adresses génériques de type info[@]nomsociete.fr […], qui concernent de personnes morales, ne sont pas soumises aux principes rappelés ci-dessus." | kept |
| IE e-mail | irishstatutebook.ie, S.I. 336/2011, Regulation 13(1), (4), (10)(c); its table of amendments (updated to 14 December 2026) | 13(4): "A person shall not […] send an unsolicited communication for the purpose of direct marketing by means of electronic mail, to a subscriber or user other than a natural person, where the subscriber or user has notified the person that the subscriber or user does not consent to the receipt of such a communication." | kept |
| GB e-mail | legislation.gov.uk, S.I. 2003/2426, regulations 22(1), 2(1), 23(b) | 22(1): "This regulation applies to the transmission of unsolicited communications by means of electronic mail to individual subscribers." 2(1): "'individual' means a living individual and includes an unincorporated body of such individuals" | kept |
| US e-mail | govinfo.gov, 15 U.S.C. 7704(a)(3) to (5), 2024 edition; 16 CFR 316.2(p), 316.5, 1 January 2026 | (a)(4)(A): "If a recipient makes a request using a mechanism provided pursuant to paragraph (3) not to receive some or any commercial electronic mail messages from such sender, then it is unlawful […]". (a)(5)(A) asks for "clear and conspicuous identification that the message is an advertisement or solicitation" and "a valid physical postal address of the sender". | kept, three forms |
| CA e-mail | ised-isde.canada.ca, "Getting consent to send email"; parl.ca, S.C. 2010 c. 23, 6(2), 10(9)(b), 11, 13, as assented to | "If you're relying on implied consent through an electronic address that was conspicuously published, ensure that it was not accompanied by an indication that the person does not wish to receive unsolicited commercial electronic messages and that your messages are relevant to their business, role, functions or duties" | kept, three forms |
| SE calls | riksdagen.se, 21 §, 19 § first paragraph | "En näringsidkare får använda andra metoder för individuell kommunikation på distans än sådana som avses i 19 §, om inte den fysiska personen tydligt motsatt sig att metoden används." | kept |
| FI calls | finlex.fi, 202 § 1 mom.; tietosuoja.fi, "Saako potentiaaliseen asiakkaaseen kohdistaa suoramarkkinointia?" | 202 § as above. Authority: "Jos kyseessä on niin sanottu perinteinen suoramarkkinointi, eli suoramarkkinointi puhelimitse tai kirjeellä, ei vastaanottajan suostumusta vaadita." | kept |
| NO calls | forbrukertilsynet.no, guide on telephone sales (updated 16 September 2026), point 3.2; lovdata.no, §§ 12 and 15 second paragraph | "Markedsrådet har vurdert at det er tillatt å ringe kontaktpersoner for foretak for å tilby produkter som kan være relevante for foretaket" | kept |
| FR calls | cnil.fr, prospection par téléphone (10 June 2026, speaks of the rules since 11 August 2026), "Vers les professionnels (B to B)" | "Les professionnels disposent quant à eux de la possibilité de s'y opposer. Dans les deux cas, une information doit leur être délivrée." | kept |

How directly the sentence speaks: Finland, Norway, France and Canada say it outright. Sweden, the United Kingdom, Ireland and the United States allow by what they do not forbid: the consent rule covers natural persons (or, in the US, there is none). Sweden's calls are the thinnest: 21 § speaks of natural persons only and no sentence names businesses. For the lawyer.

Closed rows with an official source, same day: AT e-mail and calls (ris.bka.gv.at, TKG 2021 § 174), ES (boe.es, Ley 34/2002 art. 21.1), IT (garanteprivacy.it, Linee guida 4 July 2013, 2.5), GB calls (regulation 21(1)(b)), IE calls (Regulation 13(5), (6)), US calls (47 CFR 64.1200(a)(1), 2025). No source: BE, NL, DK, DE, PL, calls CA.

Pages tried and not read: ecfr.gov (asks for proof of a human reader; govinfo.gov read instead), uscode.house.gov (404), opendata.finlex.fi (404), gesetze-im-internet.de and wetten.overheid.nl (no connection), isap.sejm.gov.pl (403), retsinformation.dk and economie.fgov.be (no text without a browser), acm.nl (404). The hosts the brief lists as refusing were not tried.

## Differs from the design:

No difference closes a row.

1. **Recognisable as marketing, also outside the US.** The design has `is_advertising` for the US only. Sweden 9 §: "All marknadsföring ska utformas och presenteras så att det tydligt framgår att det är fråga om marknadsföring." Finland 203 §: a message "on voitava sitä vastaanotettaessa selvästi ja yksiselitteisesti tunnistaa markkinoinniksi". Norway, e-handelsloven § 9 (lovdata.no/dokument/NL/lov/2003-05-23-35): "Sendes uanmodet markedsføring ved hjelp av elektronisk post, skal det fremgå at meldingene inneholder markedsføring idet meldingene mottas." The brief fixes the duties, so the table is unchanged; **TLFKS13 should make the fixed part say it in these countries.**
2. **Canada.** The law's text is now read, as passed in 2010 (the consolidated act is refused). 10(9)(b) wants that the recipient "has conspicuously published, or has caused to be conspicuously published" the address: an address known only from the catalogue is not enough. 13: whoever claims consent "has the onus of proving it". The letter names the sender and on whose behalf, "a current mailing address and either a phone number, email or website address"; the stop address works for 60 days and a stop takes effect within 10 business days.
3. **United States.** The stop address works for 30 days, a stop takes effect within 10 business days. 7704(b)(1)(A)(i) makes an unlawful letter worse when the address was collected automatically from a site with a notice that it does not pass addresses on: such a notice should count as `siteSaysNo`.
4. **Norway.** The authority finds a breach whenever the address in fact belongs to a person: "I slike tilfeller vil det bli konstatert brudd på regelverket dersom det er sendt reklame til adresser som rent faktisk tilhører fysiske personer." An address in doubt must count as personal. Anyone may object to calls directly with the caller (§ 12 second paragraph). The act was last changed on 1 July 2026.
5. **France.** Calls to consumers need consent since 11 August 2026; to businesses they do not. For persons at a business the offer must concern their work ("lorsque l'objet de la sollicitation est en rapport avec la profession de la personne démarchée").
6. **United Kingdom.** Regulations 2 and 22 were changed on 5 February 2026, regulation 2 again on 30 September 2026; the rule for businesses is the same. "Individual" includes an unincorporated body, so an ordinary partnership is not a `legal_person`, except "a partnership in Scotland" (for TLFKS05).
7. **Ireland.** The official table of amendments lists only Regulation 2 as amended, so Regulation 13 stands as made. This answers part of question 3 of 6.4.
8. **Finland.** Telephone marketing of mobile subscriptions to consumers (201 §) and of gambling to anyone (Rahapelilaki 10/2026, 54 §: "Puhelimitse tehty suoramarkkinointi on kielletty.") is forbidden: a matter for the refused trades, not for this table.

## Decisions:

(Also in `docs/DECISIONS.md` under `## Final build, track TLFK`.)

- TLFKS06: all 12 open rows of the design are kept in `packages/finder/src/data/law.json`; each stands on an official page opened on 23 December 2026. No row was opened and none closed.
- TLFKS06: a closed row has no legal form (`forms: []`), so turning `open` alone opens it for nobody, and a source only where an official page was opened (AT, ES, IT; calls US, GB, IE, AT); BE, NL, DK, DE, PL and calls CA have none.
- TLFKS06: every row, calls and closed ones included, carries the four duties of Q39.107, the US rows also `is_advertising`. The laws of Sweden (9 §), Finland (203 §) and Norway (e-handelsloven § 9) also ask that a letter is recognisable as marketing; the table stays as the design has it, and the fixed part of the letter (TLFKS13) and the lawyer (39-1) have to cover it.
- TLFKS06: ecfr.gov answered with a request to prove a human reader, so the federal rules were read at govinfo.gov (edition of 1 January 2026); the consolidated Canadian act was refused (403), so its text was read at parl.ca as assented to in 2010, beside the government's present guidance.

## Other

- `docs/HUMAN_TODO.md`: section `## Lead finding (part 39)` with item 39-1.
- Existing code: no search. The table and its check are specific to this product, and `src` may import no schema library. No file copied.

Deviations: in the last decision line "was refused (403)" is the brief's own finding of 23 December 2026; laws-lois.justice.gc.ca was not asked again here. Code, data and tests: 745 lines.

Skipped: none.
