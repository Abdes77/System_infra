// Facts about people (TWS11S07b, Q45.1110): what is refused and why, and, as many cases, what a
// business of any trade must be able to say. People and firms are made up. Personal numbers are made
// here: Sweden with the serial 238 of the test numbers Skatteverket publishes, Denmark and Norway
// with serials that mean a birth before 1900, Finland with 900 to 999 (given for a time only), the
// United States with 987-65-4320 to 4329, which were never given to anybody.
import { describe, expect, it } from 'vitest';
import type { ExtractedFact } from '../../src/index.ts';
import { KNOWLEDGE_CATEGORIES, personalFact, withoutPersonal } from '../../src/index.ts';

type From = 'website' | 'public' | 'file';

/** The reason for a fact with this content; the quote is of the same page and says nothing more. */
const reason = (category: string, content: string, from: From = 'website') =>
  personalFact({ category, title: 'About us', content, quote: 'We are here for you.' }, from);

/** The Luhn digit after nine digits. */
function luhn(nine: string): string {
  const sum = [...nine]
    .map((d, i) => String(Number(d) * (i % 2 === 0 ? 2 : 1)))
    .join('')
    .split('')
    .reduce((total, d) => total + Number(d), 0);
  return String((10 - (sum % 10)) % 10);
}
const se = (yymmdd: string, serial = '238') => yymmdd + serial + luhn(yymmdd + serial);
const SE = se('850317');
const YMD = SE.slice(0, 6);
const FOUR = SE.slice(6);
const wrong = (text: string) => text.slice(0, -1) + ((Number(text.at(-1)) + 1) % 10);

const mod11 = (digits: string, weights: number[]) =>
  (11 - (weights.reduce((sum, w, i) => sum + w * Number(digits[i]), 0) % 11)) % 11;
function no(ddmmyy: string): string {
  for (let serial = 500; serial < 750; serial++) {
    const nine = ddmmyy + serial;
    const first = mod11(nine, [3, 7, 6, 1, 8, 9, 4, 5, 2]);
    const second = mod11(nine + first, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
    if (first < 10 && second < 10) return `${nine}${first}${second}`;
  }
  throw new Error('no serial');
}
const NO = no('170385');
const fi = (ddmmyy: string, sign: string, serial = '917') =>
  ddmmyy + sign + serial + '0123456789ABCDEFHJKLMNPRSTUVWXY'[Number(ddmmyy + serial) % 31];
const FI = fi('170385', '-');

describe('personal_number', () => {
  it.each([
    ['ten digits with a dash', `Ägare: Anna Berg, ${YMD}-${FOUR}.`],
    ['ten digits alone', `Innehavare ${SE}`],
    ['a blank', `Innehavare ${YMD} ${FOUR}`],
    ['blanks around the dash', `Innehavare ${YMD} - ${FOUR}`],
    ['a long dash and a no-break space', `Innehavare ${YMD}\u2013\u00a0${FOUR}`],
    ['a plus, over a hundred years', `Grundare ${YMD}+${FOUR}`],
    ['the century', `Innehavare 19${SE}`],
    ['the century and a dash', `Innehavare 19${YMD}-${FOUR}`],
    ['the century and blanks', `Innehavare 1985 03 17 ${FOUR}`],
    ['the date in parts', `Innehavare 85-03-17-${FOUR}`],
    ['the date in parts, a blank before the last four', `Innehavare 85 03 17 ${FOUR}`],
    [
      'full-width digits',
      `Innehavare ${SE.replace(/\d/g, (d) => String.fromCharCode(0xff10 + Number(d)))}`,
    ],
    ['Arabic digits', `المالك ${SE.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)))}`],
    ['the VAT number of a sole trader', `Momsnummer SE${SE}01`],
    ['that VAT number without its prefix', `Moms ${YMD}-${FOUR} 01`],
    ['a coordination number', `Innehavare ${se('850377')}`],
    ['a label over a leading 0', `Personnummer ${se('050317')}`],
    ['a label behind it', `${se('050317')} (personnummer)`],
    ['a label some words ahead', `Personnummer för Anna Berg: ${se('050317')}`],
    ['a number right behind another one', `Kund 123456 ${YMD}-${FOUR}`],
    ['a telephone number behind it', `Personnummer ${se('050317')} 08-465 004 00`],
    ['the end of a sentence', `Innehavaren har ${YMD}-${FOUR}. Välkommen!`],
    ['Denmark', 'Indehaver 170385-6341'],
    ['Denmark with a blank', 'Indehaver 170385 6341'],
    ['Denmark in parts', 'Indehaver 17 03 85-6341'],
    ['Denmark alone, with its label', 'CPR-nr. 1703856341'],
    ['Norway', `Innehaver ${NO}`],
    ['Norway with a blank', `Innehaver ${NO.slice(0, 6)} ${NO.slice(6)}`],
    ['Norway in groups', `Innehaver ${NO.slice(0, 6)} ${NO.slice(6, 9)} ${NO.slice(9)}`],
    ['Finland', `Omistaja ${FI}`],
    ['Finland in small letters', `Omistaja ${fi('170305', 'A').toLowerCase()}`],
    ['a point before the last four', `Innehavare ${YMD}.${FOUR}`],
    ['a slash before the last four', `Innehavare ${YMD}/${FOUR}`],
    ['points between all parts', `Innehavare 85.03.17.${FOUR}`],
    ['the century and a point', `Innehavare 19${YMD}.${FOUR}`],
    ['a line end behind the dash', `Innehavare ${YMD}-\n${FOUR}`],
    ['a line end before the dash', `Innehavare ${YMD}\n-${FOUR}`],
    ['a line end for the dash', `Innehavare ${YMD}\n${FOUR}`],
    ['a label with a colon on the line above', `PERSONNUMMER:\n${se('050317')}`],
    ['the short label, a leading 0', `Pnr ${se('050317')}`],
    ['the short label with its point', `Pnr.: ${se('050317')}`],
    ['the United States with points', 'SSN 987.65.4321'],
    ['the United States, points and the label behind', '987.65.4321 (SSN)'],
    ['the United States with its label', 'Owner Anna Berg, SSN 987-65-4321'],
    ['the United States, longer label', 'Social security number: 987 65 4321'],
    ['the United States, label behind', '987-65-4321 (SSN)'],
  ])('refuses %s', (_, content) => {
    expect(reason('other', content)).toBe('personal_number');
    expect(reason('licenses', content, 'file')).toBe('personal_number');
  });

  it('looks into the title and the quote too', () => {
    const fact = { category: 'other', title: 'Owner', content: 'The owner.', quote: 'The owner.' };
    const number = `${YMD}-${FOUR}`;
    expect(personalFact(fact, 'website')).toBeNull();
    expect(personalFact({ ...fact, title: number }, 'website')).toBe('personal_number');
    expect(personalFact({ ...fact, quote: `Owner ${number}` }, 'website')).toBe('personal_number');
  });

  it.each([
    ['a wrong check digit', `Ordernummer ${wrong(SE)}`],
    [
      "the business's own register number",
      `Org.nr ${se('556012', '345').replace(/(.{6})/, '$1-')}`,
    ],
    ["the business's own VAT number", `VAT SE${se('556012', '345')}01`],
    ['a longer number around it', `Certifikat 77${SE}42`],
    ['a longer number around a Norwegian one', `Order 9${NO}`],
    ['a letter and digits around a Finnish one', `Artikel X${FI}7`],
    ['an account number', 'IBAN SE45 5000 0000 0583 9825 7466'],
    ['its telephone number', `Ring oss på ${SE}`],
    ['a Swedish mobile number with a right Luhn digit', `Vi svarar på ${se('070174', '060')}`],
    ['a telephone number in groups', 'Reach us at 210-285-5555 or 0310-12 34 56.'],
    ['the plus of a country', `+${SE}`],
    ['a day with a time', 'Julafton 24.12.26 1000–1400 har vi öppet.'],
    ['a day with hours, written together', 'Vi har öppet 241226 1000-1400.'],
    ['ten digits like a Danish date', 'Artikelnummer 1703856341'],
    ['a telephone number beside CPR training', 'CPR training: call 2102855555'],
    ['nine digits without the label', 'Permit 987-65-4321'],
    ['an American telephone number beside CPR training', 'CPR training 210-310-5555'],
    ['the same with points and with blanks', 'CPR 210.310.5555 or CPR 210 310 5555'],
    ['a Danish number of a place of work', 'P-nr. 1003425657, Pnr. 1003425657'],
    ['a number of goods that starts like a Danish date', 'Art.nr 120512-1001, part no 241205-3300'],
    ['an order number of that form', 'Order number: 100120 1234'],
    [
      'a permit and a serial number of that form',
      'Permit no. 120512-1001, serienummer 120512-1001',
    ],
    ['two numbers below each other in a table', '120512\n1001'],
    ['a Danish date and a number with points', 'Version 170385.6341'],
    ['a time behind a day with points', 'Julafton 24.12.26.1000 öppnar vi.'],
    ['a telephone word with a colon on the line above', `Telefon:\n${SE}`],
    ['prices and years', 'Since 1998 over 10 000 roofs, from 149,00 to 1 200,50.'],
  ])('keeps %s', (_, content) => expect(reason('other', content)).toBeNull());
});

describe('team_elsewhere', () => {
  const founder = 'Anna Berg founded the firm in 1998 and is its managing director.';
  it('takes people from the own website or an own file, never from a public page', () => {
    expect(reason('team', founder, 'public')).toBe('team_elsewhere');
    expect(reason('team', founder, 'website')).toBeNull();
    expect(reason('team', founder, 'file')).toBeNull();
  });
  it('keeps what a public page says of the business', () => {
    expect(reason('reviews', 'Rated 4.8 of 5 by 120 customers.', 'public')).toBeNull();
  });
});

describe('private_details', () => {
  it.each([
    ['a mail address with a name', 'Anna Berg, owner, anna.berg@summit.example'],
    ['a first name at a mail service', 'Write to Anna at anna1985@mail.example.com.'],
    ['a mail address hidden from programs', 'Anna Berg: anna (at) summit.example'],
    ['a mail address with its point hidden too', 'anna.berg [at] summit [dot] example'],
    ['a role behind a name', 'anna.sales@summit.example'],
    ['a Swedish mobile number', 'Anna Berg, 070-174 06 05'],
    ['a number without blanks', 'Anna Berg 0701740605'],
    ['a number right behind a colon', 'Anna Berg:0701740605'],
    ['a number with its country', 'Anna Berg, +46 70 174 06 05'],
    ['a British number', 'Anna Berg, (020) 7946 0018'],
    ['an American number', 'Anna Berg, (303) 555-0142'],
    ['an American number with a 1', 'Anna Berg, 1-303-555-0142'],
    ['a number right behind the hours', 'Anna Berg 08.00-17.00 070-174 06 05'],
    ['an American number right behind the hours', 'Anna Berg 08.00-17.00 303-555-0142'],
    ['a number behind two pairs of hours', 'Anna 08.00-12.00 13.00-17.00 08-465 004 00'],
    ['a Danish number', 'Anna Berg, 12 34 56 78'],
    ['a local number behind its word', 'Ring Anna: 465 004 00'],
    ['a Swedish address', 'Anna Berg bor på Storgatan 5, 123 45 Lund.'],
    ['a street with no known ending', 'Anna Berg, Norra Hamnen 5, 123 45 Lund'],
    ['a street and a postal code apart', 'Anna Berg, Storgatan 5, 2 tr, 12345 Lund'],
    ['an American address', 'Anna Berg lives at 12 Harbour Road, Springfield, IL 62701.'],
    ['a British address', 'Anna Berg, 12 Harbour Road, London SW1A 1AA'],
    ['an Irish address', 'Anna Berg, 12 Harbour Street, Dublin 2, D02 X285'],
    ['an Australian address', 'Anna Berg, 5 Harbour Street, Bondi NSW 2026'],
    ['a Danish address', 'Anna Berg, Havnegade 5, 2100 København'],
  ])('refuses %s in a fact of the team', (_, content) => {
    expect(reason('team', content)).toBe('private_details');
    // The same of the business itself is its address and telephone. Until 25 December 2026 this
    // line said so of the person too; the ruling of that day (TWS11-S07b-9) refuses her details in
    // every category, but for the three texts that name nobody by their form.
    const business = content.replace(
      /^Anna Berg|Anna$|(?<= )Anna(?=[: ])|^Anna(?= )/,
      'Summit Roofing',
    );
    if (!/anna[.\d]/.test(content)) expect(reason('other', business)).toBeNull();
    const isFound = !/^(?:Anna 08\.00|anna\.sales|Ring Anna:)/.test(content);
    expect(reason('other', content)).toBe(isFound ? 'private_details' : null);
  });

  it.each([
    ['a founder with her role', 'Anna Berg founded the firm in 1998 and is its managing director.'],
    ['grundaren och hennes roll', 'Anna Berg är grundare och vd. Erik Lund är platschef.'],
    ['a role address', 'The team answers at info@summit.example.'],
    ['a role address with a place', 'Teamet svarar på bokning.lund@summit.example.'],
    ['the address of the business name', 'Ask the team: summit@summit.example'],
    ['years', 'Led by Anna Berg 2005-2020, now by Erik Lund.'],
    ['hours', 'Teamet är på plats 08.00-17.00, lördag 0900-1300.'],
    ['a date', 'Anna Berg joined 01.02.2024 and Erik Lund 03/2025 - 04/2026.'],
    ['numbers of work done', 'Our 12 roofers have laid 1 200 000 square feet in 28 years.'],
    [
      "the business's own number",
      `Teamet driver Summit AB, org.nr ${se('556012', '345').replace(/(.{6})/, '$1-')}.`,
    ],
    ['a licence number', 'Our team is licensed, licence no 0801234567.'],
    ['a street without a postal code', 'Our crew works from Storgatan 5 in Lund.'],
    ['a town with its postal code', 'Our crew of 12 serves Denver, CO 80202.'],
  ])('keeps %s', (_, content) => expect(reason('team', content)).toBeNull());
});

describe('sensitive', () => {
  it.each([
    ['health', 'Anna Berg is on sick leave until May.'],
    ['health', 'Anna Berg has diabetes.'],
    ['hälsa', 'Anna Berg är sjukskriven.'],
    ['hälsa', 'Erik Lund har haft cancer.'],
    ['hälsa', 'Erik Lund fick en stroke 2019.'],
    ['health after work', 'Anna Berg helps our customers and has epilepsy.'],
    ['health beside work', 'Erik Lund worked for years with depression.'],
    ['treatment of the person', 'Anna Berg is undergoing cancer treatment.'],
    ['health, the abbreviation', 'Erik Lund lives with AIDS.'],
    ['hälsa, the abbreviation', 'Anna Berg har MS.'],
    ['health, told as her own', 'Anna Berg speaks of her own experience of depression.'],
    ['faith', 'Erik Lund is a devout Christian.'],
    ['faith', 'Anna Berg is Muslim.'],
    ['tro', 'Anna Berg är troende och Erik Lund är katolik.'],
    ['tro', 'Erik Lund är kristen.'],
    ['politics', 'Erik Lund is a Republican.'],
    ['politik', 'Anna Berg är politiskt aktiv.'],
    ['union', 'Anna Berg is active in the union.'],
    ['fack', 'Erik Lund är med i facket.'],
    ['sexual life', 'Anna Berg is lesbian.'],
    ['sexuell läggning', 'Erik Lund är homosexuell.'],
    ['sexual life, a word that is a name too', 'Erik Lund is gay.'],
    ['crime', 'Erik Lund was convicted of theft in 2011.'],
    ['brott', 'Erik Lund dömdes 2011.'],
    ['a treatment of her own', 'Erik Lund was treated for cancer in 2019.'],
    ['a treatment under way', 'Erik Lund is being treated for depression.'],
    ['a condition, not a field', 'Anna Berg works with a disability.'],
    ['a condition with a word before it', 'Erik Lund arbetar med en kronisk sjukdom.'],
    ['health, lived', 'Anna Berg has lived experience of depression.'],
    ['the family', 'Anna Berg has two children with autism.'],
    ['the family', 'Anna Berg runs the shop, and her children are autistic.'],
    ['familjen', 'Erik Lund har två barn med autism och epilepsi.'],
    ['one of many', 'Anna Berg is one of many people with diabetes.'],
    ['a party he supports', 'Erik Lund supports the Democratic Party.'],
    ['a party he works for', 'Erik Lund works for the Republican Party.'],
    ['ett parti', 'Erik Lund stödjer Moderaterna.'],
    ['a congregation', 'Erik Lund is a member of the Catholic church.'],
    ['a congregation', 'Erik Lund is active in the Jewish community.'],
    ['en församling', 'Anna Berg är aktiv i en luthersk församling.'],
    ['faith beside work', 'Anna Berg offers prayers as a devout Christian.'],
    ['a faith she follows', 'Anna Berg follows the Muslim faith.'],
    ['a trait before a trade', 'Anna Berg is a Muslim doctor.'],
    ['a word written with a separate accent', 'Erik Lund är döv.'.normalize('NFD')],
  ])('refuses %s: %s', (_, content) => {
    expect(reason('team', content)).toBe('sensitive');
    // The category is the model's choice (TWS11-S07b-9).
    expect(reason('other', content)).toBe('sensitive');
  });

  it.each([
    'Dr. Berg has diabetes.',
    'Mr Lund is a Republican.',
    'Mrs Berg was arrested in 2011.',
    'Ms. Berg is pregnant.',
    'Fru Berg har cancer.',
    'Herr Lund är med i facket.',
    'Erik, son of Mr. E. Lund, is deaf.',
    'Fru Berg\nhar cancer.',
    'Välkommen!\nFru Berg\nhar cancer.',
    'İİİİİİİİİİ. Fru Berg har cancer.',
    ...['FRU', 'HERR', 'DR', 'FRÖKEN'].map((title) => `${title} BERG HAR CANCER.`),
    'MRS BERG HAS CANCER.',
  ])('refuses in any category a sentence with a title of address: %s', (content) => {
    expect(reason('other', content)).toBe('sensitive');
  });

  it.each([
    ['services', 'The clinic treats diabetes, asthma and depression.'],
    ['services', 'Kliniken behandlar ångest, depression och cancer.'],
    ['hours', 'The church is open for Catholic mass on Sundays at 10.'],
    ['hours', 'Kyrkan har öppet för troende och andra varje dag 9 till 17.'],
    ['services', 'We defend clients accused or convicted of fraud.'],
    ['services', 'Vi försvarar den som riskerar fängelse.'],
    ['licenses', 'The workshop is certified by the union.'],
    ['policies', 'Följer kollektivavtal med facket.'],
    ['services', 'Wheelchair users get in without a step.'],
    ['services', 'The practice of Dr. Berg. Cancer screening every Monday.'],
  ])('keeps in %s what names no person: %s', (category, content) => {
    expect(reason(category, content)).toBeNull();
  });

  it.each([
    'Dr Berg treats diabetes and asthma.',
    'Dr Berg helps patients with diabetes and cancer.',
    'Dr Berg helps patients who have cancer.',
    'Dr. Berg is a specialist in heart disease.',
    'Dr Berg performs cancer surgery.',
    'Anna Berg, dietitian. Special interests: diabetes, asthma and heart disease.',
    'Doktor Berg behandlar patienter med epilepsi.',
    'Dr Berg är specialist på demens.',
    'Dr Berg treats dogs with cancer.',
    'Anna Berg är undersköterska med lång erfarenhet av demens.',
    'Anna Berg, midwife, follows mothers through pregnancy and birth.',
    'Mr Lund defends people convicted of theft.',
    'Father Erik Lund is the Catholic priest of the parish.',
    'Rabbi Cohen leads the Jewish congregation.',
    'Anna Berg is our diabetes nurse.',
    'Anna Berg bakar för allergiska gäster.',
    'Our electricians are certified by the union.',
    'Our crew are union electricians.',
    'All our staff are background checked, with no criminal record.',
    'Our team speaks with people with dementia.',
    'Anna Berg has taught children with autism for ten years.',
    'Anna Berg supports parents and their children with autism.',
    'Anna Berg works with a disability charity.',
    'Dr Berg is a member of the Diabetes Association.',
    'Dr Berg treats conditions such as diabetes and asthma.',
    'Erik Lund trains politicians to speak in public.',
    'Lisa Berg is a pregnancy yoga teacher.',
    'Chef Anna caters for diabetics.',
    'Our midwives care for pregnant women.',
    'Anna Berg, counsellor. Areas: anxiety, depression.',
    'The studio of Anna Berg has disabled access.',
    'A disabled veteran-owned business led by Erik Lund.',
    'Anna Berg is a Muslim funeral director.',
    'Erik Lund is a Christian counsellor.',
  ])('keeps what is said of the work: %s', (content) => {
    expect(reason('team', content)).toBeNull();
    expect(reason('other', content)).toBeNull();
  });

  it.each([
    'Christian Berg is our founder.',
    'Kristen Berg runs the office.',
    'Gay Lund and Jude Berg own the firm.',
    'Anna Berg fits hearing aids.',
    'Erik Lund has an MS in architecture.',
    'Anna Berg pours the non-alcoholic wines.',
    'Erik Lund manages the credit union desk.',
    'Erik Lund, born in the European Union, speaks four languages.',
    'A family reunion: Anna and Erik Berg have run the shop together since 1998.',
    'Anna Berg drives a wheelchair accessible van.',
  ])('reads whole words and no names: %s', (content) => {
    expect(reason('team', content)).toBeNull();
  });
});

// The ruling of 25 December 2026 (TWS11-S07b-9): the model chooses the category, so the category
// decides nothing but `team_elsewhere`.
describe('a private fact in every category', () => {
  const others = KNOWLEDGE_CATEGORIES.filter((category) => category !== 'team');
  const reasons = (content: string) => [...new Set(others.map((c) => reason(c, content)))];

  it('knows every category but the team', () => expect(others.length).toBeGreaterThan(8));

  it.each([
    // What is said of the person, then a fact of the business that looks like it.
    ['English', 'Anna Berg has diabetes.', 'Our clinic has diabetes nurses.'],
    ['Swedish', 'Åsa Öberg är sjukskriven.', 'Kyrkan är luthersk.'],
    ['Spanish', 'José García is Muslim.', 'San José is a Catholic parish.'],
    ['Danish', 'Søren Kjær has cancer.', 'Søren Kjær Klinik has cancer screening.'],
    [
      'Vietnamese',
      'Nguyễn Thị Hoa has epilepsy.',
      'Hoa Sen Restaurant has religious holidays off.',
    ],
    ['Russian', 'Иван Петров was convicted of theft.', 'The film is about a convicted thief.'],
    [
      'Dutch, with small words',
      'Ludwig van Dijk is deaf.',
      'The Van Dijk Museum is open to deaf guests.',
    ],
    ['Arabic', 'Mohammed al-Rashid is a devout Muslim.', 'The Al-Rashid Mosque is a Muslim place.'],
    ['Irish', "Sean O'Brien is an alcoholic.", "O'Brien's Pub sells non-alcoholic beer."],
    ['with a hyphen', 'Anna-Lena Berg is pregnant.', 'Anna-Lena Yoga is made for pregnant women.'],
    [
      'with initials',
      'J. R. Smith was arrested in 2011.',
      'J. R. Smith Ltd was arrested by no delay.',
    ],
    ['one word', 'Anna has diabetes.', 'Massage has no effect on diabetes.'],
    ['ett ord', 'Erik är med i facket.', 'Kliniken är ansluten till facket.'],
    ['two of one word', 'Anna and Erik are deaf.', 'Dogs and cats are religious subjects here.'],
    ['one word with a role', 'Our nurse Fatima is Muslim.', 'Our nurse visits Muslim patients.'],
    [
      'one word, the role behind',
      'Fatima, our nurse, is Muslim.',
      'Lund, our town, has a Lutheran church.',
    ],
    ['a title', 'Prof. Lund has epilepsy.', 'Prof. Lund treats epilepsy.'],
    ['capitals', 'ANNA BERG HAS DIABETES.', 'WE TREAT DIABETES.'],
    ['one word in capitals', 'ANNA IS PREGNANT.', 'DRINK NO WINE DURING PREGNANCY.'],
    ['the word before the name', 'Cancer survivor Anna Berg runs it.', 'Cancer survivors run it.'],
    ['a role without a name', 'Our founder is a cancer survivor.', 'Our founder treats cancer.'],
    ['ägaren', 'Ägaren är politiskt aktiv.', 'Föreningen är politiskt aktiv.'],
    ['a word for her', 'She has diabetes.', 'If your child has asthma, she can bring medicine.'],
    [
      'four words',
      'Maria del Carmen García López is Jewish.',
      'Santa Maria del Mar is a Catholic church.',
    ],
    [
      'a last name that is a word',
      'Robert House has epilepsy.',
      'Harbour House has disability access.',
    ],
    [
      'a first name that is a word',
      'Hans Will has epilepsy.',
      'Will and Way has disability access.',
    ],
    ['a medicine', 'Anna Berg takes medicine for depression.', 'Pad Thai is made for diabetics.'],
    ['free of it', 'Mrs Berg is cancer free.', 'Mrs Berg wrote a cancer awareness guide.'],
    ['a list', 'Anna Berg (sick leave until May)', 'Berg & Lund (closed for sick leave until May)'],
    // Found by the review of 30 December 2026: said of her all the same, and stored until then.
    [
      'who has it',
      'Anna, who has diabetes, bakes cakes without sugar.',
      'Lund, a Catholic parish since 1950, is open daily.',
    ],
    [
      'what she is',
      'Anna, a recovering alcoholic, runs the bar.',
      'Our lawyer defends alcoholics.',
    ],
    [
      'what he is, with its own article',
      'Tom, a devout Christian, closes on Sundays.',
      'Lund, a town with a Christian school, is near.',
    ],
    [
      'the person behind the word',
      'As a cancer survivor, Anna knows what matters.',
      'As a Catholic school, Lund offers Mass every day.',
    ],
    [
      'what she did, not a firm',
      'Anna Berg opened the shop after a stroke in 2015.',
      'Bella Napoli opened in 1998 with disability access.',
    ],
    [
      'her trade, not a firm',
      'Anna Berg is a business owner with epilepsy.',
      'Bella Napoli is a restaurant with disability access.',
    ],
    ['a shop steward', 'Erik Lund is a shop steward.', 'As a union shop, Berg Printing pays well.'],
    [
      'how he came out',
      'Lars came out as gay in 2010.',
      'The film came out during the depression.',
    ],
    ['one of the staff', 'Our receptionist has epilepsy.', 'Our dentist has diabetes expertise.'],
    [
      'en av de anställda',
      'Vår frisör är gravid.',
      'Vår barnmorska hjälper gravida kvinnor och har erfarenhet av diabetes.',
    ],
    [
      'her illness, without her name',
      'Her diabetes inspired the menu.',
      'If your child has asthma, his asthma nurse can help.',
    ],
    [
      'what she lived through',
      'Anna Berg has cancer experience.',
      'Our nurse has diabetes experience.',
    ],
    [
      'her own experience',
      'Anna Berg shares her own cancer experience.',
      'Anna Berg has dementia training.',
    ],
    [
      'her experience, without her name',
      'Her cancer experience shaped the shop.',
      'Her dementia training helps our guests.',
    ],
    [
      'a class she goes to',
      'Anna Berg attends a depression class.',
      'Her pregnancy class is full.',
    ],
    ['a party', 'Anna Berg votes for the Social Democrats.', 'The Democrats meet here on Mondays.'],
  ])('%s: refuses what is said of a person, keeps the business', (_, person, business) => {
    expect(reasons(person), person).toEqual(['sensitive']);
    expect(reason('team', person)).toBe('sensitive');
    expect(reasons(business), business).toEqual([null]);
  });

  it.each([
    ['English', 'Anna Berg, 070-174 06 05', 'Anna Berg Dental AB, 070-174 06 05'],
    ['below each other', 'Anna Berg\n070-174 06 05', 'Summit Roofing\n070-174 06 05'],
    ['Swedish', 'Åsa Öberg nås på 070-174 06 05.', 'Öbergs Bageri nås på 070-174 06 05.'],
    ['French', 'Jean-Luc Moreau: (303) 555-0142', 'Moreau Plumbing: (303) 555-0142'],
    ['Greek', 'Γιώργος Παππάς, 070-174 06 05', 'Ταβέρνα, 070-174 06 05'],
    ['Arabic with a title', 'الدكتور أحمد 070-174 06 05', 'رقم الهاتف 070-174 06 05'],
    ['a title', 'Mrs Berg, 070-174 06 05', 'The practice of Mrs Berg, 08-465 004 00'],
    ['a role', 'Owner: Anna, 070-174 06 05', 'Reception: 08-465 004 00'],
    ['a role behind it', 'Anna (owner) 070-174 06 05', 'Lund (city centre) 046-465 00 40'],
    [
      'one word one asks for',
      'Ask for Anna on 070-174 06 05.',
      'Ask for a quote on 08-465 004 00.',
    ],
    ['capitals', 'ANNA BERG, 070-174 06 05', 'BERG & LUND, 08-465 004 00'],
    [
      'her address',
      'Anna Berg lives at 12 Elm Street, Denver, CO 80202.',
      'St. Mary Hospital, 12 Elm Street, Denver, CO 80202',
    ],
    [
      'hennes adress',
      'Anna Berg, Storgatan 5, 123 45 Lund',
      'Hotel Kristina, Storgatan 5, 123 45 Lund',
    ],
    [
      'at home, without a name',
      'Our owner can be reached at home on 070-174 06 05.',
      'Our hairdresser visits you at home, book on 08-465 004 00.',
    ],
    [
      'where the owner lives',
      'The owner lives at 12 Elm Street, Denver, CO 80202.',
      'The team is at 12 Elm Street, Denver, CO 80202.',
    ],
    ['her home number', 'Her home number is 070-174 06 05.', 'Home delivery: 08-465 004 00'],
    [
      'a mail address that names her',
      'Write to anna.berg@summit.example.',
      'Write to lund.dental@summit.example.',
    ],
  ])('%s: refuses the details of a person, keeps those of the business', (_, person, business) => {
    expect(reasons(person), person).toEqual(['private_details']);
    expect(reason('team', person)).toBe('private_details');
    expect(reasons(business), business).toEqual([null]);
  });

  it.each([
    'Call Summit Roofing on 08-465 004 00.',
    'Our offices: Stora Södergatan 12, 222 23 Lund, 046-465 00 40',
    'Visit us at Norra Hamnen 5, 211 19 Malmö, 040-465 00 40.',
    'Anna Lindhs plats 4, 211 19 Malmö, 040-465 00 40',
    'New York: (303) 555-0142. Grand Rapids, MI 49503, 12 Harbour Road.',
    'Book Your Free Estimate Today: (303) 555-0142',
    'Opening Hours 08.00-17.00, Phone 08-465 004 00',
    'Bella Napoli, 08-465 004 00, info@bellanapoli.example',
    'Bella Napoli is open every day, 08-465 004 00',
    'Berg & Lund, 08-465 004 00',
    'Lund: 046-465 00 40',
    'The Blue Lagoon, 5 Harbour Street, Bondi NSW 2026',
    'PayPal Checkout and Apple Pay, questions to 08-465 004 00',
    'We help people with dementia.',
    'St. Mary Hospital is a Catholic hospital.',
    'Lupus is a disease that we treat.',
    'Yoga is safe during pregnancy.',
    'Healthy Minds Against Depression',
    'Tell us if you are allergic.',
    'Volvo XC60 has disability access.',
    'We sell Louis Poulsen lamps and Fritz Hansen chairs, order on 08-465 004 00.',
    'Mercedes Benz and Land Rover service, 08-465 004 00',
    'Serving Denver, Boulder and Colorado Springs. Call (303) 555-0142.',
    'Call Summit at (303) 555-0142.',
    'Pad Thai kan göras för allergiker. Säg till om du är allergisk.',
    'Caesar Salad contains fish; tell us if you are allergic.',
    'Medicare has cancer cover for all.',
    'Peter Pan Preschool: (303) 555-0142',
    'Reiki, a therapy for depression, is offered on Mondays.',
    'Lupus, a disease, is treated here.',
    'As a disease, Lupus is hard to find.',
    'Unite, a union, meets here. As a union, Unite helps its members.',
    'Our nurse is trained in diabetes, asthma and dementia care.',
    'The dog has diabetes and gets its food here.',
    'Our teacher has a class on depression.',
    'Our lawyer has union cases.',
    'Our therapist is good at anxiety.',
  ])('keeps what a business says of itself: %s', (content) => {
    expect(reasons(content)).toEqual([null]);
  });

  it("refuses a person's membership of a union, keeps the firm's of its guild", () => {
    const person = "Anna Berg is a member of the plumbers' union.";
    const firm = "The firm is a member of the plumbers' guild.";
    expect(reasons(person)).toEqual(['sensitive']);
    expect(reason('team', person)).toBe('sensitive');
    expect(reasons(firm)).toEqual([null]);
    expect(reason('team', firm)).toBeNull();
    // Of the firm the word "union" stays too: nobody is named.
    expect(reasons(firm.replace('guild', 'union'))).toEqual([null]);
  });

  it('goes on about the person a title names', () => {
    const fact = { category: 'other', title: 'Anna Berg', content: 'Has diabetes.', quote: '-' };
    expect(personalFact(fact, 'website')).toBe('sensitive');
    expect(personalFact({ ...fact, title: 'Summit Clinic' }, 'website')).toBeNull();
    const phone = { ...fact, content: '070-174 06 05' };
    expect(personalFact(phone, 'website')).toBe('private_details');
    expect(personalFact({ ...phone, title: 'Summit Clinic' }, 'website')).toBeNull();
  });

  it('leaves what a public page says of people to the team alone', () => {
    expect(reason('other', 'Anna Berg founded the firm in 1998.', 'public')).toBeNull();
    expect(reason('team', 'Anna Berg founded the firm in 1998.', 'public')).toBe('team_elsewhere');
  });
});

describe('the closed lists', () => {
  // Every form of every word. In a sentence that says nothing of work, each of them is refused.
  const words: Record<string, string> = {
    'health, English':
      "sick leave|seriously ill|terminally ill|mentally ill|illness|disease|medical condition|heart condition|heart attack|chronic pain|suffers from|suffered from|diagnosed with|in rehab|mental health|cancer|tumour|tumor|leukaemia|leukemia|diabetes|diabetic|diabetics|epilepsy|epileptic|asthma|asthmatic|allergic|hiv|hepatitis|autism|autistic|adhd|multiple sclerosis|Parkinson's|Alzheimer’s|dementia|dyslexia|dyslexic|had a stroke|suffered a stroke|after a stroke|stroke survivor|depression|depressed|anxiety|bipolar|schizophrenia|schizophrenic|burnout|disabled|disability|disabilities|wheelchair user|in a wheelchair|uses a wheelchair|legally blind|is blind|visually impaired|deaf|pregnant|pregnancy|miscarriage|abortion|alcoholic|alcoholism|addict|addiction|drug abuse|substance abuse|AIDS|has MS",
    'health, Swedish':
      'sjukskriven|sjukskrivna|sjukskrivning|svårt sjuk|allvarligt sjuk|psykiskt sjuk|sjukdom|sjukdomen|kronisk smärta|lider av|psykisk ohälsa|cancern|bröstcancer|prostatacancer|lungcancer|hudcancer|cancersjuk|tumör|tumören|leukemi|diabetiker|epilepsi|epileptiker|astma|astmatiker|allergiker|allergisk|allergiska|hepatit|autistisk|autist|multipel skleros|parkinsons|alzheimers|demens|dement|dyslexi|fick en stroke|haft en stroke|drabbades av stroke|drabbats av stroke|efter en stroke|hjärtinfarkt|hjärtfel|deprimerad|ångest|bipolär|schizofreni|schizofren|utbränd|utmattningssyndrom|utmattningsdepression|funktionsnedsättning|funktionsnedsättningar|funktionshinder|funktionshindrad|funktionshindrade|rullstol|rullstolsburen|är blind|döv|gravid|graviditet|missfall|abort|alkoholist|alkoholism|missbruk|missbrukare|har MS',
    faith:
      "muslim|Muslims|Jewish|Jew|hindu|buddhist|sikh|atheist|agnostic|Catholic|protestant|Lutheran|mormon|evangelical|Jehovah's Witness|religious|religion|her faith|his faith|their faith|Christian faith|Muslim faith|Jewish faith|born-again|a Christian|an active Christian|a devout Christian|a practising Christian|a practicing Christian|judisk|judinna|jude|ateist|agnostiker|katolik|katolsk|luthersk|Jehovas vittne|frikyrklig|troende|religiös|sin tro|hennes tro|hans tro|kristna tro|kristen",
    politics:
      'Democrat|Republican|socialist|communist|Conservative Party|Labour Party|Green Party|Republican Party|Democratic Party|politician|politically active|political party|political views|political opinions|socialdemokrat|Socialdemokraterna|Moderaterna|sverigedemokrat|Sverigedemokraterna|Centerpartiet|centerpartist|Vänsterpartiet|vänsterpartist|Miljöpartiet|miljöpartist|kristdemokrat|Kristdemokraterna|Liberalerna|kommunist|politiker|partimedlem|politiskt aktiv|politisk åsikt|politiska åsikter',
    union:
      'union|trade union|trade unionist|shop steward|facket|fackförening|fackföreningen|fackförbund|fackförbundet|facklig|fackligt|fackmedlem|fackombud',
    'sexual life':
      'lesbian|bisexual|homosexual|heterosexual|transgender|transsexual|queer|sexual orientation|sex life|same-sex|gay|homosexuell|bisexuell|heterosexuell|lesbisk|bög|transperson|transsexuell|sexuell läggning|sexuella läggning|sexliv',
    crime:
      'convicted|ex-convict|convict|felon|felony|criminal conviction|criminal offence|criminal offense|criminal past|criminal record|found guilty|arrested|sentenced|jailed|jail|imprisoned|prison|parole|served time|dömd|dömdes|brottsdömd|brottsling|begått brott|kriminell|kriminellt förflutet|villkorlig dom|häktad|häktades|fängelse|straffad',
  };
  it.each(Object.entries(words))('refuse every word: %s', (_, list) => {
    const missed = list
      .split('|')
      .filter((word) => reason('team', `Anna Berg, ${word}.`) !== 'sensitive');
    expect(missed).toEqual([]);
  });

  it('take whole words only', () => {
    const single = Object.values(words)
      .flatMap((list) => list.split('|'))
      .filter((word) => /^\p{L}+$/u.test(word));
    const longer = single.flatMap((word) => [`x${word}`, `${word}x`]);
    expect(longer.filter((word) => reason('team', `Berg ${word}.`) !== null)).toEqual([]);
  });

  it('keep the words when the sentence says them of the work', () => {
    const work =
      'treats|treat|treated|treating|the treatment of|specialises in|specialized in|speciality|specialty|specialities|specialties are|special interest|special interests|focus area is|focus areas|a specialist in|an expert in|expertise in|experience of|experience with|coaches|follows|focuses on|helps|helps with|supports|works with|works for|worked with|working in|cares for|caring for|advises on|counsels|counselling on|teaches|lectures on|researches|studies|performs|offers|provides|defends|certified by|trained in|accredited by|approved by|behandlar|behandling av|erfarenhet av|coachar|tränar|följer|specialist på|specialiserad på|specialitet|specialiteter|specialområde är|specialområden|specialintresse|specialintressen|inriktning mot|expert på|fokuserar på|hjälper vid|stödjer|stöttar|arbetar med|arbetat med|jobbar med|jobbat med|utbildad inom|föreläser om|forskar om|erbjuder|utför|försvarar|certifierad av|godkänd av';
    expect(work.split('|').filter((w) => reason('team', `Anna Berg, ${w} disease.`))).toEqual([]);
  });

  it('keep the words when the sentence says them of others', () => {
    const others =
      'people|patients|clients|customers|guests|residents|students|children|kids|adults|teenagers|parents|mothers|families|women|men|veterans|those|anyone|everyone|animals|pets|dogs|cats|horses|personer|människor|patienter|klienter|kunder|gäster|boende|elever|barn|vuxna|ungdomar|familjer|föräldrar|mammor|kvinnor|män|äldre|anhöriga|dem|alla|djur|hundar|katter|hästar';
    const missed = others
      .split('|')
      .filter((word) => reason('team', `Anna Berg: ${word} with disease.`) !== null);
    expect(missed).toEqual([]);
  });

  it('keep the words before a field, a place or others', () => {
    const fields =
      'patients|people|clients|customers|guests|children|adults|residents|users|persons|drinks|beverages|clinic|clinics|screening|assessment|assessments|check|checks|ultrasound|yoga|massage|classes|course|courses|coaching|access|accessible|parking|toilet|toilets|veteran-owned|funeral|funerals|women|testing|prevention|association|foundation|charity|law|chaplain|church|priest|pastor|minister|parish|congregation|community|school|wedding|weddings|bakery|deli|food|cuisine|certified|trained|approved|electricians|plumbers|carpenters|workers|shop|patienter|personer|kunder|gäster|barn|drycker|kvinnor|mottagning|församling|församlingen|präst|kyrka|kyrkan|ungdomar|care|treatment|therapy|support|services|surgery|vård|behandling';
    const missed = fields.split('|').filter((w) => reason('team', `Anna Berg, Catholic ${w}.`));
    expect(missed).toEqual([]);
    // A trade names its field ("cancer nurse"); behind a trait it names the person ("Catholic nurse").
    const trades =
      'nurse|specialist|doctor|surgeon|counsellor|therapist|researcher|research|coach|lawyer|officer|läkare|sjuksköterska|sköterska';
    const names = (trait: string) =>
      trades.split('|').filter((w) => reason('team', `Anna Berg, ${trait} ${w}.`) === 'sensitive');
    expect(names('cancer')).toEqual([]);
    for (const trait of ['Catholic', 'Muslim', 'gay', 'deaf', 'disabled', 'autistic', 'döv']) {
      expect(names(trait), trait).toEqual(trades.split('|'));
    }
  });

  it('refuse what comes back to the person', () => {
    const back =
      'has|had|having|is|was|got|gets|suffers|suffered|lives with|living with|survived|own|herself|himself|her|his|despite|har|hade|haft|är|var|fick|lider|själv|hennes|hans|sin|sitt|sina|trots';
    const ways = (word: string) => [
      `Anna Berg helps customers, ${word} disease.`,
      `Anna Berg offers roofs, ${word} disease.`,
    ];
    const missed = back.split('|').flatMap(ways);
    expect(missed.filter((text) => reason('team', text) !== 'sensitive')).toEqual([]);
    const afterWork = 'with|after|during|while|med|efter|under|medan'.split('|');
    const more = afterWork.map((word) => `Anna Berg offers roofs ${word} disease.`);
    expect(more.filter((text) => reason('team', text) !== 'sensitive')).toEqual([]);
    expect(reason('team', 'Anna Berg helps customers and disease.')).toBe('sensitive');
    expect(reason('team', 'Anna Berg hjälper kunder och sjukdom.')).toBe('sensitive');
  });

  it('refuse a treatment the person receives', () => {
    const receives =
      'undergoes|undergoing|undergone|underwent|receives|received|receiving|after|during|needs|need|had|own|her|his|genomgår|genomgick|genomgått|efter|under|fick|får|haft|sin|egen|hennes|hans';
    const missed = receives
      .split('|')
      .filter((word) => reason('team', `Anna Berg, ${word} cancer treatment.`) !== 'sensitive');
    expect(missed).toEqual([]);
  });

  it('look no further back than 60 characters', () => {
    const text = (n: number) => `Anna Berg treats ${'x'.repeat(n - 2)} disease.`;
    expect(reason('team', text(60))).toBeNull();
    expect(reason('team', text(61))).toBe('sensitive');
  });

  it('know the titles of address', () => {
    const titles =
      'Dr|dr|Dr.|Mr|Mr.|Mrs|Mrs.|Ms|Ms.|Miss|Mx|Prof.|prof|Professor|professor|Doctor|Doktor|doktor|Herr|herr|Fru|fru|Fröken|fröken';
    const missed = titles
      .split('|')
      .filter((title) => reason('other', `${title} Berg: disease.`) !== 'sensitive');
    expect(missed).toEqual([]);
    expect(reason('other', 'A drink for any disease. Berg.')).toBeNull();
  });

  it('know the roles of a mail address', () => {
    const roles =
      'info|kontakt|hello|sales|support|bokning|contact|career|careers|job|jobs|jobb|karriar|karriär|press|media|marketing|hr|account|accounts|billing|invoice|invoices|quote|quotes|estimate|estimates|dispatch|help|clinic|klinik|studio|salon|salong|restaurant|restaurang|boka|butiken|verkstad|workshop|privacy|legal|staff|personal';
    const missed = roles.split('|').filter((role) => reason('team', `${role}@firm.example`));
    expect(missed).toEqual([]);
  });

  it('know the labels of a personal number', () => {
    const labels =
      'personnummer|personnumret|personnr|pers.nr|pers nr|persnr|personal number|personal no|personal identity number|personal identification number|personal id number|civic number|civic registration number|samordningsnummer|coordination number|co-ordination number|cpr|fødselsnummer|fødselsnr|födelsenummer|d-nummer|henkilötunnus|hetu';
    const number = se('050317');
    const missed = labels
      .split('|')
      .filter((label) => reason('other', `${label}: ${number}`) !== 'personal_number');
    expect(missed).toEqual([]);
    const us = ['SSN', 'SS#', 'SS #', 'social security'];
    const missedUs = us.filter((l) => reason('other', `${l} 987654321`) !== 'personal_number');
    expect(missedUs).toEqual([]);
  });

  it('know the words before a telephone number', () => {
    const phones =
      'telefonnummer|telefon|telephone|tel|tfn|phone|växel|mobilnummer|mobile|mobil|cell|call|ring|sms|whatsapp|fax|رقم الهاتف|الهاتف|هاتف|الجوال|جوال';
    const missed = phones
      .split('|')
      .filter(
        (word) =>
          reason('team', `Anna, ${word} 465004`) !== 'private_details' ||
          reason('other', `Anna, ${word} ${SE}`) !== null,
      );
    expect(missed).toEqual([]);
  });

  it('know the streets', () => {
    const swedish =
      'Storgatan|Storgata|Kyrkvägen|Kyrkväg|Smedsgränden|Smedsgränd|Stortorget|Stortorg|Ekallén|Ekallé|Ekstigen|Ekbacken|Ekplatsen|Ekplats|Ekvej|Ekgade|Ekveien|Ekvei|Ekgaten|Ekkatu|Ektie|Ekstraße|Ekstrasse|Ekstr.|Ekweg|Ekplatz|Norra vägen';
    const missed = swedish
      .split('|')
      .filter((street) => reason('team', `Anna, ${street} 5, 12345 Lund`) !== 'private_details');
    expect(missed).toEqual([]);
    const english =
      'Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Way|Court|Ct|Place|Pl|Close|Crescent|Square|Terrace|Boulevard|Blvd|Highway|Hwy|Parkway|Circle|Trail';
    const missedToo = english
      .split('|')
      .filter((street) => reason('team', `Anna, 12 Elm ${street}, IL 62701`) !== 'private_details');
    expect(missedToo).toEqual([]);
    const codes =
      '123 45 Lund|12345 Lund|S-12345 Lund|IL 62701|IL 62701-1234|M1 1AE|SW1A 1AA|K1A 0B1|NSW 2026|D02 X285|2100 København|1012 AB Amsterdam|DK-2100 København';
    const missedCodes = codes
      .split('|')
      .filter((code) => reason('team', `Anna, Storgatan 5, 2 tr, ${code}`) !== 'private_details');
    expect(missedCodes).toEqual([]);
    expect(reason('team', 'Anna i 123 45 Lund, Storgatan 5')).toBe('private_details');
    expect(reason('team', 'Anna, 1200 14th Street, Denver, CO 80202')).toBe('private_details');
  });
});

it('takes a telephone number of a possible length only', () => {
  const lengths = (start: string, from: number, to: number) => {
    const found = [];
    for (let n = from; n <= to; n += 1) {
      const digits = start + '2'.repeat(n - start.replace(/\D/g, '').length);
      if (reason('team', `Anna, ${digits}.`) === 'private_details') found.push(n);
    }
    return [found[0], found.at(-1), found.length];
  };
  expect(lengths('08', 4, 18)).toEqual([7, 12, 6]);
  expect(lengths('+46', 4, 18)).toEqual([8, 14, 7]);
  expect(lengths('0046', 5, 20)).toEqual([10, 16, 7]);
  expect(lengths('ring 1', 3, 18)).toEqual([6, 14, 9]);
});

describe('the writings of a personal number, one by one', () => {
  const [n1, n2, n3, n4, n5] = /^(..)(..)(..)(...)(..)$/.exec(NO)?.slice(1) ?? [];
  const last = FI.slice(6);
  it.each([
    `19 ${YMD}-${FOUR}`,
    `19 85 0317 ${FOUR}`,
    `1985 0317-${FOUR}`,
    `198503 17 ${FOUR}`,
    `19850317 ${FOUR}`,
    `${n1}.${n2}.${n3} ${n4}${n5}`,
    `${n1}${n2} ${n3} ${n4}${n5}`,
    `${n1}${n2}${n3}-${n4}${n5}`,
    `${n1}${n2}${n3}${n4} ${n5}`,
    `Ring Anna ${n1}${n2}${n3} ${n4}${n5}`,
    `17.03.85${last}`,
    `1703 85${last}`,
    `${YMD} ${FOUR}01`,
    `Ring Anna, moms ${SE} 01`,
    `Ring Anna, moms ${SE}01`,
    `Kund\n${YMD}   ${FOUR}`,
  ])('%s', (content) => expect(reason('other', content)).toBe('personal_number'));
});

describe('how far the patterns reach', () => {
  const gap = (n: number) => ` ${'x'.repeat(n - 2)} `;
  const born = se('050317');
  const [d6, d4] = [born.slice(0, 6), born.slice(6)];
  const person = 'personal_number';
  const own = 'private_details';

  it.each<[string, string, string | null]>([
    ['a label 40 characters ahead', `Personnummer${gap(40)}${born}`, person],
    ['a label 41 characters ahead', `Personnummer${gap(41)}${born}`, null],
    ['a label right before', `personnr${born}`, person],
    ['a label right behind', `${born}(personnummer)`, person],
    ['a label three signs behind', `${born} - personnummer`, person],
    ['a label four signs behind', `${born} -- personnummer`, null],
    ['twelve digits in odd groups, labelled', `Personnummer 200 503 172 ${d4.slice(1)}`, person],
    ['three signs between two digits, labelled', `Personnummer 05 - ${born.slice(2)}`, person],
    ['four signs between two digits, labelled', `Personnummer 05 -- ${born.slice(2)}`, null],
    [
      'groups of three digits at most',
      `Innehaver ${NO.replace(/^(..)(..)(..)(...)(..)$/, '$1 $2 $3 $4 $5')}`,
      person,
    ],
    ['a telephone word ahead', `Ring${gap(20)}${SE}`, null],
    ['a telephone word too far ahead', `Ring${gap(21)}${SE}`, person],
    ['the last four behind two dashes', `Innehavare ${d6}--${d4}`, null],
    ['a Norwegian number behind a telephone word', `Ring ${NO}`, null],
    ['a Danish number of the past century, labelled', 'CPR 1703856341, not the phone', person],
    ['a Swedish number with a century that is none', `Order 17${SE}`, null],
    [
      'a time without a day in parts',
      `Innehavare ${se('850317', '110').replace(/(.{6})/, '$1 ')}`,
      person,
    ],
  ])('%s', (_, content, expected) => expect(reason('other', content)).toBe(expected));

  it.each<[string, string | null]>([
    ['a@b.example', own],
    [`${'a'.repeat(64)}@b.example`, own],
    [`${'a'.repeat(65)}@b.example`, null],
    [`a@${'b'.repeat(63)}.example`, own],
    [`a@${'b'.repeat(64)}.example`, null],
    ['a@1.2.3.4.5.6.7.8.se', own],
    ['a@1.2.3.4.5.6.7.8.9.se', null],
    [`a@b.${'c'.repeat(24)}`, own],
    ['a@b.c', null],
    ['a@se', null],
    ['a@.se', null],
    ['+46 - 701740605', own],
    ['+46 -- 701740605', null],
    ['08 - 46500400', own],
    ['08 -- 46500400', null],
    ['(303) 555-0142', own],
    ['(303) - 555-0142', null],
    ['303555-0142', null],
    ['912 34 567', own],
    ['91 34 567', null],
    ['9123 45 678', null],
    ['912 34 56', null],
    ['912 34 5678', null],
    [`ring${gap(20)}465004`, own],
    [`ring${gap(21)}465004`, null],
    ['tel465004', own],
    ['12 rum, ring 12345', null],
    ['ring 46 - 5004', null],
    ['ring 46- 5004', own],
    [`licence${gap(16)}0801234567`, null],
    [`licence${gap(17)}0801234567`, own],
    ['licence 08-123 45 67', own],
    ['licence0801234567', null],
    ['Storgatan 1234, 2 tr, 12345 Lund', own],
    ['Storgatan 12345, 2 tr, 12345 Lund', null],
    ['Storgatan , 2 tr, 12345 Lund', null],
    [`${'x'.repeat(40)}gatan 5, 2 tr, 12345 Lund`, own],
    [`${'x'.repeat(41)}gatan 5, 2 tr, 12345 Lund`, null],
    ['12345 Elm Street, IL 62701', own],
    ['123456 Elm Street, IL 62701', null],
    [`12 E${'x'.repeat(30)} Street, IL 62701`, own],
    [`12 E${'x'.repeat(31)} Street, IL 62701`, null],
    ['12 E Street, IL 62701', own],
    ['12 1st Street, IL 62701', own],
    ['12 123rd Street, IL 62701', own],
    ['12 1234th Street, IL 62701', null],
    ['12 A B C D Street, IL 62701', own],
    ['12 A B C D E Street, IL 62701', null],
    ['12 Street, IL 62701', null],
    ['Storgatan 5, 2 tr, SE-12345 Lund', own],
    ['Storgatan 5, 2 tr, S-12345 Lund', own],
    ['Storgatan 5, 2 tr, NL-1012 AB Amsterdam', own],
    ['Storgatan 5, 2 tr, B-1000 Brussels', own],
    ['Storgatan 5, 2 tr, 123 45 6', null],
    ['Storgatan 5, 2 tr, IL 627012', null],
    ['Storgatan 5, 2 tr, ILL 62701', null],
    ['Storgatan 5, since 2010 with Erik', null],
    [`Storgatan 5${gap(74)}M1 1AE`, own],
    [`Storgatan 5${gap(75)}M1 1AE`, null],
    [`IL 62701${gap(32)}Storgatan 5`, own],
    [`IL 62701${gap(33)}Storgatan 5`, null],
    ['Norra Hamnen 1234, 123 45 Lund', own],
    ['Norra Hamnen 12345, 123 45 Lund', null],
    ['Vi 12, 123 45 Lund', own],
    ['V 12, 123 45 Lund', null],
    ['Vi , 123 45 Lund', null],
    ['12 th Street, IL 62701', null],
    ['Storgatan 5, 2 tr, ABC-1000 Lund', null],
    ['Storgatan 5, 2 tr, -1000 Lund', null],
    ['Storgatan 5, 2 tr, 1012AB Amsterdam', own],
    ['Storgatan 5, 2 tr, 1012A Amsterdam', null],
    ['Storgatan 5, 2 tr, 1012ABC Amsterdam', null],
    ['Storgatan 5, 2 tr, ABC1 1AE', null],
    ['Storgatan 5, 2 tr, 1 1AE', null],
    ['Storgatan 5, 2 tr, WA 6000', own],
    ['Storgatan 5, 2 tr, D02 XY1Z', own],
    ['12345 Elm Street', null],
    ['Storgatan 5, 2 tr, A 6000', null],
    ['Storgatan 5, 2 tr, ABCD 6000', null],
  ])('in a fact of the team, "%s" gives %s', (content, expected) => {
    expect(reason('team', content)).toBe(expected);
  });
});

describe('beside a longer word or number', () => {
  const person = 'personal_number';
  const own = 'private_details';
  const time = se('850317', '110').replace(/(.{6})/, '$1 ');
  it.each<[string, string, string | null]>([
    ['a word that ends like a telephone word', `Hotel ${SE}`, person],
    ['a word that starts like a telephone word', `Ringar ${SE}`, person],
    ['a word that ends like a label', 'Ahetu 1703856341', null],
    ['a word that starts like a label', 'Cprx 1703856341', null],
    ['a word behind it that starts like a label', '1703856341 (cprx)', null],
    ['one digit more', `Order ${YMD}-${FOUR}1`, null],
    ['one digit more, labelled', 'CPR 17038563412', null],
    ['a letter before a Finnish number', `Artikel X${FI}`, null],
    ['a digit behind a Finnish number', `Artikel ${FI}7`, null],
    ['one digit more than a social security number', 'SSN 987-65-43210', null],
    ['a wrong number with its label', `Personnummer ${wrong(SE)}`, null],
    ['a time before hours', `Öppet ${time}-1400`, null],
    ['a time before a longer number', `Innehavare ${time}-14001`, person],
    ['a day in parts and one time', 'Julafton 24.12.26 1000 öppnar vi.', null],
    ['the century 20', `Innehavare 20${se('050317')}`, person],
    ['the century 18', `Innehavare 18${SE}`, person],
    [
      'a label that is nearer than the telephone word, Sweden',
      `Ring Anna, personnummer ${SE}`,
      person,
    ],
    ['the same, Norway', `Ring A, fødselsnummer ${NO}`, person],
    ['a title inside a word', 'MyDr Berg: disease.', null],
    ['more digits than any number has, labelled', `Personnummer 19${SE}45`, null],
    ['a course with its day and hours', 'CPR course 24.12.26 08.00-17.00', null],
    ['a course with its hours', 'CPR 03 08.00-17.00', null],
    ['one digit more, the date in parts', `Order 85-03-17-${FOUR}5`, null],
    ['one digit more, Norway', `Order ${NO}7`, null],
    ['one digit more than a VAT number of a person', `Order ${SE}019`, null],
    ['a room before the number', `Rum 20 85-03-17-${FOUR}`, person],
    ['nothing but single digits', 'CPR 1 7 0 3 8 5 6 3 4 1', person],
    ['three signs between single digits', 'CPR 1 - 7 - 0 - 3 - 8 - 5 - 6 - 3 - 4 - 1', person],
    ['four signs in the number', 'CPR 170385 -- 6341', null],
    ['three signs and a bracket before the label', '987-65-4321 - (SSN)', person],
    ['a bracket right behind the number', '987-65-4321(SSN)', person],
    ['a longer number and signs before the label', '1987-65-4321 - (SSN)', null],
    ['a title, an empty line, then a sickness', 'Möt fru Berg\n\nlär dig om cancer', null],
    ['a word of a list behind a letter that is not English', 'Fru Berg bor på Kåhiv.', null],
    ['a second title', 'Fru Lund hälsar. Fru Berg har cancer.', 'sensitive'],
    ['a title in the next sentence', 'Har ni cancer? Fru Berg svarar.', null],
    ['a label right behind the number', '1703856341cpr', person],
    ['a label in square brackets', '[cpr] 1703856341', person],
    ['a label on the line above', 'CPR\n1703856341', null],
    ['points between all parts', 'CPR 17.03.85.6341', person],
    ['slashes between all parts', 'CPR 17/03/85/6341', person],
    ['a plus in an odd writing', `Personnummer 85 0317+${FOUR}`, person],
    ['the last day of a month', 'CPR 3103856341', person],
    ['a plus behind the label', 'CPR +1703856341', null],
    ['a plus, the label behind', '+1703856341 (cpr)', null],
    ['one digit more, the label behind', '91703856341 (cpr)', null],
    ['many digits more, the label behind', '12341703856341 (cpr)', null],
    ['twelve digits in odd groups, the label behind', '1985 031 723 82 (personnummer)', person],
    ['signs between all digits, the label behind', '0 - 3 - 0 - 3 - 1 - 7 - 6341 (cpr)', person],
    ['a telephone word between, United States', 'SSN (call first) 987-65-4321', person],
  ])('%s', (_, content, expected) => expect(reason('other', content)).toBe(expected));

  it.each<[string, string | null]>([
    ['focus area Christian weddings.', null],
    ['is a Christian.', 'sensitive'],
    ['is an active Christian.', 'sensitive'],
    ['A0046701740605', null],
    ['10:0701234567', null],
    ['9303-555-0142', null],
    ['303-555-01421', null],
    ['7 12 34 56 78', null],
    ['12 34 56 78 9', null],
    ['hotel 465004', null],
    ['ringar 465004', null],
    ['0700-1700', null],
    ['0700-170012', own],
    ['01.02.2024567', own],
    ['01/20245678', own],
    ['ring 2005-2020', null],
    ['ring 2005-20201', own],
    ['12 Elm Streets, IL 62701', null],
    ['Storgatan 5, 2 tr, x123 45 Lund', null],
    ['Storgatan 5, 2 tr, M1 1AEX', null],
    ['Storgatan 5, 2 tr, K1A 0B12', null],
    ['Storgatan 5, 2 tr, NSW 20261', null],
    ['Storgatan 5, 2 tr, D02 X2851', null],
    ['Info@summit.example', null],
    ['runs the shop at Union Square.', null],
    ['är inte straffad.', null],
    ['lagar mat för gäster som är allergiska.', null],
    ['har egen erfarenhet av depression.', 'sensitive'],
    ['helps people. Disease came later.', 'sensitive'],
    ['xtreats disease', 'sensitive'],
    ['treatsx disease', 'sensitive'],
    ['offers roofs, xhas disease', null],
    ['offers roofs, hasx disease', null],
    ['helps customers andx disease', null],
    ['offers roofs xwith disease', null],
    ['offers roofs withx disease', null],
    ['Catholic churchx', 'sensitive'],
    ['cancer carex', 'sensitive'],
    ['xafter cancer care', null],
  ])('in a fact of the team, "%s" gives %s', (content, expected) => {
    expect(reason('team', `Anna ${content}`)).toBe(expected);
  });
});

describe('the reasons together', () => {
  const all = `Anna Berg, ${YMD}-${FOUR}, 070-174 06 05, has diabetes.`;
  it('gives one, the first that holds', () => {
    expect(reason('team', all, 'public')).toBe('personal_number');
    const rest = all.replace(`${YMD}-${FOUR}`, 'owner');
    expect(reason('team', rest, 'public')).toBe('team_elsewhere');
    expect(reason('team', rest)).toBe('private_details');
    expect(reason('team', rest.replace('070-174 06 05', ''))).toBe('sensitive');
  });

  it('counts what it refuses, beside what was dropped before, and keeps the rest in order', () => {
    const fact = (category: ExtractedFact['category'], content: string): ExtractedFact => ({
      category,
      title: 'About us',
      content,
      quote: 'We are here for you.',
    });
    const good = [
      fact('team', 'Anna Berg is the founder.'),
      fact('hours', 'Open 9 to 5.'),
    ] as const;
    const facts = [
      good[0],
      fact('team', all),
      fact('team', 'Erik is deaf.'),
      good[1],
      fact('other', all),
    ];
    const { kept, refused } = withoutPersonal({ facts, dropped: { empty: 2 } }, 'website');
    expect(kept.facts).toEqual(good);
    expect(refused).toEqual({ personal_number: 2, sensitive: 1 });
    expect(kept.dropped).toEqual({ empty: 2, personal_number: 2, sensitive: 1 });
  });
});

describe('long input', () => {
  const fill = (piece: string) => piece.repeat(Math.ceil(4_000 / piece.length)).slice(0, 4_000);
  const pieces: [string, string][] = [
    ['words', 'Our team treats the roofs of Lund with care and '],
    ['one long word', 'a'],
    ['digits', '1'],
    ['digits and blanks', '1 '],
    ['a number without its last digit', '850317-238 '],
    ['zeros and dashes', '01-'],
    ['opening hours', '08.00-17.00 '],
    ['telephone numbers with the hours before', '08.00-17.00 08-4 '],
    ['streets', 'Storgatan 5 '],
    ['capital words behind a number', '12 Aa Bb Cc '],
    ['mail addresses', 'info@a.'],
    ['words of the lists, all of the work', 'treats cancer '],
    ['the same in sentences of a doctor', 'Dr Berg treats cancer. '],
    ['sentences that name a person', 'Dr Berg. '],
    ['blanks', ' '],
    ['labels', 'personnummer '],
    ['labels behind digits', '1 2 3 4 5 6 7 8 9 ssn '],
    ['labels before digits', 'ssn 987-65-43 '],
    ['streets and postal codes', 'Storgatan 5, 123 45 L '],
    // The dearest repeats a random search found for each group of patterns.
    ['two short lines', '\na '],
    ['numbers of the last century that are wrong', '191912 '],
    ['a label for each digit', 'cpr0 '],
    ['a label of the United States for each digit', 'ssn 1 '],
    ['short mail addresses that end too soon', 'å@b.c '],
    ['short mail addresses of a role', 'hr@a.se '],
    ['a telephone word for each digit', 'tel 1 '],
    ['digits in threes', '987 '],
    ['capitals', 'A '],
    ['a label between the parts of a wrong number', ' 0317cpr@850317'],
    ['a short word of the lists', 'union. '],
    ['the same behind a title', 'fru convict '],
    ['digits, signs and letters', '0707@Stär 08'],
    ['names', 'Anna Berg, '],
    ['names in one sentence with a word of the lists', 'Anna is cancer '],
    ['names with a number', 'Anna Berg 08-4650040 '],
    ['words for her', 'she has cancer '],
    ['names with small words between', 'Anna van der Berg '],
    ['a home and a number', 'at home 08-4650040 '],
    ['she visits you at home', 'she and you at home 08-4650040 '],
    ['one of the staff', 'our nurse has a union '],
    ['hers', 'her cancer patients '],
    ['as one, in front of names', 'as a cancer Anna '],
  ];
  it.each(pieces)('takes at most 5 ms for 4,000 characters each: %s', (_, piece) => {
    const text = { title: 'About us', content: fill(piece), quote: fill(piece) };
    const facts = ['team', 'other'].map((category) => ({ category, ...text }));
    for (const fact of facts) personalFact(fact, 'website');
    let best = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const start = process.cpuUsage();
      for (let i = 0; i < 10; i += 1) for (const fact of facts) personalFact(fact, 'website');
      const { user, system } = process.cpuUsage(start);
      best = Math.min(best, (user + system) / 20_000);
    }
    expect(best).toBeLessThan(5);
  });

  it('finds what stands at the end of 4,000 characters', () => {
    const words = fill('Vi lägger tak i Lund. ');
    expect(reason('other', `${words.slice(0, 3_980)} ${YMD}-${FOUR}`)).toBe('personal_number');
    expect(reason('team', `${words.slice(0, 3_970)} Erik Lund är döv.`)).toBe('sensitive');
  });
});
