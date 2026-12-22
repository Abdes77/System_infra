// Tables with Swedish headers and values.
// Invented data; headers and expectations are written by hand.
import type { FixtureTable } from '../types.ts';

export const SWEDISH: FixtureTable[] = [
  {
    id: 'sv-01',
    group: 'swedish',
    name: 'kontakter',
    type: 'person',
    columns: [
      'Förnamn',
      'Efternamn',
      'Företag',
      'Befattning',
      'E-postadress',
      'Telefon arbete',
      'Mobiltelefon',
      'Gatuadress',
      'Postnummer',
      'Ort',
      'Födelsedag',
      'Anteckningar',
    ],
    expect: [
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'birthday' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Vidar¦Almmyr¦Almbranten Textil¦Kundtjänst¦vidar.almmyr@example.com¦031-390 06 74¦070-174 06 09¦Åkervägen 90¦506 96¦Borås¦1985-02-13¦Föredrar korta mejl
Östen¦Hedskär¦Stenmyra Bageri¦Lagerchef¦osten.hedskar@example.com¦040-628 04 96¦070-174 06 23¦Åkervägen 8¦273 12¦Ystad¦1999-12-28¦Har flyttat till större lokal
Greta¦Rönnbrant¦Björkmossa Snickeri AB¦Inköpare¦greta.ronnbrant@example.com¦08-465 004 00¦070-174 06 26¦Smedjegatan 95¦833 55¦Östersund¦2002-02-17¦
Embla¦Lingonhage¦Säveklint Bygg¦Butikschef¦embla.lingonhage@example.com¦031-390 06 10¦070-174 06 18¦Hamngatan 61¦624 44¦Visby¦2004-04-12¦
Love¦Sjöklint¦Lingonmyr Bygg AB¦Säljare¦love.sjoklint@example.com¦08-465 004 03¦070-174 06 72¦Stationsvägen 41¦656 74¦Karlstad¦1992-12-09¦Pratar med styrelsen i juni
Tuva¦Granhage¦Hedkulla System AB¦Vd¦tuva.granhage@example.com¦08-465 004 23¦070-174 06 33¦Industrivägen 59¦805 73¦Gävle¦1957-11-13¦
Sixten¦Mårdhage¦Sjöbranten Trädgård AB¦Driftledare¦sixten.mardhage@example.com¦040-628 04 20¦070-174 06 92¦Södra gatan 56¦594 98¦Motala¦1984-12-19¦Vill ha ny prislista
Svea¦Åbrant¦Fjällhaga Bygg HB¦Receptionist¦svea.abrant@example.com¦031-390 06 59¦070-174 06 35¦Tallstigen 41¦355 93¦Växjö¦¦
Signe¦Tallmyra¦Näskulla Textil AB¦Projektledare¦signe.tallmyra@example.com¦031-390 06 39¦070-174 06 49¦Södra gatan 64¦799 27¦Falun¦2003-05-23¦Träffades på höstmässan
Astrid¦Lövbrant¦Källmossen Elteknik AB¦Ekonomichef¦astrid.lovbrant@example.com¦040-628 04 67¦070-174 06 13¦Smedjegatan 114 B¦702 12¦Örebro¦1977-12-26¦Ring helst på förmiddagen
Ragnar¦Källbrant¦Furuskäret Åkeri¦Marknadsansvarig¦ragnar.kallbrant@example.com¦08-465 004 59¦070-174 06 95¦Storgatan 55 B¦543 99¦Skövde¦¦Har handlat av oss förut
Ture¦Snöklint¦¦Produktionschef¦ture.snoklint@example.com¦08-465 004 22¦070-174 06 73¦Björkvägen 62¦976 95¦Luleå¦1967-07-19¦Bad om referenser`,
  },
  {
    id: 'sv-02',
    group: 'swedish',
    name: 'Kundpersoner',
    type: 'person',
    columns: ['Namn', 'Företag', 'Roll', 'E-post', 'Mobil', 'Ort', 'Kommentar'],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Sixten Säveklint¦Rågkulla Bygg AB¦Vd¦ssaveklint@example.com¦+46 70 174 06 16¦Ystad¦Återkommer efter semestern
Alva Örnkulla¦Fjällhaga Livs HB¦Marknadsansvarig¦aornkulla@example.com¦+46 70 174 06 36¦Karlstad¦Pratar med styrelsen i juni
Astrid Fjällmyra¦Hasselmyr Textil¦Ekonomichef¦afjallmyra@example.com¦+46 70 174 06 27¦Gävle¦Intresserad av årsavtal
Hjalmar Tallmyra¦Furuskäret System AB¦Inköpare¦htallmyra@example.com¦+46 70 174 06 51¦Kalmar¦
Ragnar Flodkulla¦Stenmyra Bygg AB¦Receptionist¦rflodkulla@example.com¦+46 70 174 06 68¦Motala¦
Hedda Lingonhage¦Almbranten System AB¦Lagerchef¦hlingonhage@example.com¦+46 70 174 06 28¦Borås¦
Ture Kvarnhage¦Hedkulla Bygg AB¦Kundtjänst¦tkvarnhage@example.com¦+46 70 174 06 12¦Visby¦Bad om referenser
Elof Ekskär¦Lingonmyr Åkeri AB¦Driftledare¦eekskar@example.com¦+46 70 174 06 78¦Örebro¦
Arvid Vidhage¦Granhaga System HB¦Projektledare¦avidhage@example.com¦+46 70 174 06 80¦Växjö¦Föredrar korta mejl
Åke Björkmyra¦Strandmyra Tryckeri¦Butikschef¦abjorkmyra@example.com¦+46 70 174 06 92¦Falun¦Behöver svar i veckan
Signe Hedskär¦Mårdskäret Åkeri AB¦Produktionschef¦shedskar@example.com¦+46 70 174 06 86¦Östersund¦
Harald Furukulla¦Norrskäret Bageri AB¦Säljare¦hfurukulla@example.com¦+46 70 174 06 23¦Umeå¦Ring helst på förmiddagen`,
  },
  {
    id: 'sv-03',
    group: 'swedish',
    name: 'Medlemmar 2025',
    type: 'person',
    columns: [
      'Medlemsnr',
      'Namn',
      'Adress',
      'Postnr',
      'Postort',
      'Tfn',
      'E-post',
      'Född',
      'Medlem sedan',
      'Avgift betald',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: 'street', note: 'the town and the postcode have their own columns' },
      {
        kind: 'identifier',
        format: { decimal: '.' },
        field: 'postal_code',
        note: 'written without the space',
      },
      { kind: 'text', field: 'city' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: 'birthday' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `301¦Ebba Askmyra¦Ängsvägen 106¦62322¦Visby¦¦ebba.askmyra@example.com¦1 september 2008¦2014¦Ja
303¦Svea Källbrant¦Smedjegatan 57 B¦54316¦Skövde¦08-465 004 59¦svea.kallbrant@example.com¦20 augusti 1975¦2011¦Nej
307¦Östen Örnkulla¦Storgatan 39¦80858¦Gävle¦040-628 04 53¦osten.ornkulla@example.com¦5 januari 1985¦2018¦Ja
310¦Arvid Furukulla¦Industrivägen 37¦65338¦Karlstad¦040-628 04 55¦arvid.furukulla@example.com¦4 juli 1965¦2018¦Nej
314¦Elof Vidhage¦Björkvägen 87¦39118¦Kalmar¦040-628 04 43¦elof.vidhage@example.com¦17 november 1999¦2021¦Ja
316¦Åsa Dalbrant¦Smedjegatan 11¦90994¦Umeå¦031-390 06 31¦asa.dalbrant@example.com¦16 september 1989¦2011¦Ja
319¦Ture Åsmosse¦Södra gatan 117¦79386¦Falun¦040-628 04 54¦ture.asmosse@example.com¦13 december 1989¦2014¦Nej
323¦Linnéa Ekskär¦Ängsvägen 34¦70955¦Örebro¦040-628 04 48¦linnea.ekskar@example.com¦20 januari 2005¦2018¦Nej
326¦Hjalmar Björkmyra¦Industrivägen 83¦50618¦Borås¦040-628 04 33¦hjalmar.bjorkmyra@example.com¦18 december 1979¦2014¦Ja
330¦Tyra Lingonhage¦Industrivägen 25¦59474¦Motala¦031-390 06 15¦tyra.lingonhage@example.com¦3 augusti 1957¦2016¦Ja
333¦Åke Strömkulla¦Ängsvägen 67¦83494¦Östersund¦08-465 004 42¦ake.stromkulla@example.com¦1 augusti 1974¦2021¦Nej
337¦Torsten Flodkulla¦Industrivägen 5¦27289¦Ystad¦040-628 04 57¦torsten.flodkulla@example.com¦7 juli 2006¦2016¦Ja
338¦Ylva Videkulla¦Kvarngatan 59¦35583¦Växjö¦031-390 06 63¦ylva.videkulla@example.com¦14 mars 1971¦2011¦Ja
340¦Märta Kvarnhage¦Åkervägen 82 B¦97211¦Luleå¦031-390 06 36¦marta.kvarnhage@example.com¦7 januari 1951¦2014¦Nej`,
  },
  {
    id: 'sv-04',
    group: 'swedish',
    name: 'utskickslista',
    type: 'person',
    columns: [
      'E-post',
      'Förnamn',
      'Efternamn',
      'Språk',
      'Status',
      'Land',
      'Nyhetsbrev',
      'Intressen',
      'Skapad',
    ],
    expect: [
      { kind: 'email', field: 'email' },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'choice', field: 'language' },
      { kind: 'choice', field: 'status' },
      { kind: 'choice', field: 'country' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: 'newsletter',
      },
      {
        kind: 'multiChoice',
        format: { separator: ';' },
        field: null,
        note: 'the type has no such field',
      },
      {
        kind: 'dateTime',
        format: { date: 'yyyy-MM-dd HH:mm' },
        field: null,
        note: 'the field is not writable',
      },
    ],
    rows: `goran.tallmyra@example.com¦Göran¦Tallmyra¦Engelska¦Kund¦Finland¦ja¦Nyheter¦2024-03-28 15:34
elof.ragmyra@example.com¦Elof¦Rågmyra¦Tyska¦Tidigare kund¦Sverige¦nej¦Nyheter; Erbjudanden; Kurser¦2023-12-08 11:04
tuva.fjallmyra@example.com¦Tuva¦Fjällmyra¦Svenska¦Tidigare kund¦Finland¦ja¦Evenemang¦2023-07-01 10:29
vidar.nasmyra@example.com¦Vidar¦Näsmyra¦Engelska¦Tidigare kund¦Sverige¦ja¦Kurser¦2023-11-22 13:53
svea.granhage@example.com¦Svea¦Granhage¦Svenska¦Kund¦Norge¦ja¦Erbjudanden¦2023-11-27 12:57
siri.sjoklint@example.com¦Siri¦Sjöklint¦Tyska¦Kund¦Norge¦ja¦Erbjudanden; Kurser¦2022-12-14 18:52
sixten.kvarnhage@example.com¦Sixten¦Kvarnhage¦Engelska¦Kund¦Sverige¦ja¦Erbjudanden¦2022-07-13 10:22
hedda.angsbrant@example.com¦Hedda¦Ängsbrant¦Tyska¦Tidigare kund¦Finland¦nej¦Kurser¦2024-07-12 16:07
embla.almmyr@example.com¦Embla¦Almmyr¦Svenska¦Kund¦Sverige¦nej¦Evenemang; Erbjudanden; Nyheter¦2021-03-01 18:05
ylva.mossklint@example.com¦Ylva¦Mossklint¦Svenska¦Intressent¦Finland¦nej¦Erbjudanden¦2021-01-08 14:24
ture.abrant@example.com¦Ture¦Åbrant¦Engelska¦Kund¦Sverige¦ja¦Evenemang; Erbjudanden; Kurser¦2024-06-11 13:42
arvid.flodkulla@example.com¦Arvid¦Flodkulla¦Engelska¦Intressent¦Sverige¦nej¦Erbjudanden; Kurser; Nyheter¦2023-08-14 11:00
folke.askmyra@example.com¦Folke¦Askmyra¦Engelska¦Intressent¦Finland¦nej¦Erbjudanden¦2021-03-24 10:32
tyra.videkulla@example.com¦Tyra¦Videkulla¦Svenska¦Kund¦Sverige¦nej¦Evenemang; Kurser; Erbjudanden¦2022-09-05 08:13
hjalmar.mardhage@example.com¦Hjalmar¦Mårdhage¦Svenska¦Intressent¦Sverige¦ja¦Evenemang¦2024-08-10 11:14
asa.saveklint@example.com¦Åsa¦Säveklint¦Tyska¦Intressent¦Sverige¦ja¦¦2024-05-11 14:59
torsten.snoklint@example.com¦Torsten¦Snöklint¦Svenska¦Intressent¦Sverige¦ja¦Nyheter; Erbjudanden¦2024-05-05 13:15
linnea.ronnbrant@example.com¦Linnéa¦Rönnbrant¦Svenska¦Kund¦Sverige¦ja¦Kurser¦2024-10-03 10:39
osten.ornkulla@example.com¦Östen¦Örnkulla¦Svenska¦Kund¦Sverige¦ja¦Nyheter¦2025-02-10 10:52
greta.furukulla@example.com¦Greta¦Furukulla¦Engelska¦Kund¦Sverige¦ja¦Evenemang; Nyheter¦2022-02-08 17:13
astrid.ekskar@example.com¦Astrid¦Ekskär¦Engelska¦Tidigare kund¦Sverige¦ja¦Kurser¦2022-12-26 08:24
love.kallbrant@example.com¦Love¦Källbrant¦Tyska¦Kund¦Sverige¦ja¦¦2024-08-27 18:52
harald.stromkulla@example.com¦Harald¦Strömkulla¦Svenska¦Tidigare kund¦Sverige¦nej¦Erbjudanden¦2021-07-17 10:26
marta.stenhage@example.com¦Märta¦Stenhage¦Svenska¦Kund¦Sverige¦nej¦Evenemang; Nyheter; Erbjudanden¦2024-09-18 10:56
ivar.hasselklint@example.com¦Ivar¦Hasselklint¦Svenska¦Tidigare kund¦Sverige¦nej¦Erbjudanden¦2023-02-19 17:05
ake.dalbrant@example.com¦Åke¦¦Svenska¦Tidigare kund¦Norge¦ja¦Erbjudanden; Nyheter¦2023-05-14 14:18
alva.lovbrant@example.com¦Alva¦Lövbrant¦Svenska¦Tidigare kund¦Sverige¦ja¦Kurser¦2023-04-25 12:49
birk.bjorkmyra@example.com¦Birk¦Björkmyra¦Tyska¦Kund¦Sverige¦ja¦Kurser¦2024-08-27 11:19`,
  },
  {
    id: 'sv-05',
    group: 'swedish',
    name: 'foretag',
    type: 'organisation',
    columns: [
      'Företagsnamn',
      'Organisationsnummer',
      'Bransch',
      'Antal anställda',
      'Omsättning',
      'Webbplats',
      'Växel',
      'Land',
      'Taggar',
      'Senast ändrad',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'choice', field: 'industry' },
      {
        kind: 'number',
        format: { decimal: '.' },
        field: 'employees',
        note: 'one cell in 30 holds no number',
      },
      {
        kind: 'money',
        format: { decimal: ',', thousands: ' ', currency: 'kr' },
        field: 'turnover',
      },
      { kind: 'url', field: 'website' },
      { kind: 'phone', field: 'phone' },
      { kind: 'choice', field: 'country' },
      { kind: 'multiChoice', format: { separator: ',' }, field: 'tags' },
      {
        kind: 'dateTime',
        format: { date: "yyyy-MM-dd'T'HH:mm:ss" },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `Almbranten Trädgård HB¦967485-0276¦Logistik¦18¦16 700 000 kr¦https://www.almbranten-tradgard.example.com¦040-628 04 76¦Danmark¦Lokal¦2024-12-03T14:41:33
Dalmossa Livs AB¦769083-7673¦Programvara¦12¦33 000 000 kr¦https://www.dalmossa-livs.example.com¦08-465 004 70¦Norge¦¦2023-04-07T08:57:14
Mårdskäret Snickeri AB¦963605-3611¦Bygg¦12¦38 900 000 kr¦https://www.mardskaret-snickeri.example.com¦040-628 04 78¦Sverige¦Export, Partner, Lokal¦2025-01-11T09:29:40
Norrskäret Trädgård AB¦962933-8615¦Detaljhandel¦65¦27 450 000 kr¦https://www.norrskaret-tradgard.example.com¦040-628 04 03¦Sverige¦Export¦2025-12-15T17:56:14
Fjällhaga Trädgård¦552706-8655¦Livsmedel¦8¦7 650 000 kr¦https://www.fjallhaga-tradgard.example.com¦040-628 04 99¦Sverige¦Prioriterad, Partner¦2023-09-07T17:04:48
Hedkulla Trädgård AB¦557287-8786¦Logistik¦12¦12 150 000 kr¦https://www.hedkulla-tradgard.example.com¦031-390 06 05¦Norge¦Export, Prioriterad, Partner¦2023-06-05T09:49:32
Stenmyra Åkeri HB¦969212-3977¦Logistik¦40¦22 050 000 kr¦¦040-628 04 95¦Sverige¦Prioriterad¦2023-02-15T11:38:26
Sjöbranten Bageri HB¦965819-2123¦Livsmedel¦18¦6 500 000 kr¦https://www.sjobranten-bageri.example.com¦08-465 004 36¦Sverige¦¦2025-06-22T14:24:39
Örnmossa Elteknik HB¦964606-1447¦Livsmedel¦22¦43 850 000 kr¦¦08-465 004 66¦Sverige¦Export, Partner, Prioriterad¦2025-01-15T11:45:20
Ängskulla Elteknik HB¦556114-7657¦Programvara¦22¦10 000 000 kr¦https://www.angskulla-elteknik.example.com¦08-465 004 10¦Norge¦Partner¦2023-10-18T12:30:29
Strandmyra Tryckeri AB¦966793-1450¦Detaljhandel¦110¦43 950 000 kr¦https://www.strandmyra-tryckeri.example.com¦08-465 004 65¦Danmark¦¦2024-11-18T10:09:50
Säveklint System AB¦555578-7600¦Detaljhandel¦8¦19 050 000 kr¦https://www.saveklint-system.example.com¦031-390 06 19¦Danmark¦Partner, Export, Prioriterad¦2025-08-26T16:29:34
Snökulla System HB¦552866-7926¦Logistik¦110¦21 850 000 kr¦https://www.snokulla-system.example.com¦040-628 04 59¦Sverige¦Lokal¦2025-11-02T16:54:02
Älvkulla Textil AB¦764428-2298¦Livsmedel¦25¦30 450 000 kr¦https://www.alvkulla-textil.example.com¦040-628 04 09¦Sverige¦Partner, Export¦2025-07-27T15:45:39
Västerklint Tryckeri¦962335-9519¦Livsmedel¦11¦34 500 000 kr¦https://www.vasterklint-tryckeri.example.com¦040-628 04 04¦Sverige¦¦2024-12-24T16:39:14
Videmossen Textil¦555066-2725¦Livsmedel¦65¦5 500 000 kr¦https://www.videmossen-textil.example.com¦031-390 06 46¦Sverige¦Partner¦2024-12-03T08:07:03
Björkmossa System AB¦964767-7264¦Logistik¦25¦45 300 000 kr¦https://www.bjorkmossa-system.example.com¦08-465 004 52¦Sverige¦Prioriterad¦2024-01-18T17:45:17
Kvarnbranten Bageri¦968810-2668¦Livsmedel¦ca 40¦47 650 000 kr¦¦031-390 06 90¦Sverige¦Lokal, Partner¦2025-12-10T16:43:09
Rågkulla Åkeri AB¦556455-8168¦Logistik¦40¦15 150 000 kr¦¦08-465 004 02¦Sverige¦Export¦2025-11-17T18:46:13
Askhaga Snickeri HB¦764390-8391¦Bygg¦12¦11 850 000 kr¦https://www.askhaga-snickeri.example.com¦031-390 06 36¦Sverige¦¦2024-05-08T08:03:32
Lingonmyr Elteknik HB¦768272-7326¦Livsmedel¦25¦8 400 000 kr¦https://www.lingonmyr-elteknik.example.com¦08-465 004 21¦Sverige¦Export, Prioriterad, Lokal¦2024-04-22T10:23:31
Rönnkulla Åkeri AB¦552709-1084¦Livsmedel¦22¦2 150 000 kr¦¦08-465 004 18¦Sverige¦Lokal¦2023-10-04T10:13:22
Tallmyra Bygg AB¦969925-4092¦Programvara¦110¦27 250 000 kr¦https://www.tallmyra-bygg.example.com¦08-465 004 50¦Sverige¦Export, Partner¦2025-03-15T11:06:28
Näskulla Textil AB¦968573-1371¦Programvara¦4¦30 600 000 kr¦https://www.naskulla-textil.example.com¦031-390 06 23¦Sverige¦Export¦2023-02-20T18:16:10
Åsbranten Bageri AB¦765217-9563¦Livsmedel¦12¦11 300 000 kr¦https://www.asbranten-bageri.example.com¦08-465 004 23¦Sverige¦¦2023-04-10T13:48:52
Källmossen Elteknik AB¦556123-3617¦Livsmedel¦4¦5 850 000 kr¦https://www.kallmossen-elteknik.example.com¦031-390 06 92¦Sverige¦Partner, Export, Lokal¦2023-03-11T16:03:43
Furuskäret Åkeri AB¦765568-4594¦Detaljhandel¦18¦36 800 000 kr¦https://www.furuskaret-akeri.example.com¦031-390 06 31¦Norge¦Export¦2023-07-14T12:32:21
Hasselmyr Elteknik HB¦553976-8919¦Programvara¦6¦42 850 000 kr¦https://www.hasselmyr-elteknik.example.com¦040-628 04 79¦Sverige¦¦2025-04-04T14:16:52
Granhaga Tryckeri AB¦559508-0563¦Logistik¦110¦13 050 000 kr¦https://www.granhaga-tryckeri.example.com¦040-628 04 54¦Sverige¦¦2024-10-03T11:19:20
Lövhaga Åkeri AB¦556054-3987¦Programvara¦110¦20 300 000 kr¦https://www.lovhaga-akeri.example.com¦040-628 04 66¦Sverige¦Partner, Export¦2024-07-12T18:46:14`,
  },
  {
    id: 'sv-06',
    group: 'swedish',
    name: 'Kundregister',
    type: 'organisation',
    columns: [
      'Kundnr',
      'Namn',
      'Org.nr',
      'Utdelningsadress',
      'Postnr',
      'Postort',
      'Fakturamejl',
      'Betalningsvillkor (dagar)',
      'Kreditgräns',
      'Saldo',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'email', field: 'email' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'number',
        format: { decimal: ',', thousands: ' ' },
        field: null,
        note: 'the type has no such field',
      },
      {
        kind: 'number',
        format: { decimal: ',', thousands: ' ' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `20104¦Snökulla Textil HB¦558108-5349¦Tallstigen 70¦978 17¦Luleå¦faktura@snokulla-textil.example.com¦10¦62 500,00¦15 006,65
20106¦Rågkulla System AB¦963967-8231¦Smedjegatan 63¦904 64¦Umeå¦faktura@ragkulla-system.example.com¦30¦15 000,00¦25 084,35
20108¦Hedkulla Snickeri HB¦764998-5361¦Ängsvägen 109 B¦657 14¦Karlstad¦faktura@hedkulla-snickeri.example.com¦10¦82 500,00¦28 335,09
20110¦Björkmossa System AB¦962857-8080¦Skolgatan 109¦506 23¦Borås¦faktura@bjorkmossa-system.example.com¦20¦67 500,00¦32 561,99
20111¦Granhaga Elteknik¦552797-5529¦Skolgatan 16¦624 92¦Visby¦faktura@granhaga-elteknik.example.com¦20¦65 000,00¦9 030,63
20114¦Källmossen Trädgård HB¦556690-5389¦Tallstigen 77¦541 75¦Skövde¦faktura@kallmossen-tradgard.example.com¦20¦80 000,00¦32 836,69
20118¦Furuskäret Livs AB¦765897-9841¦Södra gatan 71 B¦707 83¦Örebro¦faktura@furuskaret-livs.example.com¦15¦90 000,00¦10 705,34
20119¦Hasselmyr Textil AB¦557250-1661¦Ängsvägen 46¦838 13¦Östersund¦faktura@hasselmyr-textil.example.com¦30¦7 500,00¦22 397,02
20121¦Tallmyra Tryckeri HB¦765975-6041¦Stationsvägen 42¦354 70¦Växjö¦faktura@tallmyra-tryckeri.example.com¦30¦35 000,00¦2 493,37
20125¦Västerklint Elteknik AB¦552393-4962¦Kvarngatan 46¦597 60¦Motala¦faktura@vasterklint-elteknik.example.com¦30¦70 000,00¦3 385,92
20127¦Fjällhaga Snickeri AB¦965068-9312¦Kvarngatan 29¦273 43¦Ystad¦faktura@fjallhaga-snickeri.example.com¦30¦52 500,00¦12 882,74
20130¦Dalmossa Elteknik AB¦766956-0252¦Skolgatan 32¦399 76¦Kalmar¦faktura@dalmossa-elteknik.example.com¦10¦57 500,00¦10 479,16`,
  },
  {
    id: 'sv-07',
    group: 'swedish',
    name: 'Leverantörer',
    type: 'organisation',
    columns: [
      'Leverantör',
      'Kontaktperson',
      'Telefonnr',
      'Mejl',
      'Hemsida',
      'Momsreg.nr',
      'Levererar',
      'Senaste order',
      'Anmärkning',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'url', field: 'website' },
      { kind: 'identifier', field: null, note: 'the type has no such field' },
      { kind: 'text', field: null, note: 'the person would have to ask' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'longText', field: 'note' },
    ],
    rows: `Älvkulla Livs HB¦Love Björkmyra¦040-628 04 50¦office@alvkulla-livs.example.com¦http://www.alvkulla-livs.example.com/¦SE555956355201¦Verktyg¦2024-07-08¦
Sjöbranten Tryckeri AB¦Embla Askmyra¦031-390 06 93¦info@sjobranten-tryckeri.example.com¦http://www.sjobranten-tryckeri.example.com/¦SE968329774301¦Virke¦2025-03-18¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.
Lingonmyr Bageri AB¦Ylva Kvarnhage¦08-465 004 66¦kontakt@lingonmyr-bageri.example.com¦http://www.lingonmyr-bageri.example.com/¦SE968879777301¦Verktyg¦2024-12-20¦Skicka broschyren igen
Lövhaga Trädgård AB¦Harald Flodkulla¦040-628 04 06¦office@lovhaga-tradgard.example.com¦http://www.lovhaga-tradgard.example.com/¦SE764416973001¦Virke¦2025-08-24¦
Strandmyra Textil¦Ture Granhage¦08-465 004 79¦info@strandmyra-textil.example.com¦¦SE768018517701¦Verktyg¦2025-09-24¦Vill ha ny prislista
Kvarnbranten Bygg AB¦Sixten Furukulla¦08-465 004 00¦info@kvarnbranten-bygg.example.com¦http://www.kvarnbranten-bygg.example.com/¦SE762022833501¦Papper¦2024-04-10¦Ring växeln.⏎Be om inköp.
Askhaga Bageri AB¦Hjalmar Tallmyra¦08-465 004 14¦kontakt@askhaga-bageri.example.com¦http://www.askhaga-bageri.example.com/¦SE967548515901¦Färg¦2025-01-11¦
Dalmossa Textil AB¦Svea Mossklint¦040-628 04 76¦office@dalmossa-textil.example.com¦http://www.dalmossa-textil.example.com/¦SE766343282301¦Kaffe¦2024-02-20¦Har flyttat till större lokal
Tallmyra Åkeri AB¦Torsten Rågmyra¦031-390 06 11¦info@tallmyra-akeri.example.com¦http://www.tallmyra-akeri.example.com/¦SE964185889801¦Verktyg¦2024-07-02¦Har handlat av oss förut
Snökulla Åkeri AB¦Siri Strömkulla¦040-628 04 56¦kontakt@snokulla-akeri.example.com¦http://www.snokulla-akeri.example.com/¦SE762629036101¦Frakt¦2025-02-06¦Vi börjar med ett prov på den minsta arbetsplatsen. Går det bra tar de nästa tre före sommaren och resten när budgeten är klar. Kontakten vill ha en gemensam plan med datum, en fast person hos oss och en kort rapport varje månad, och räkningen ska delas mellan de två kontoren.
Rågkulla Elteknik AB¦Linnéa Örnkulla¦040-628 04 81¦info@ragkulla-elteknik.example.com¦http://www.ragkulla-elteknik.example.com/¦SE765631674001¦Färg¦2025-09-17¦
Ängskulla Snickeri AB¦Folke Ängsbrant¦031-390 06 74¦kontakt@angskulla-snickeri.example.com¦http://www.angskulla-snickeri.example.com/¦SE762073155001¦Färg¦2024-03-14¦Föredrar korta mejl`,
  },
  {
    id: 'sv-08',
    group: 'swedish',
    name: 'Föreningar',
    type: 'organisation',
    columns: [
      'Förening',
      'Ordförande',
      'Telefon',
      'E-post',
      'c/o',
      'Gatuadress',
      'Postnummer',
      'Ort',
      'Antal medlemmar',
      'Årsavgift',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      {
        kind: 'identifier',
        format: { decimal: '.' },
        field: null,
        note: 'members are not employees; whole numbers, all different',
      },
      {
        kind: 'money',
        format: { decimal: '.', currency: 'kr' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `Askhaga Kulturförening¦Folke Hasselklint¦070-174 06 18¦styrelsen@askhaga.example.com¦¦Södra gatan 3 B¦975 29¦Luleå¦48¦150 kr
Videmossen Byalag¦Svea Sjöklint¦070-174 06 76¦styrelsen@videmossen.example.com¦Love Örnkulla¦Tallstigen 66¦709 27¦Örebro¦210¦150 kr
Hasselmyr IF¦Östen Ängsbrant¦070-174 06 10¦styrelsen@hasselmyr.example.com¦Tyra Askmyra¦Åkervägen 37¦507 29¦Borås¦260¦150 kr
Almbranten Hembygdsförening¦Vidar Åbrant¦070-174 06 64¦styrelsen@almbranten.example.com¦¦Smedjegatan 31¦274 60¦Ystad¦115¦200 kr
Ängskulla Hembygdsförening¦Siri Tallmyra¦070-174 06 44¦styrelsen@angskulla.example.com¦Åsa Videkulla¦Storgatan 20¦902 91¦Umeå¦175¦250 kr
Säveklint IF¦Göran Örnkulla¦070-174 06 88¦styrelsen@saveklint.example.com¦Märta Vidhage¦Björkvägen 65¦809 96¦Gävle¦140¦250 kr
Åsbranten Byalag¦Arvid Snöklint¦070-174 06 95¦styrelsen@asbranten.example.com¦Greta Källbrant¦Storgatan 51¦657 41¦Karlstad¦92¦250 kr
Granhaga Kulturförening¦Harald Vidhage¦070-174 06 72¦styrelsen@granhaga.example.com¦Saga Lövbrant¦Björkvägen 99¦596 87¦Motala¦318¦300 kr
Sjöbranten Ridklubb¦Greta Mårdhage¦070-174 06 39¦styrelsen@sjobranten.example.com¦¦Björkvägen 106¦354 62¦Växjö¦61¦300 kr
Näskulla Hembygdsförening¦Åke Strömkulla¦070-174 06 13¦styrelsen@naskulla.example.com¦Åke Hasselklint¦Tallstigen 11 B¦837 51¦Östersund¦34¦450 kr
Örnmossa IF¦Saga Åsmosse¦070-174 06 79¦styrelsen@ornmossa.example.com¦¦Hamngatan 105¦792 53¦Falun¦86¦450 kr
Björkmossa Byalag¦Love Mossklint¦070-174 06 61¦styrelsen@bjorkmossa.example.com¦¦Industrivägen 98¦625 86¦Visby¦57¦300 kr`,
  },
  {
    id: 'sv-09',
    group: 'swedish',
    name: 'affärer',
    type: 'sale',
    columns: [
      'Affärs-ID',
      'Affärsnamn',
      'Kund',
      'Värde',
      'Fas',
      'Sannolikhet (%)',
      'Förväntat avslut',
      'Källa',
      'Säljare',
      'Affär skapad',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'money', format: { decimal: ',', thousands: ' ', currency: 'kr' }, field: 'amount' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'close_date' },
      { kind: 'choice', field: 'source' },
      { kind: 'email', field: 'owner' },
      {
        kind: 'dateTime',
        format: { date: 'yyyy-MM-dd HH:mm' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `AF-1201¦Städavtal¦Snökulla Snickeri¦213 000,50 kr¦Offert¦0¦2025-03-27¦Telefonsamtal¦ivar@example.com¦2024-07-16 08:52
AF-1203¦Trycksaker till våren¦Säveklint Tryckeri AB¦258 500,50 kr¦Ny¦50¦2026-07-22¦Mässa¦ivar@example.com¦2025-10-16 11:04
AF-1206¦Ombyggnad av kontor¦Örnmossa Tryckeri AB¦284 000,50 kr¦Kvalificerad¦100¦2026-02-26¦Telefonsamtal¦ivar@example.com¦2025-12-15 08:11
AF-1207¦Hyllor till butiken¦Askhaga Bygg AB¦302 000,00 kr¦Förlorad¦100¦2026-01-04¦Telefonsamtal¦tuva@example.com¦2024-12-12 09:32
AF-1209¦Belysning i verkstaden¦Lingonmyr Åkeri HB¦122 000,50 kr¦Offert¦75¦2026-02-13¦Mässa¦hedda@example.com¦2024-05-17 13:06
AF-1210¦Solskydd¦Kvarnbranten Elteknik AB¦181 500,00 kr¦Kvalificerad¦25¦2026-01-18¦Webbplats¦ivar@example.com¦2024-09-02 17:36
AF-1211¦Ny webbutik¦Almbranten Bygg AB¦114 500,50 kr¦Vunnen¦25¦2026-10-17¦Rekommendation¦tuva@example.com¦2024-10-15 11:34
AF-1213¦Etikettskrivare¦Hasselmyr Tryckeri AB¦520 500,00 kr¦Ny¦0¦2026-04-08¦Rekommendation¦hedda@example.com¦2024-06-26 13:25
AF-1217¦Flytt av maskiner¦Ängskulla Trädgård AB¦288 500,00 kr¦Förlorad¦50¦2026-12-06¦Webbplats¦hedda@example.com¦2024-11-14 09:02
AF-1219¦Ventilation i källaren¦Hedkulla Åkeri¦394 500,00 kr¦Förlorad¦75¦2026-10-23¦Webbplats¦hedda@example.com¦2025-01-28 16:09
AF-1223¦Kaffehörna¦Dalmossa Åkeri AB¦412 500,00 kr¦Kvalificerad¦25¦2025-10-08¦Rekommendation¦hedda@example.com¦2024-03-23 08:00
AF-1224¦Nytt lagersystem¦Näskulla Tryckeri HB¦330 500,00 kr¦Vunnen¦25¦2026-04-26¦Rekommendation¦tuva@example.com¦2025-06-19 08:08
AF-1225¦Målning av fasad¦Västerklint Bageri AB¦179 000,00 kr¦Kvalificerad¦10¦2026-01-28¦Rekommendation¦hedda@example.com¦2025-11-07 14:06
AF-1229¦Provleverans förpackningar¦Granhaga Livs¦408 500,00 kr¦Vunnen¦50¦2025-01-11¦Rekommendation¦tuva@example.com¦2024-03-05 16:20
AF-1230¦Monter till mässan¦Björkmossa Tryckeri¦58 500,00 kr¦Förlorad¦0¦2026-04-01¦Rekommendation¦tuva@example.com¦2025-01-07 17:11
AF-1233¦Mätning av buller¦Stenmyra Trädgård HB¦240 000,00 kr¦Kvalificerad¦100¦2026-06-27¦Mässa¦hedda@example.com¦2025-05-21 13:57
AF-1234¦Utbildning i truckkörning¦Rågkulla Textil HB¦276 000,00 kr¦Vunnen¦25¦2026-03-22¦Webbplats¦hedda@example.com¦2025-02-12 14:49
AF-1235¦Årlig besiktning¦Fjällhaga System AB¦14 000,50 kr¦Förlorad¦100¦2025-12-25¦Mässa¦ivar@example.com¦2025-07-23 10:28
AF-1237¦Skåpbilar, etapp ett¦Videmossen Elteknik AB¦449 500,00 kr¦Kvalificerad¦75¦2026-03-25¦Mässa¦tuva@example.com¦2025-12-06 16:34
AF-1239¦Köksrenovering¦Mårdskäret Textil HB¦374 500,50 kr¦Förlorad¦75¦2026-09-22¦Webbplats¦ivar@example.com¦2024-09-03 17:13
AF-1243¦Arbetskläder¦Sjöbranten Snickeri AB¦175 000,50 kr¦Ny¦50¦2026-12-23¦Mässa¦hedda@example.com¦2024-06-11 18:01
AF-1246¦Takbyte¦Tallmyra Trädgård HB¦455 000,50 kr¦Offert¦0¦2026-01-24¦Mässa¦hedda@example.com¦2024-04-06 17:32
AF-1249¦Kylrum¦Norrskäret Trädgård AB¦435 000,00 kr¦Kvalificerad¦10¦2026-06-14¦Telefonsamtal¦ivar@example.com¦2024-06-02 12:57
AF-1253¦Lastbrygga¦Strandmyra Bageri¦88 500,50 kr¦Kvalificerad¦0¦2026-03-08¦Mässa¦hedda@example.com¦2024-05-22 11:25
AF-1255¦Mattor till receptionen¦Åsbranten System AB¦502 000,00 kr¦Kvalificerad¦100¦2026-09-25¦Rekommendation¦hedda@example.com¦2025-10-17 17:25
AF-1257¦Larm och passersystem¦Älvkulla Textil AB¦587 500,50 kr¦Offert¦25¦2026-10-20¦Telefonsamtal¦ivar@example.com¦2024-05-08 17:04`,
  },
  {
    id: 'sv-10',
    group: 'swedish',
    name: 'Försäljning 2025',
    type: 'sale',
    columns: ['Affär', 'Kund', 'Belopp', 'Avslutad', 'Betald', 'Säljare', 'Kommentar'],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', format: { decimal: ',', thousands: ' ' }, field: 'amount' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: 'close_date' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: null, note: 'users without e-mail addresses' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Trycksaker till våren¦Älvkulla Tryckeri HB¦82 583,50¦25 juli 2025¦Ja¦Hedda¦Pratar med styrelsen i juni
Mätning av buller¦Rönnkulla System HB¦61 462,50¦8 juli 2025¦Ja¦Torsten¦Intresserad av årsavtal
Mattor till receptionen¦Rågkulla Elteknik AB¦76 251,50¦25 januari 2025¦Ja¦Tuva¦Vill ha ny prislista
Handskannrar¦Stenmyra Elteknik¦60 113,00¦13 maj 2025¦Ja¦Hedda¦Behöver svar i veckan
Solskydd¦Hasselmyr Snickeri AB¦46 947,00¦25 mars 2025¦Ja¦Ivar¦
Städavtal¦Lövhaga System AB¦11 578,50¦12 januari 2025¦Ja¦Ivar¦Bad om referenser
Arbetskläder¦Furuskäret Bygg¦25 409,25¦5 april 2025¦Ja¦Tuva¦Har handlat av oss förut
Ny webbutik¦Åsbranten Trädgård AB¦9 587,25¦6 augusti 2025¦Nej¦Hedda¦
Kaffehörna¦Lingonmyr Bageri AB¦30 696,50¦24 april 2025¦Ja¦Tuva¦Träffades på höstmässan
Hyllor till butiken¦Askhaga Textil AB¦28 378,25¦6 september 2025¦Ja¦Hedda¦Har flyttat till större lokal
Kylrum¦Norrskäret Snickeri¦17 909,25¦25 augusti 2025¦Ja¦Hedda¦
Ventilation i källaren¦Videmossen System AB¦63 906,25¦13 februari 2025¦Nej¦Torsten¦Återkommer efter semestern`,
  },
  {
    id: 'sv-11',
    group: 'swedish',
    name: 'offerter',
    type: 'sale',
    columns: [
      'Offertnr',
      'Rubrik',
      'Kund',
      'Kontaktperson',
      'Summa',
      'Momssats',
      'Status',
      'Giltig till',
      'Intern anteckning',
    ],
    expect: [
      {
        kind: 'identifier',
        field: null,
        note: "the number of the quote; the sale's own is not writable",
      },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', format: { decimal: ',' }, field: 'amount' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      { kind: 'choice', field: 'stage' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'the end of the offer, not the day the sale closes',
      },
      { kind: 'longText', field: 'note' },
    ],
    rows: `2025-101¦Larm och passersystem¦Åsbranten Bygg¦Elof Vidhage¦32356,66¦25¦Vunnen¦2025-02-28¦
2025-102¦Serviceavtal¦Stenmyra Elteknik HB¦Ivar Dalbrant¦16713,80¦25¦Offert¦2026-01-20¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.
2025-106¦Trycksaker till våren¦Almbranten Åkeri¦Tuva Sjöklint¦8978,29¦12¦Offert¦2026-02-19¦Behöver svar i veckan
2025-107¦Kylrum¦Örnmossa Tryckeri AB¦Signe Flodkulla¦46380,79¦25¦Offert¦2025-02-16¦Träffades på höstmässan
2025-111¦Årlig besiktning¦Snökulla Livs AB¦Ture Hasselklint¦57667,74¦12¦Offert¦2025-12-26¦
2025-112¦Flytt av maskiner¦Tallmyra Bageri AB¦Vidar Näsmyra¦38469,99¦25¦Offert¦2026-07-15¦Ring växeln.⏎Be om inköp.
2025-113¦Ny webbutik¦Norrskäret Bygg HB¦Sixten Snöklint¦59200,76¦12¦Ny¦2025-09-19¦Ring helst på förmiddagen
2025-116¦Lastbrygga¦Dalmossa System AB¦Märta Stenhage¦11819,17¦12¦Offert¦2026-11-09¦
2025-118¦Utbildning i truckkörning¦Hedkulla Bygg HB¦Ebba Lingonhage¦16989,02¦25¦Förlorad¦2026-01-08¦Intresserad av årsavtal
2025-120¦Mattor till receptionen¦Fjällhaga Elteknik AB¦Torsten Mårdhage¦39384,11¦12¦Förlorad¦2025-12-08¦Vi börjar med ett prov på den minsta arbetsplatsen. Går det bra tar de nästa tre före sommaren och resten när budgeten är klar. Kontakten vill ha en gemensam plan med datum, en fast person hos oss och en kort rapport varje månad, och räkningen ska delas mellan de två kontoren.
2025-124¦Ombyggnad av kontor¦Lingonmyr Trädgård AB¦Ylva Fjällmyra¦59935,62¦25¦Offert¦2026-06-03¦
2025-125¦Provleverans förpackningar¦Näskulla Textil HB¦Svea Videkulla¦29827,32¦6¦Vunnen¦2026-11-08¦Återkommer efter semestern
2025-127¦Skyltar till entrén¦Askhaga Åkeri AB¦Linnéa Tallmyra¦70407,63¦25¦Ny¦2025-03-03¦
2025-128¦Kaffehörna¦Björkmossa Textil AB¦Embla Säveklint¦73410,51¦12¦Förlorad¦2026-08-09¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.
2025-131¦Ventilation i källaren¦Lövhaga Tryckeri AB¦Tyra Björkmyra¦83897,90¦25¦Vunnen¦2025-01-01¦Har handlat av oss förut
2025-132¦Skåpbilar, etapp ett¦Älvkulla Tryckeri AB¦Arvid Granhage¦65675,08¦25¦Förlorad¦2025-11-28¦Har flyttat till större lokal
2025-134¦Arbetskläder¦Granhaga Åkeri¦Åsa Örnkulla¦50394,99¦25¦Vunnen¦2025-03-02¦Återkommer efter semestern
2025-137¦Mätning av buller¦Kvarnbranten Trädgård¦Birk Åbrant¦82133,49¦25¦Offert¦2025-03-01¦Ring växeln.⏎Be om inköp.
2025-138¦Nytt lagersystem¦Ängskulla Tryckeri AB¦Hedda Mossklint¦41162,65¦25¦Offert¦2025-01-27¦
2025-142¦Köksrenovering¦Rönnkulla Livs AB¦Hjalmar Strömkulla¦36803,12¦25¦Ny¦2026-02-03¦Intresserad av årsavtal
2025-144¦Monter till mässan¦Rågkulla Textil AB¦Ragnar Rågmyra¦54539,74¦25¦Offert¦2025-04-20¦Vill ha ny prislista
2025-145¦Takbyte¦Sjöbranten Bageri AB¦Saga Lövbrant¦72079,42¦6¦Ny¦2025-05-04¦Vi börjar med ett prov på den minsta arbetsplatsen. Går det bra tar de nästa tre före sommaren och resten när budgeten är klar. Kontakten vill ha en gemensam plan med datum, en fast person hos oss och en kort rapport varje månad, och räkningen ska delas mellan de två kontoren.
2025-146¦Handskannrar¦Säveklint Livs¦Greta Åsmosse¦83244,61¦25¦Vunnen¦2025-10-14¦Träffades på höstmässan
2025-149¦Hyllor till butiken¦Hasselmyr Textil AB¦Åke Furukulla¦76029,61¦25¦Offert¦2026-07-01¦Pratar med styrelsen i juni
2025-151¦Målning av fasad¦Furuskäret Åkeri HB¦Harald Ekskär¦19720,60¦25¦Vunnen¦2026-10-11¦
2025-155¦Solskydd¦Källmossen Tryckeri AB¦Astrid Askmyra¦26299,93¦12¦Offert¦2026-07-26¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.`,
  },
  {
    id: 'sv-12',
    group: 'swedish',
    name: 'Artiklar',
    type: null,
    columns: [
      'Artikelnr',
      'Benämning',
      'Enhet',
      'Pris',
      'Lagersaldo',
      'Vikt (kg)',
      'Aktiv',
      'EAN',
      'Inlagd',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'choice', field: null, note: 'the table has no type' },
      {
        kind: 'money',
        format: { decimal: ',', currency: 'kr' },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: ',' }, field: null, note: 'the table has no type' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: null, note: 'the table has no type' },
    ],
    rows: `BX-412¦Kartong¦st¦274,50 kr¦12¦27,47¦ja¦2907251668425¦2023-11-17
BX-414¦Hink¦kg¦697,90 kr¦12¦12,49¦ja¦2900619088276¦2025-09-06
BX-418¦Förlängningssladd¦m¦75,90 kr¦4¦22,68¦ja¦2903377128520¦2025-03-19
BX-421¦Skrivbord¦kg¦503,00 kr¦4¦21,86¦ja¦2901030018934¦2024-09-20
BX-422¦Krok¦kg¦169,00 kr¦25¦16,63¦ja¦2900057520708¦2023-11-10
BX-423¦Mapp¦m¦118,50 kr¦40¦9,08¦ja¦2902240674020¦2025-08-26
BX-427¦Hammare¦m¦25,00 kr¦18¦0,00¦ja¦2908826540894¦2024-12-09
BX-429¦Dörrmatta¦st¦619,00 kr¦0¦8,05¦ja¦2906757920675¦2022-06-23
BX-432¦Whiteboard¦kg¦67,00 kr¦40¦29,78¦ja¦2907787106591¦2023-02-22
BX-433¦Bubbelplast¦m¦586,50 kr¦0¦21,38¦ja¦2906198904153¦2022-02-11
BX-435¦Hylla¦st¦759,90 kr¦25¦29,52¦ja¦2907110579207¦2024-07-09
BX-436¦Papperskorg¦kg¦267,90 kr¦60¦27,48¦ja¦2905768494270¦2025-06-16
BX-440¦Stege¦st¦101,90 kr¦0¦22,43¦ja¦2909682669739¦2024-06-23
BX-441¦Klistermärken¦st¦598,90 kr¦18¦9,29¦ja¦2901082100956¦2023-03-06
BX-444¦Spade¦förp¦709,50 kr¦60¦21,83¦ja¦2908294418186¦2023-06-06
BX-448¦Arbetshandskar¦m¦21,50 kr¦120¦27,65¦nej¦2900322025108¦2022-04-05
BX-450¦Pärm¦m¦848,00 kr¦60¦23,77¦ja¦2902075025776¦2023-11-22
BX-453¦Penna¦förp¦480,00 kr¦12¦13,11¦ja¦2904610920655¦2024-11-05
BX-455¦Saxar¦m¦772,90 kr¦25¦1,43¦ja¦2909065328752¦2024-11-19
BX-456¦Kaffemugg¦st¦739,50 kr¦12¦30,79¦ja¦2905249421510¦2022-12-22
BX-457¦Etikettrulle¦st¦286,90 kr¦25¦2,59¦ja¦2908819145276¦2022-09-26
BX-461¦Skruvdragare¦st¦625,00 kr¦4¦24,63¦ja¦2904622970735¦2022-10-16
BX-465¦Tejp¦kg¦146,90 kr¦0¦26,30¦ja¦2904898513809¦2024-04-20
BX-468¦Lampa¦m¦137,90 kr¦40¦0,73¦ja¦2906904145723¦2023-04-09
BX-469¦Kontorsstol¦m¦372,00 kr¦40¦8,22¦nej¦2903089683633¦2023-02-24`,
  },
  {
    id: 'sv-13',
    group: 'swedish',
    name: 'Bokningar',
    type: null,
    columns: [
      'Bokningsnr',
      'Gäst',
      'E-post',
      'Telefon',
      'Ankomst',
      'Antal nätter',
      'Rum',
      'Summa',
      'Bokad',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'email', field: null, note: 'the table has no type' },
      { kind: 'phone', field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      {
        kind: 'money',
        format: { decimal: ',', thousands: ' ', currency: 'SEK' },
        field: null,
        note: 'the table has no type',
      },
      {
        kind: 'dateTime',
        format: { date: 'yyyy-MM-dd HH:mm' },
        field: null,
        note: 'the table has no type',
      },
    ],
    rows: `K6TB897¦Linnéa Näsmyra¦lnasmyra@example.com¦¦5 juli 2025¦2¦Vinden¦5 250,00 SEK¦2025-11-01 11:44
K8BD498¦Tyra Lingonhage¦tlingonhage@example.com¦¦14 sep 2025¦7¦Vinden¦1 680,00 SEK¦2024-06-27 09:16
K3TK639¦Astrid Örnkulla¦aornkulla@example.com¦¦15 dec 2025¦3¦Vinden¦5 990,00 SEK¦2024-01-07 14:38
K8TM653¦Åsa Granhage¦agranhage@example.com¦+46 70 174 06 44¦14 juli 2026¦2¦Vinden¦7 990,50 SEK¦2025-03-28 16:53
K3TF953¦Göran Strömkulla¦gstromkulla@example.com¦+46 70 174 06 05¦3 juni 2025¦2¦Sjörummet¦1 780,00 SEK¦2025-04-03 08:22
K6FH491¦Sixten Källbrant¦skallbrant@example.com¦070-174 06 28¦17 sep 2026¦2¦Trädgårdsrummet¦6 830,50 SEK¦2024-04-17 12:01
K8DM588¦Ture Ekskär¦tekskar@example.com¦070-174 06 39¦5 mars 2026¦1¦Trädgårdsrummet¦2 490,50 SEK¦2024-01-09 10:37
K9KK704¦Östen Lövbrant¦olovbrant@example.com¦070-174 06 17¦2 maj 2026¦4¦Sjörummet¦3 800,00 SEK¦2024-06-16 15:54
K8FH296¦Ragnar Åsmosse¦rasmosse@example.com¦070-174 06 18¦4 dec 2025¦2¦Sjörummet¦5 200,50 SEK¦2025-07-18 09:44
K3BF534¦Elof Furukulla¦efurukulla@example.com¦070-174 06 51¦5 aug 2026¦7¦Vinden¦8 540,50 SEK¦2024-07-04 09:00
K9BB302¦Folke Hasselklint¦fhasselklint@example.com¦070-174 06 08¦5 aug 2025¦1¦Vinden¦6 930,50 SEK¦2025-01-08 09:00
K4MT546¦Embla Åbrant¦eabrant@example.com¦+46 70 174 06 69¦5 mars 2025¦7¦Trädgårdsrummet¦4 270,50 SEK¦2025-04-24 10:00
K7HK760¦Ebba Hedskär¦ehedskar@example.com¦+46 70 174 06 85¦14 juni 2026¦4¦Lilla rummet¦1 400,00 SEK¦2024-03-06 08:49
K9TT585¦Åke Kvarnhage¦akvarnhage@example.com¦070-174 06 13¦12 juni 2026¦1¦Lilla rummet¦6 020,00 SEK¦2024-04-17 14:50`,
  },
];
