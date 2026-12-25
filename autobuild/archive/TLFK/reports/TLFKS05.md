STATUS: DONE

`legalFormOf` (`packages/finder/src/form.ts`) and `addressKindOf` (`src/address.ts`), their two lists in `src/data`, and tests that run in happy-dom and in node. 622 lines together.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node form form.node address address.node` -> `gate ok: purity surface internal internal.node form form.node address address.node`, exit 0. What the tests hold:
  - Form: every ending of every list by loop (at the end, at the start, in the middle, glued to a word, alone, of another country, behind `T/A`); about 30 written names per country; contradiction of name and number, of name and register, of two numbers.
  - Numbers: valid, wrong check digit, personal, with a dash, twelve digits, VAT.
  - Address: every word of the list on the site's domain, on another domain and without a site; all cases the brief names.
- The numbers in the tests are made up. Their check digit is calculated in the test by a table, not by the code under test. The personal ones stand on 30 February and 32 December, so they are nobody's.
- `node tools/verify.mjs --only typecheck` -> exit 0 (`tsc --noEmit` run directly in `packages/finder`: also exit 0).
- `node tools/verify.mjs --only lint` -> exit 0 (93 warnings in the repository; biome on `packages/finder` reports none).
- `node tools/verify.mjs --only check` -> exit 0.

As the track's rules say, `pnpm verify` and `pnpm test:e2e` were not run (TLFKS14 does).

## Doubtful endings and their sources

"Read" means the text or a search summary of it was seen in this step. "Not read" means general knowledge that nobody checked here.

| Ending | Choice | Source |
|---|---|---|
| SE `HB`, `KB`, `handelsbolag`, `kommanditbolag` | legal person | Lag (1980:1102) 1 kap. 1, 2 and 4 §§, read at data.riksdagen.se: a registered handelsbolag can acquire rights and take on obligations; a kommanditbolag is a handelsbolag |
| SE `ek. för.`, `brf`, `stiftelse` | legal person | not read (lag 2018:672, bostadsrättslagen 1991:614, stiftelselagen 1994:1220) |
| SE `ideell förening` | no vote | no register makes it one; left out in doubt |
| FI `ry`, `rf` | legal person | Yhdistyslaki 503/1989 6 §, search summary read: a registered association can acquire rights |
| FI `osuuskunta`, `säätiö` | legal person | not read (421/2013, 487/2015) |
| FI `Ky`, `avoin yhtiö` | no vote | probably legal persons, but the text of 389/1988 could not be read; left out in doubt |
| NO `ANS`, `DA`, `KS`, `NUF` | no vote | the brief gives their register codes no vote; the name follows it |
| FR `SNC`, `SCP`, `SCI`, `SCEA`, `GAEC`, `EARL`, `SCA`, `SCS`, `SCM` | legal person | Code civil art. 1842, search summary read (the Legifrance page shown was the version up to July 2024): registered partnerships and companies have legal personality |
| FR `GIE` | legal person | Code de commerce L251-4, as cited by the registry of the Paris commercial court (search summary read) |
| FR `association` | no vote | only a declared one is a legal person; the name does not say it |
| GB `LLP` | legal person | Limited Liability Partnerships Act 2000 s. 1(2), read: "a body corporate (with legal personality separate from that of its members)" |
| GB `LP`, `Limited Partnership`, `Partneriaeth Cyfyngedig`, `& Partners`, `& Co` | no vote | finding of TLFKS06 (an unincorporated body is an "individual"); Limited Partnerships Act 1907 s. 8B, read: a limited partnership's name ends with one of the first three. Bare `Cyfyngedig` is therefore not on the list, only `Cyf` |
| IE `LLP` | no vote | Law Society Gazette (search summary read): the authorisation creates no new legal entity |
| US `LLP`, `LP` | no vote | differs from state to state; not read. No effect: the law table allows all three forms there |
| CA `LLP`, `SENC`, `SENCRL` | no vote | a law firm's guide (search summary read): Québec partnerships have no legal personality of their own. `à responsabilité limitée` is guarded, since its last word is also the ending `limitée` |

Sources read: [SFS 1980:1102](https://data.riksdagen.se/dokument/sfs-1980-1102.text), [LLP Act 2000 s. 1](https://www.legislation.gov.uk/ukpga/2000/12/section/1), [LP Act 1907 s. 8B](https://www.legislation.gov.uk/ukpga/Edw7/7/24/section/8B). Search results: [Finnish Associations Act](https://prh.fi/en/companiesandorganisations/yhdistysrekisteri/act.html), [Code civil](https://www.legifrance.gouv.fr/codes/id/LEGIARTI000038799289/2019-07-21), [registry of Paris](https://greffe-tc-paris.fr/procedure_sheet_download/personnessoumisesimmat), [Law Society Gazette](https://www.lawsociety.ie/gazette/in-depth/limited-liability-partnerships-insight/), [Fasken](https://www.fasken.com/-/media/c6895b211c174c7fa167afa3b979decf.pdf).

## For the reviewer

- Two endings side by side: only the outer one stands "at the end", so `X AB Enskild firma` is a sole trader and `X ENK AS` a legal person, as the brief's rule reads. Eight test names of the first draft expected `unknown` for such names; those expectations went beyond the brief and were replaced by names with one ending at each edge (`Enskild firma X AB`), which do give `unknown`.
- A twelve-digit number that begins with `19` or `20` and has a third digit of 2 or higher counts as a legal person, as the brief says, although `19` and `20` are centuries of birth.

Existing code: one npm search (`organisationsnummer`, `se-org-no`, `se-ssn` and others, MIT). None used: Q39.101 and `test/purity.test.ts` allow only `tldts` and `libphonenumber-js` in this package. No file was copied.

Deviations:
- `Co` is on no list, although the brief names it among the words that count only at the end: `Smith & Co` is mostly a partnership or a sole trader, so it proves nothing. `Co., Ltd.` counts by its `Ltd`.
- `LLP` counts in GB only (see the table).
- In IE, GB, US and CA all endings of legal persons count only at the end of the name, not at the start.
- A name with `T/A` or `trading as` gives no vote even when an ending follows it.

Skipped: none.

Decisions:
- TLFKS05: in IE, GB, US and CA an ending counts only at the end of the name: the law puts it there, and `Limited`, `Corporation` or `PLC` in front are ordinary words or initials (`Limited Edition Prints`). The same for `HB`, `KB` in Sweden and `AS`, `ASA`, `SA`, `BA` in Norway.
- TLFKS05: no vote for a partnership or word that proves no legal person: `Co`, `& Partners`, `LP`, `Limited Partnership`, `Partneriaeth Cyfyngedig` (GB), `LLP` in IE, US and CA (in GB it is a body corporate), `Ky` and `Avoin yhtiö` (FI), `ANS`, `DA`, `KS`, `NUF` (NO), `SENC` and `SENCRL` (Québec), associations that are not registered. Swedish `HB` and `KB` and French registered partnerships are legal persons by statute and count.
- TLFKS05: a name with `T/A`, `trading as` (IE, GB, US, CA), `DBA`, `doing business as` (US, CA), `O/A`, `operating as` (CA) gives no vote at all, also when an ending follows: what stands behind is a trade name. In Norway `Nordic Trading AS` stays a legal person.
- TLFKS05: words of a name are parted at spaces, commas and brackets only, so `firma.as` and `Tre-As` have no ending. Letters with dots are read as an ending from three letters on; of two letters only the spellings on the list (`A/S`, `A.S.`, `S.A.`, `r.y.`, `E.I.`), since `A.B. Berg` has a person's initials.
- TLFKS05: the lists of general addresses of all languages count in every country; words that could be a person or a closed function (`moi`, `sav`, `admin`, `team`, `direction`, `firma`) are left out. An address on a subdomain of the site is general, as `sameOwnDomain` has it.
