// Where the law wants a visitor to be asked before a website stores or reads anything on the device
// that is not strictly necessary (track TWS3; autobuild/SPEC.md Q45.313; orders 983 and 1272 of the
// owner). Only a country in `NOT_ASKED` is free; every other one asks, also one that is in no list,
// an unknown one and none. A country comes into `NOT_ASKED` only with a named law whose text was read.

export interface LawLine {
  /** The full name of the law, with the article. */
  law: string;
  /** Its official address. */
  source: string;
  /** The day the text at `source` was read; null: it was not, and `note` says why. */
  read: string | null;
  note?: string;
}

const EU: LawLine = Object.freeze({
  law: 'Directive 2002/58/EC of the European Parliament and of the Council of 12 July 2002 concerning the processing of personal data and the protection of privacy in the electronic communications sector (Directive on privacy and electronic communications), art. 5(3), as amended by Directive 2009/136/EC',
  source: 'https://eur-lex.europa.eu/eli/dir/2002/58/2009-12-19',
  read: '2026-12-31',
  note: 'Read in the consolidated text of 19 December 2009: "has given his or her consent". The text of 2002 had only a right to refuse. Each state has a law of its own to carry it out; those were not read.',
});

/** The directive reached the EEA Agreement in the words of 2002, so the state's own law counts. */
const EEA =
  'Directive 2002/58/EC is part of the EEA Agreement (Joint Committee Decision 80/2003) in its words of 2002, a right to refuse; the amendment to consent, Directive 2009/136/EC, is not (https://www.efta.int/eea-lex/32009l0136, read 31 December 2026).';

/** The states of the EU, then its outermost regions that have a code of their own. */
const EU_CODES = [
  'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK',
  'GF GP MF MQ RE YT',
].flatMap((codes) => codes.split(' '));

/**
 * The countries that ask, with the law that wants it. For people: no decision reads this list, and
 * a country that is missing here asks all the same.
 */
export const ASKS: Readonly<Record<string, LawLine>> = Object.freeze({
  ...Object.fromEntries(EU_CODES.map((code) => [code, EU])),
  CH: Object.freeze({
    law: 'Telecommunications Act of 30 April 1997 (TCA, SR 784.10), art. 45c, with the Guidelines of the Federal Data Protection and Information Commissioner on data processing using cookies and similar technologies, version 1.1 of 6 October 2025',
    source:
      'https://www.edoeb.admin.ch/dam/en/sd-web/brLL9rM3ny9d/Leitfaden%20des%20ED%C3%96B%20betreffend%20Datenbearbeitungen%20mittels%20Cookies%20und%20%C3%A4hnlichen%20Technologien%20V.%201.1%20vom%2006.10.2025_EN.pdf',
    read: '2026-12-31',
    note: 'The guidelines were read, the act was not (its official page gave no text to an automatic reader). They want information and a right to refuse, and consent only where the interests of the visitor weigh more (sections 2.1, 3.6 and 3.12). That the question is asked is stricter than that, and chosen so.',
  }),
  GB: Object.freeze({
    law: 'The Privacy and Electronic Communications (EC Directive) Regulations 2003 (S.I. 2003/2426), regulation 6',
    source: 'https://www.legislation.gov.uk/uksi/2003/2426/regulation/6',
    read: null,
    note: 'The official address gave no text to an automatic reader on 31 December 2026 (503). Whether later exceptions free statistics was therefore not looked at.',
  }),
  IS: Object.freeze({
    law: 'Electronic Communications Act No. 70/2022 (lög um fjarskipti)',
    source: 'https://www.althingi.is/lagas/nuna/2022070.html',
    read: null,
    note: `The official address gave no text to an automatic reader on 31 December 2026 (403), so the article is not named. ${EEA}`,
  }),
  LI: Object.freeze({
    law: 'Act of 5 April 2023 on electronic communications (Kommunikationsgesetz, KomG, LGBl. 2023 No. 216), art. 61(4)',
    source: 'https://www.gesetze.li/konso/pdf/2023216000?version=1',
    read: '2026-12-31',
    note: `Read in the version of 1 February 2025: "nur zulässig, wenn der Nutzer auf der Grundlage von klaren und umfassenden Informationen eingewilligt hat". ${EEA}`,
  }),
  NO: Object.freeze({
    law: 'Act of 13 December 2024 No. 76 on electronic communications (ekomloven), section 3-15',
    source: 'https://lovdata.no/dokument/NL/lov/2024-12-13-76',
    read: '2026-12-31',
    note: `Information and a consent as the GDPR defines it. ${EEA}`,
  }),
});

/** The only list that frees, by ISO 3166-1 alpha-2. Territories with a code of their own ask. */
export const NOT_ASKED: Readonly<Record<string, LawLine>> = Object.freeze({
  US: Object.freeze({
    law: 'California Consumer Privacy Act of 2018, California Civil Code, sections 1798.120 and 1798.135',
    source: 'https://cppa.ca.gov/regulations/pdf/ccpa_statute.pdf',
    read: '2026-12-31',
    note: "Read in the copy of the California Privacy Protection Agency, effective 1 January 2025: a right to opt out of the sale and sharing of personal information, which a signal of the browser may exercise, and no consent beforehand from an adult. It stands for the laws of the states; those of the others were not read one by one. That no federal law asks before a website's own cookie is our understanding, not a sentence that was read. Consent beforehand is wanted for children (section 1798.120(c), below 16 years, for sale and sharing; federal rules below 13) and in some states for data on health: such a website needs the question everywhere, which is not built (docs/HUMAN_TODO.md 12.TWS3-1).",
  }),
});

/** Whether a visitor from `country` is asked: always, but for an own key of `NOT_ASKED`. */
export function asksIn(country: string | null): boolean {
  return country === null || !Object.hasOwn(NOT_ASKED, country);
}
