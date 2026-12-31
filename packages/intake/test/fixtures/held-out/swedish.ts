// The held-out swedish tables: whoever builds detection or matching does not read them.
import type { FixtureTable } from '../types.ts';

export const SWEDISH_HELD_OUT: FixtureTable[] = [
  {
    id: 'sv-14',
    group: 'swedish',
    name: 'Deltagarlista',
    type: 'person',
    columns: [
      'Namn',
      'Titel',
      'Telefon',
      'Mejladress',
      'Adress',
      'Födelsedatum',
      'Allergier',
      'Övrigt',
    ],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: 'job_title' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'text', field: null, note: 'a whole address in one column' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: 'birthday' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Åsa Hedskär¦Inköpare¦0701740632¦asa.hedskar@example.com¦Storgatan 95, 705 69 Örebro¦13 okt 1955¦¦Har flyttat till större lokal
Embla Furukulla¦Kundtjänst¦¦embla.furukulla@example.com¦Skolgatan 1, 799 58 Falun¦12 juni 1964¦Nötter¦
Ivar Åbrant¦Lagerchef¦0701740634¦ivar.abrant@example.com¦Kvarngatan 61, 502 17 Borås¦1 juni 1955¦¦
Alva Tallmyra¦Vd¦¦alva.tallmyra@example.com¦Stationsvägen 18, 973 76 Luleå¦27 feb 1980¦¦Ring helst på förmiddagen
Harald Askmyra¦Produktionschef¦0701740618¦harald.askmyra@example.com¦Tallstigen 38 B, 622 34 Visby¦13 maj 1970¦Laktos¦Föredrar korta mejl
Göran Hasselklint¦Receptionist¦0701740654¦goran.hasselklint@example.com¦Smedjegatan 112, 276 26 Ystad¦15 jan 1989¦¦Vill ha ny prislista
Siri Mossklint¦Säljare¦0701740670¦siri.mossklint@example.com¦Smedjegatan 72, 597 40 Motala¦¦¦Har handlat av oss förut
Ture Lingonhage¦Ekonomichef¦0701740674¦ture.lingonhage@example.com¦Smedjegatan 111 B, 655 25 Karlstad¦9 aug 1974¦Laktos¦Bad om referenser
Elof Dalbrant¦Butikschef¦0701740660¦elof.dalbrant@example.com¦Lärkvägen 8, 391 36 Kalmar¦22 aug 1957¦Laktos¦Återkommer efter semestern
Hedda Ängsbrant¦Driftledare¦¦hedda.angsbrant@example.com¦Tallstigen 37, 807 26 Gävle¦15 juli 1987¦¦Skicka broschyren igen
Åke Björkmyra¦Marknadsansvarig¦0701740610¦ake.bjorkmyra@example.com¦Industrivägen 3, 835 45 Östersund¦13 apr 1963¦Gluten¦
Astrid Örnkulla¦Projektledare¦0701740622¦astrid.ornkulla@example.com¦Storgatan 106, 358 17 Växjö¦10 maj 1961¦¦`,
  },
  {
    id: 'sv-15',
    group: 'swedish',
    name: 'Personal',
    type: 'person',
    columns: [
      'Anställningsnr',
      'Tilltalsnamn',
      'Efternamn',
      'Avdelning',
      'Befattning',
      'Direktnummer',
      'Mobilnr',
      'Fax',
      'E-post',
      'Anställd',
      'Hemadress',
      'Postnummer',
      'Bostadsort',
      'Vill ha nyhetsbrev',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'job_title' },
      { kind: 'phone', field: 'phone', note: 'one cell in 26 holds no number' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'empty', field: null, note: 'the type has no such field' },
      { kind: 'email', field: 'email' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: 'newsletter',
      },
    ],
    rows: `P204¦Arvid¦Lingonhage¦Lager¦Kundtjänst¦040-628 04 51¦070-174 06 32¦¦arvid.lingonhage@example.com¦2012-03-22¦Kvarngatan 37¦399 71¦Kalmar¦Ja
P205¦Greta¦Snöklint¦Ekonomi¦Produktionschef¦031-390 06 22¦070-174 06 52¦¦greta.snoklint@example.com¦2019-02-04¦Lärkvägen 77¦906 91¦Umeå¦Nej
P208¦Ylva¦Lövbrant¦Verkstad¦Projektledare¦031-390 06 37¦070-174 06 93¦¦ylva.lovbrant@example.com¦2019-09-08¦Smedjegatan 36¦354 18¦Växjö¦Ja
P212¦Sixten¦Fjällmyra¦Lager¦Ekonomichef¦031-390 06 11¦070-174 06 13¦¦sixten.fjallmyra@example.com¦2011-07-26¦Skolgatan 95¦798 89¦Falun¦Nej
P214¦Astrid¦Björkmyra¦Ekonomi¦Inköpare¦031-390 06 01¦070-174 06 26¦¦astrid.bjorkmyra@example.com¦2019-02-20¦Ängsvägen 104¦629 96¦Visby¦Ja
P216¦Alva¦Stenhage¦Verkstad¦Vd¦040-628 04 92¦070-174 06 20¦¦alva.stenhage@example.com¦2016-11-09¦Tallstigen 101¦273 94¦Ystad¦Ja
P219¦Göran¦Åbrant¦Verkstad¦Butikschef¦031-390 06 97¦070-174 06 64¦¦goran.abrant@example.com¦2010-10-05¦Lärkvägen 108 B¦596 53¦Motala¦Nej
P221¦Elof¦Hedskär¦Verkstad¦Säljare¦040-628 04 48¦070-174 06 47¦¦elof.hedskar@example.com¦2012-03-28¦Stationsvägen 57¦976 26¦Luleå¦Nej
P225¦Östen¦Almmyr¦Verkstad¦Receptionist¦031-390 06 62¦070-174 06 84¦¦osten.almmyr@example.com¦2023-09-01¦Björkvägen 17¦807 41¦Gävle¦Nej
P229¦Love¦Videkulla¦Lager¦Marknadsansvarig¦via växeln¦070-174 06 91¦¦love.videkulla@example.com¦2019-07-22¦Smedjegatan 68 B¦838 23¦Östersund¦Nej
P231¦Tuva¦Hasselklint¦Lager¦Lagerchef¦040-628 04 15¦070-174 06 54¦¦tuva.hasselklint@example.com¦2025-10-05¦Stationsvägen 67¦654 40¦Karlstad¦Nej
P234¦Åsa¦Furukulla¦Försäljning¦Driftledare¦040-628 04 79¦070-174 06 76¦¦asa.furukulla@example.com¦2011-11-28¦Ängsvägen 73¦507 35¦Borås¦Nej
P235¦Hjalmar¦Säveklint¦Lager¦Produktionschef¦08-465 004 49¦070-174 06 73¦¦hjalmar.saveklint@example.com¦2021-02-28¦Stationsvägen 23¦549 24¦Skövde¦Nej
P239¦Svea¦Ekskär¦Ekonomi¦Driftledare¦031-390 06 99¦070-174 06 72¦¦svea.ekskar@example.com¦2013-11-07¦Industrivägen 81¦701 95¦Örebro¦Nej
P241¦Torsten¦Granhage¦Försäljning¦Vd¦08-465 004 79¦070-174 06 68¦¦torsten.granhage@example.com¦2025-08-19¦Lärkvägen 34 B¦592 79¦Motala¦Nej
P242¦Linnéa¦Kvarnhage¦Försäljning¦Säljare¦040-628 04 42¦070-174 06 79¦¦linnea.kvarnhage@example.com¦2018-03-02¦Kvarngatan 79¦393 36¦Kalmar¦Nej
P244¦Tyra¦Strömkulla¦Ekonomi¦Projektledare¦031-390 06 90¦070-174 06 59¦¦tyra.stromkulla@example.com¦2018-12-11¦Södra gatan 75¦355 68¦Växjö¦Nej
P245¦Folke¦Mårdhage¦Ekonomi¦Ekonomichef¦040-628 04 65¦070-174 06 24¦¦folke.mardhage@example.com¦2021-07-19¦Industrivägen 26 B¦274 69¦Ystad¦Nej
P247¦Märta¦Dalbrant¦Lager¦Inköpare¦040-628 04 81¦070-174 06 29¦¦marta.dalbrant@example.com¦2009-07-17¦Storgatan 84 B¦973 70¦Luleå¦Nej
P250¦Embla¦Mossklint¦Verkstad¦Kundtjänst¦031-390 06 44¦070-174 06 66¦¦embla.mossklint@example.com¦2024-06-23¦Skolgatan 117¦808 80¦Gävle¦Nej
P251¦Åke¦Flodkulla¦Försäljning¦Butikschef¦040-628 04 59¦070-174 06 46¦¦ake.flodkulla@example.com¦2013-07-06¦Tallstigen 109¦507 53¦Borås¦Nej
P255¦Saga¦Rågmyra¦Försäljning¦Lagerchef¦040-628 04 38¦070-174 06 75¦¦saga.ragmyra@example.com¦2015-08-03¦Åkervägen 13¦839 19¦Östersund¦Ja
P259¦Ragnar¦Örnkulla¦Verkstad¦Receptionist¦040-628 04 91¦070-174 06 23¦¦ragnar.ornkulla@example.com¦2015-02-23¦Ängsvägen 3¦544 80¦Skövde¦Nej
P262¦Harald¦Sjöklint¦Lager¦Marknadsansvarig¦08-465 004 09¦070-174 06 40¦¦harald.sjoklint@example.com¦2015-04-03¦Björkvägen 27¦791 89¦Falun¦Nej
P263¦Hedda¦Tallmyra¦Lager¦Kundtjänst¦08-465 004 95¦070-174 06 36¦¦hedda.tallmyra@example.com¦2020-05-01¦Storgatan 93¦654 49¦Karlstad¦Nej
P266¦Vidar¦Näsmyra¦Ekonomi¦Marknadsansvarig¦08-465 004 40¦070-174 06 60¦¦vidar.nasmyra@example.com¦2012-04-18¦Åkervägen 111¦625 45¦Visby¦Nej`,
  },
  {
    id: 'sv-16',
    group: 'swedish',
    name: 'Bolagslista export',
    type: 'organisation',
    columns: [
      'ID',
      'Bolagsnamn',
      'Orgnr',
      'Verksamhetsområde',
      'Webb',
      'Anställda',
      'Årsomsättning',
      'Ort',
      'Etiketter',
      'Beskrivning',
      'Uppdaterad',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'choice', field: 'industry' },
      { kind: 'url', field: 'website' },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      { kind: 'number', format: { decimal: ',', thousands: ' ' }, field: 'turnover' },
      { kind: 'text', field: 'city' },
      { kind: 'multiChoice', format: { separator: '|' }, field: 'tags' },
      { kind: 'text', field: 'note' },
      {
        kind: 'dateTime',
        format: { date: 'yyyy-MM-dd HH:mm:ss' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `5002¦Askhaga Snickeri AB¦763395-9142¦Livsmedel¦www.askhaga-snickeri.example.com¦7¦23 231 000¦Karlstad¦Export¦Ring helst på förmiddagen¦2024-01-08 15:48:52
5005¦Fjällhaga Snickeri AB¦965707-8639¦Bygg¦www.fjallhaga-snickeri.example.com¦9¦42 449 000¦Umeå¦Partner|Export¦Återkommer efter semestern¦2025-07-12 11:38:09
5009¦Rönnkulla System AB¦962888-2839¦Livsmedel¦www.ronnkulla-system.example.com¦14¦30 904 000¦Gävle¦Prioriterad¦Bad om referenser¦2024-09-28 14:47:51
5011¦Mårdskäret Trädgård AB¦556934-3971¦Logistik¦www.mardskaret-tradgard.example.com¦3¦19 696 000¦Östersund¦Lokal¦Föredrar korta mejl¦2024-10-24 14:02:33
5013¦Rågkulla Tryckeri AB¦553195-8363¦Logistik¦www.ragkulla-tryckeri.example.com¦20¦34 215 000¦Kalmar¦Export|Partner|Prioriterad¦Träffades på höstmässan¦2025-04-26 11:05:41
5017¦Lingonmyr Textil¦962907-9012¦Bygg¦www.lingonmyr-textil.example.com¦9¦15 523 000¦Borås¦Export|Partner¦¦2024-08-15 16:24:18
5018¦Hedkulla Tryckeri HB¦966214-7984¦Programvara¦www.hedkulla-tryckeri.example.com¦31¦17 735 000¦Skövde¦Export¦Behöver svar i veckan¦2024-04-14 09:59:56
5021¦Hasselmyr Elteknik¦559513-5898¦Bygg¦www.hasselmyr-elteknik.example.com¦5¦37 405 000¦Visby¦Lokal|Prioriterad¦Skicka broschyren igen¦2025-03-16 17:30:44
5025¦Stenmyra Tryckeri HB¦766401-5473¦Livsmedel¦www.stenmyra-tryckeri.example.com¦5¦25 542 000¦Örebro¦Prioriterad|Lokal¦¦2025-10-11 16:59:18
5026¦Örnmossa Bageri AB¦768020-0444¦Livsmedel¦www.ornmossa-bageri.example.com¦31¦22 526 000¦Motala¦¦Har handlat av oss förut¦2024-10-26 14:32:45
5027¦Strandmyra Åkeri AB¦558730-3375¦Livsmedel¦www.strandmyra-akeri.example.com¦45¦16 531 000¦Falun¦Partner|Prioriterad|Export¦Pratar med styrelsen i juni¦2024-06-05 18:54:26
5029¦Furuskäret Livs¦766803-5750¦Logistik¦www.furuskaret-livs.example.com¦5¦61 277 000¦Ystad¦Export|Lokal|Partner¦Intresserad av årsavtal¦2024-09-04 08:12:01
5032¦Kvarnbranten Åkeri AB¦559436-6894¦Logistik¦www.kvarnbranten-akeri.example.com¦80¦32 101 000¦Växjö¦Export¦¦2024-10-19 13:29:08
5033¦Säveklint Elteknik AB¦962286-9750¦Programvara¦www.saveklint-elteknik.example.com¦9¦11 730 000¦Luleå¦Prioriterad¦¦2024-08-26 10:35:38
5035¦Lövhaga Bygg AB¦967420-2807¦Bygg¦www.lovhaga-bygg.example.com¦9¦19 334 000¦Växjö¦Partner|Prioriterad|Export¦¦2025-08-26 17:39:56
5039¦Tallmyra Tryckeri AB¦555871-0200¦Livsmedel¦www.tallmyra-tryckeri.example.com¦7¦27 713 000¦Östersund¦Prioriterad¦Skicka broschyren igen¦2025-03-03 16:42:03
5042¦Dalmossa Trädgård AB¦962596-1071¦Programvara¦www.dalmossa-tradgard.example.com¦45¦69 051 000¦Visby¦Prioriterad|Lokal|Partner¦Pratar med styrelsen i juni¦2024-07-08 12:58:54
5044¦Almbranten Åkeri¦559272-3656¦Livsmedel¦www.almbranten-akeri.example.com¦80¦35 537 000¦Falun¦Export¦Återkommer efter semestern¦2024-01-25 14:52:40
5045¦Björkmossa Snickeri AB¦553045-2962¦Programvara¦www.bjorkmossa-snickeri.example.com¦20¦44 119 000¦Borås¦¦Träffades på höstmässan¦2025-02-04 13:51:20
5047¦Snökulla Livs AB¦967937-4996¦Logistik¦www.snokulla-livs.example.com¦20¦58 440 000¦Karlstad¦Partner|Lokal|Export¦Bad om referenser¦2024-01-27 10:31:48
5051¦Källmossen Tryckeri AB¦558035-7727¦Programvara¦www.kallmossen-tryckeri.example.com¦3¦5 236 000¦Umeå¦Prioriterad|Partner¦Har handlat av oss förut¦2024-12-20 10:36:52
5053¦Norrskäret Åkeri AB¦963923-5760¦Logistik¦www.norrskaret-akeri.example.com¦45¦55 031 000¦Motala¦Prioriterad¦Föredrar korta mejl¦2025-10-16 13:41:29
5054¦Ängskulla Snickeri AB¦556438-2815¦Programvara¦www.angskulla-snickeri.example.com¦9¦983 000¦Luleå¦¦Behöver svar i veckan¦2025-11-15 08:36:35
5057¦Granhaga Bygg¦767828-5830¦Livsmedel¦www.granhaga-bygg.example.com¦3¦68 392 000¦Örebro¦¦Vill ha ny prislista¦2025-11-04 13:03:37
5060¦Sjöbranten Elteknik AB¦558577-5544¦Logistik¦www.sjobranten-elteknik.example.com¦31¦20 521 000¦Skövde¦Prioriterad¦Har flyttat till större lokal¦2025-05-04 18:05:31
5064¦Näskulla Snickeri AB¦963882-4592¦Logistik¦www.naskulla-snickeri.example.com¦7¦14 277 000¦Kalmar¦Partner|Prioriterad¦Ring helst på förmiddagen¦2025-01-12 12:36:08
5068¦Åsbranten Bageri AB¦962059-6605¦Livsmedel¦www.asbranten-bageri.example.com¦3¦47 843 000¦Gävle¦Partner|Export|Prioriterad¦Återkommer efter semestern¦2025-07-16 11:51:31
5070¦Älvkulla Livs AB¦763141-5439¦Bygg¦www.alvkulla-livs.example.com¦3¦46 522 000¦Ystad¦Lokal¦¦2024-05-25 15:03:06
5073¦Videmossen Bageri AB¦552606-5566¦Livsmedel¦www.videmossen-bageri.example.com¦9¦39 638 000¦Motala¦Partner|Export¦Intresserad av årsavtal¦2025-04-08 11:35:43
5075¦Västerklint Trädgård HB¦968900-4615¦Livsmedel¦www.vasterklint-tradgard.example.com¦9¦60 456 000¦Visby¦Partner|Prioriterad|Lokal¦Behöver svar i veckan¦2024-09-21 11:33:49`,
  },
  {
    id: 'sv-17',
    group: 'swedish',
    name: 'Samarbetspartners',
    type: 'organisation',
    columns: [
      'Bolag',
      'Organisationsnr',
      'Kontakt',
      'E-postadress',
      'Telefonnummer',
      'Besöksadress',
      'Postnr',
      'Stad',
      'Avtal t.o.m.',
      'Kommentarer',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      {
        kind: 'identifier',
        format: { decimal: '.' },
        field: 'number',
        note: 'written without the hyphen',
      },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: 'note' },
    ],
    rows: `Norrskäret Bageri¦7650494307¦Arvid Almmyr¦office@norrskaret-bageri.example.com¦08-465 004 84¦Södra gatan 85¦621 72¦Visby¦2026-06-20¦
Ängskulla Tryckeri HB¦7666432907¦Alva Furukulla¦info@angskulla-tryckeri.example.com¦08-465 004 94¦Stationsvägen 34¦398 60¦Kalmar¦2025-04-08¦Träffades på höstmässan
Askhaga Åkeri AB¦7633018156¦Hjalmar Ängsbrant¦info@askhaga-akeri.example.com¦040-628 04 72¦Industrivägen 43¦545 73¦Skövde¦2028-03-27¦Vill ha ny prislista
Näskulla Tryckeri AB¦9634384584¦Åke Videkulla¦kontakt@naskulla-tryckeri.example.com¦040-628 04 40¦Åkervägen 80 B¦834 10¦Östersund¦2026-05-08¦Pratar med styrelsen i juni
Lingonmyr Åkeri AB¦5583186432¦Vidar Åsmosse¦kontakt@lingonmyr-akeri.example.com¦031-390 06 03¦Industrivägen 80¦973 62¦Luleå¦2026-01-09¦
Tallmyra Snickeri AB¦5550993833¦Hedda Sjöklint¦office@tallmyra-snickeri.example.com¦040-628 04 41¦Storgatan 79¦596 28¦Motala¦2026-11-04¦
Mårdskäret System AB¦9622308771¦Harald Dalbrant¦kontakt@mardskaret-system.example.com¦08-465 004 91¦Industrivägen 32¦799 35¦Falun¦2028-03-24¦Behöver svar i veckan
Västerklint Trädgård AB¦9688314649¦Sixten Källbrant¦office@vasterklint-tradgard.example.com¦08-465 004 11¦Lärkvägen 18¦707 47¦Örebro¦2025-03-06¦
Strandmyra Bageri AB¦7655064485¦Östen Näsmyra¦kontakt@strandmyra-bageri.example.com¦040-628 04 18¦Storgatan 37 B¦806 51¦Gävle¦2027-04-25¦
Hedkulla System HB¦7668702778¦Ivar Askmyra¦office@hedkulla-system.example.com¦031-390 06 41¦Hamngatan 69¦359 16¦Växjö¦2027-07-27¦
Furuskäret System HB¦7628322063¦Astrid Hedskär¦office@furuskaret-system.example.com¦08-465 004 40¦Skolgatan 77¦504 37¦Borås¦2026-03-28¦Föredrar korta mejl
Björkmossa Bageri AB¦5590851864¦Ebba Kvarnhage¦office@bjorkmossa-bageri.example.com¦08-465 004 66¦Tallstigen 59 B¦658 53¦Karlstad¦2028-03-19¦Har handlat av oss förut`,
  },
  {
    id: 'sv-18',
    group: 'swedish',
    name: 'Säljtratt',
    type: 'sale',
    columns: [
      'Referens',
      'Affärsmöjlighet',
      'Företag',
      'Ordervärde',
      'Steg',
      'Sannolikhet',
      'Avslutsdatum',
      'Leadkälla',
      'Ansvarig',
      'Nästa steg',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'money', format: { decimal: ',', thousands: ' ', currency: 'SEK' }, field: 'amount' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: 'close_date' },
      { kind: 'choice', field: 'source' },
      { kind: 'email', field: 'owner' },
      { kind: 'text', field: null, note: 'the type has no such field' },
    ],
    rows: `S/702¦Kaffehörna¦Sjöbranten Tryckeri AB¦SEK 805\u00a0000¦Förlorad¦60¦27 mars 2025¦Rekommendation¦svea@example.com¦Vänta på besked
S/705¦Köksrenovering¦Snökulla Tryckeri¦SEK 49\u00a0000¦Förlorad¦40¦7 feb. 2026¦Webbplats¦embla@example.com¦Ring upp
S/708¦Ombyggnad av kontor¦Lövhaga Bygg AB¦SEK 119\u00a0000¦Vunnen¦10¦7 aug. 2026¦Rekommendation¦ragnar@example.com¦Kontrollera ritningar
S/710¦Ventilation i källaren¦Dalmossa Tryckeri HB¦SEK 494\u00a0000¦Offert¦20¦1 okt. 2025¦Webbplats¦embla@example.com¦Ring upp
S/713¦Skyltar till entrén¦Älvkulla Åkeri¦SEK 44\u00a0000¦Offert¦40¦9 nov. 2025¦Webbplats¦ragnar@example.com¦
S/717¦Solskydd¦Björkmossa Tryckeri AB¦SEK 205\u00a0000¦Ny¦40¦27 apr. 2026¦Webbplats¦embla@example.com¦Skicka offert
S/720¦Mattor till receptionen¦Norrskäret Bageri HB¦SEK 624\u00a0000¦Förlorad¦40¦6 nov. 2026¦Webbplats¦svea@example.com¦Kontrollera ritningar
S/724¦Flytt av maskiner¦Lingonmyr Tryckeri¦SEK 824\u00a0000¦Offert¦80¦9 okt. 2026¦Webbplats¦svea@example.com¦Ring upp
S/725¦Etikettskrivare¦Almbranten Textil AB¦SEK 435\u00a0000¦Förlorad¦60¦3 okt. 2025¦Webbplats¦ragnar@example.com¦Stäm av leverans
S/729¦Serviceavtal¦Säveklint Snickeri AB¦SEK 286\u00a0000¦Ny¦60¦28 sep. 2026¦Webbplats¦birk@example.com¦Vänta på besked
S/730¦Kylrum¦Videmossen Livs AB¦SEK 598\u00a0000¦Kvalificerad¦60¦13 maj 2025¦Rekommendation¦embla@example.com¦Skicka offert
S/731¦Monter till mässan¦Furuskäret Bygg AB¦SEK 758\u00a0000¦Förlorad¦40¦4 mars 2026¦Mässa¦embla@example.com¦Stäm av leverans
S/732¦Städavtal¦Näskulla Textil HB¦SEK 80\u00a0000¦Förlorad¦80¦13 nov. 2025¦Rekommendation¦embla@example.com¦
S/733¦Målning av fasad¦Rönnkulla Textil AB¦SEK 802\u00a0000¦Ny¦40¦21 juli 2026¦Webbplats¦birk@example.com¦Kontrollera ritningar
S/735¦Lastbrygga¦Granhaga Elteknik HB¦SEK 742\u00a0000¦Offert¦20¦3 mars 2026¦Mässa¦svea@example.com¦Kontrollera ritningar
S/736¦Ny webbutik¦Stenmyra Textil AB¦SEK 788\u00a0000¦Offert¦10¦1 jan. 2026¦Rekommendation¦birk@example.com¦Ring upp
S/738¦Hyllor till butiken¦Åsbranten Åkeri AB¦SEK 438\u00a0000¦Offert¦20¦26 sep. 2025¦Webbplats¦svea@example.com¦
S/740¦Trycksaker till våren¦Kvarnbranten Textil AB¦SEK 596\u00a0000¦Kvalificerad¦80¦4 juni 2026¦Rekommendation¦ragnar@example.com¦Kontrollera ritningar
S/742¦Årlig besiktning¦Tallmyra Elteknik HB¦SEK 701\u00a0000¦Ny¦60¦18 nov. 2026¦Rekommendation¦svea@example.com¦Skicka offert
S/745¦Mätning av buller¦Ängskulla Tryckeri HB¦SEK 857\u00a0000¦Förlorad¦80¦4 juni 2025¦Webbplats¦birk@example.com¦Kontrollera ritningar
S/749¦Takbyte¦Mårdskäret Livs HB¦SEK 674\u00a0000¦Ny¦20¦28 maj 2026¦Mässa¦birk@example.com¦Boka möte
S/751¦Arbetsbord¦Örnmossa Bageri HB¦SEK 479\u00a0000¦Förlorad¦40¦4 mars 2026¦Mässa¦birk@example.com¦Boka möte
S/754¦Provleverans förpackningar¦Strandmyra Åkeri AB¦SEK 717\u00a0000¦Förlorad¦10¦12 feb. 2025¦Webbplats¦birk@example.com¦Boka möte
S/757¦Belysning i verkstaden¦Askhaga Livs AB¦SEK 73\u00a0000¦Förlorad¦10¦22 mars 2025¦Mässa¦birk@example.com¦Ring upp
S/759¦Handskannrar¦Hasselmyr Tryckeri AB¦SEK 778\u00a0000¦Ny¦80¦18 nov. 2026¦Webbplats¦embla@example.com¦`,
  },
  {
    id: 'sv-19',
    group: 'swedish',
    name: 'Order 2025',
    type: 'sale',
    columns: [
      'Ordernr',
      'Avser',
      'Beställare',
      'Belopp exkl. moms',
      'Rabatt',
      'Affären stängd',
      'Fakturerad',
      'Säljare',
      'Notering',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', format: { decimal: ',', thousands: ' ' }, field: 'amount' },
      { kind: 'number', format: { decimal: ',' }, field: null, note: 'the type has no such field' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'close_date' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: null, note: 'users without e-mail addresses' },
      { kind: 'text', field: 'note' },
    ],
    rows: `8802¦Lastbrygga¦Norrskäret Bygg¦3 470,00¦7,5¦2025-04-04¦nej¦Ragnar Dalbrant¦
8805¦Solskydd¦Granhaga System HB¦51 197,72¦0¦2025-04-17¦nej¦Embla Askmyra¦Bad om referenser
8806¦Årlig besiktning¦Sjöbranten Textil AB¦41 739,28¦12,5¦2025-06-22¦ja¦Ragnar Dalbrant¦Vill ha ny prislista
8808¦Monter till mässan¦Strandmyra Livs¦49 294,65¦10¦2025-11-04¦nej¦Embla Askmyra¦Behöver svar i veckan
8809¦Arbetskläder¦Snökulla Tryckeri AB¦29 759,89¦2,5¦2025-10-18¦nej¦Ragnar Dalbrant¦
8810¦Mattor till receptionen¦Lingonmyr Elteknik HB¦59 718,86¦2,5¦2025-07-16¦ja¦Svea Lingonhage¦
8811¦Flytt av maskiner¦Dalmossa Elteknik AB¦47 433,38¦12,5¦2025-01-26¦nej¦Svea Lingonhage¦Har flyttat till större lokal
8815¦Takbyte¦Åsbranten Trädgård HB¦39 453,63¦7,5¦2025-04-09¦nej¦Embla Askmyra¦
8819¦Skyltar till entrén¦Björkmossa System¦15 733,61¦10¦2025-02-13¦ja¦Embla Askmyra¦Föredrar korta mejl
8821¦Hyllor till butiken¦Hasselmyr Livs AB¦4 887,68¦12,5¦2025-10-26¦ja¦Svea Lingonhage¦Återkommer efter semestern
8823¦Ny webbutik¦Rönnkulla Textil AB¦15 627,29¦5¦2025-02-07¦nej¦Embla Askmyra¦Har handlat av oss förut
8827¦Trycksaker till våren¦Lövhaga Bageri HB¦5 027,65¦5¦2025-09-10¦nej¦Ragnar Dalbrant¦Skicka broschyren igen
8828¦Utbildning i truckkörning¦Örnmossa Trädgård AB¦37 742,69¦0¦2025-06-23¦nej¦Ragnar Dalbrant¦Träffades på höstmässan
8832¦Etikettskrivare¦Säveklint Bageri¦34 526,50¦5¦2025-09-23¦nej¦Embla Askmyra¦`,
  },
  {
    id: 'sv-20',
    group: 'swedish',
    name: 'Inventarier',
    type: null,
    columns: [
      'Inventarienr',
      'Föremål',
      'Placering',
      'Inköpt',
      'Inköpspris',
      'Garanti',
      'Ansvarig',
      'Skick',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: null, note: 'the table has no type' },
      {
        kind: 'number',
        format: { decimal: ',', thousands: ' ' },
        field: null,
        note: 'the table has no type',
      },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'email', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
    ],
    rows: `INV-0034¦Pallyftare¦Konferensrum¦2023-01-12¦19 449,00¦Nej¦birk@example.com¦Bra
INV-0035¦Soffa¦Kök¦2023-01-15¦18 800,90¦Nej¦embla@example.com¦Trasigt
INV-0036¦Höj- och sänkbart bord¦Lager¦2017-09-15¦26 900,50¦Ja¦birk@example.com¦Nytt
INV-0040¦Bildskärm¦Kök¦2022-12-19¦11 726,50¦Ja¦embla@example.com¦Bra
INV-0043¦Router¦Reception¦2024-12-02¦6 252,90¦Nej¦birk@example.com¦Trasigt
INV-0044¦Skrivare¦Lager¦2020-01-26¦7 164,50¦Ja¦birk@example.com¦Slitet
INV-0046¦Handskanner¦Reception¦2019-08-10¦18 933,50¦Ja¦birk@example.com¦Nytt
INV-0050¦Kaffemaskin¦Konferensrum¦2025-10-21¦4 332,90¦Nej¦svea@example.com¦Trasigt
INV-0052¦Bärbar dator¦Konferensrum¦2022-11-26¦10 476,90¦Nej¦embla@example.com¦Bra
INV-0053¦Kylskåp¦Lager¦2025-06-28¦8 173,50¦Ja¦svea@example.com¦Trasigt
INV-0055¦Projektor¦Reception¦2024-09-21¦2 390,90¦Nej¦embla@example.com¦Slitet
INV-0056¦Verktygsskåp¦Reception¦2020-10-20¦20 496,00¦Ja¦svea@example.com¦Slitet`,
  },
];
