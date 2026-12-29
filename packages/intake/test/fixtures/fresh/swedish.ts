// Fresh tables with Swedish headers and values, made without sight of the code that will be measured on them.
// Invented data; headers and expectations are written by hand. Never change a table once it has been measured.
import type { FixtureTable } from '../types.ts';

export const SWEDISH_FRESH: FixtureTable[] = [
  {
    id: 'fresh-sv-01',
    group: 'swedish',
    name: 'Anmälda sommarläger',
    type: 'person',
    columns: [
      'Nr',
      'Namn',
      'Ålder',
      'Bostadsadress',
      'Postnr',
      'Ort',
      'Telefon',
      'Mejl',
      'Anhörig',
      'Anhörigs telefon',
      'Allergier',
      'Betalt',
    ],
    expect: [
      {
        kind: 'identifier',
        format: { decimal: '.' },
        field: null,
        note: 'a running number of the list',
      },
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'an age, not a birthday' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'text', field: null, note: 'another person' },
      { kind: 'phone', field: null, note: 'the number of another person' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `1¦Inger Lundvarg¦11¦Lärkvägen 38¦865 88¦Göteborg¦040-628 04 77¦lundvarg.familj@example.com¦Oskar Lundvarg¦070-174 06 37¦laktos¦Ja
2¦Cecilia Sjöwalld¦14¦Fabriksgatan 32¦451 57¦Lund¦040-628 04 47¦sjowalld.familj@example.com¦Roland Sjöwalld¦070-174 06 06¦¦Ja
3¦Henrik Melinder¦9¦Fabriksgatan 48 A¦545 33¦Kiruna¦040-628 04 40¦melinder.familj@example.com¦Agneta Melinder¦070-174 06 89¦¦Nej
4¦Nils-Erik Zetterqvarn¦12¦Östra Ringvägen 58 A¦958 77¦Skellefteå¦08-465 004 84¦zetterqvarn.familj@example.com¦Elsa-Karin Zetterqvarn¦070-174 06 43¦¦Nej
5¦Sanna Wallentorp¦14¦Fabriksgatan 88¦574 81¦Mora¦08-465 004 99¦wallentorp.familj@example.com¦Cecilia Wallentorp¦070-174 06 65¦Pälsdjur¦Ja
6¦Roland Åkerlind¦13¦Kyrkogatan 47¦571 64¦Mölndal¦¦akerlind.familj@example.com¦Viggo Åkerlind¦070-174 06 30¦gluten¦Ja
7¦Oskar Rosenhed¦13¦Östra Ringvägen 75B¦338 30¦Nyköping¦040-628 04 79¦rosenhed.familj@example.com¦Lennart Rosenhed¦070-174 06 48¦¦Nej
8¦Ulrika Bergvallius¦14¦Bangårdsgatan 25 A¦781 30¦Västerås¦031-390 06 87¦bergvallius.familj@example.com¦Nils-Erik Bergvallius¦070-174 06 23¦¦Ja
9¦Yasmin Rydhäll¦14¦Nygatan 26¦791 25¦Norrköping¦040-628 04 29¦rydhall.familj@example.com¦Tobias Rydhäll¦070-174 06 25¦Bi- och getingstick¦Nej
10¦Tobias Vikander¦10¦Östra Ringvägen 53¦294 54¦Halmstad¦040-628 04 91¦vikander.familj@example.com¦Sanna Vikander¦070-174 06 21¦Nötter¦Nej
11¦Bosse Hossini¦12¦Kyrkogatan 6¦536 85¦Uppsala¦040-628 04 13¦hossini.familj@example.com¦Henrik Hossini¦070-174 06 80¦¦Ja
12¦Elsa-Karin Norrbystad¦14¦Kyrkogatan 36B¦736 45¦Trollhättan¦040-628 04 57¦norrbystad.familj@example.com¦Jonatan Norrbystad¦070-174 06 67¦¦Ja
13¦Kajsa Palmkvist¦14¦Lärkvägen 83¦499 35¦Nyköping¦031-390 06 18¦palmkvist.familj@example.com¦Gunvor Palmkvist¦070-174 06 34¦gluten¦Ja`,
  },
  {
    id: 'fresh-sv-02',
    group: 'swedish',
    name: 'personalregister_uttag',
    type: 'person',
    columns: [
      'Anställningsnr',
      'Tilltalsnamn',
      'Efternamn',
      'Födelsedatum',
      'Tjänst',
      'Avdelning',
      'Jobbmejl',
      'Jobbmobil',
      'Direktnr',
      'Anställd fr.o.m.',
      'Hemadress',
      'Postnummer',
      'Postort',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'birthday' },
      { kind: 'text', field: 'job_title' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'phone', field: 'phone' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
    ],
    rows: `1054¦Tobias¦Melinder¦1996-02-01¦Städare¦Kontor¦tobias.melinder@example.com¦070-174 06 08¦08-465 004 63¦1998-08-18¦Prästgårdsvägen 19¦359 26¦Nyköping
1059¦Bosse¦Nyqvistad¦1998-03-14¦Löneadministratör¦Produktion¦bosse.nyqvistad@example.com¦070-174 06 95¦08-465 004 93¦2024-02-25¦Lärkvägen 88B¦398 87¦Göteborg
1081¦Sanna¦Kronvik¦1980-02-13¦Truckförare¦Kök¦sanna.kronvik@example.com¦070-174 06 13¦08-465 004 49¦2017-01-23¦Östra Ringvägen 16B¦830 54¦Uppsala
1101¦Gunvor¦Sjöwalld¦1989-05-10¦Elektriker¦Produktion¦gunvor.sjowalld@example.com¦070-174 06 42¦08-465 004 33¦2025-10-02¦Kyrkogatan 49 A¦351 40¦Kiruna
1105¦Oskar¦Öhrnberg¦1996-10-01¦Kock¦Kök¦oskar.ohrnberg@example.com¦070-174 06 71¦08-465 004 37¦2003-10-08¦Nygatan 65¦591 33¦Lund
1106¦Agneta¦Hossini¦1972-11-01¦Montör¦Service¦agneta.hossini@example.com¦070-174 06 24¦¦2010-12-08¦Nygatan 56¦837 77¦Trollhättan
1107¦Didrik¦Lundvarg¦1999-08-22¦Arbetsledare¦Lager¦didrik.lundvarg@example.com¦¦08-465 004 19¦2010-09-12¦Nygatan 9¦577 16¦Mölndal
1112¦Inger¦Wallentorp¦1976-06-26¦Montör¦Service¦inger.wallentorp@example.com¦070-174 06 87¦¦2010-10-01¦Prästgårdsvägen 28¦279 25¦Västerås
1125¦Roland¦Sandelund¦1978-02-03¦Lagerarbetare¦Lager¦roland.sandelund@example.com¦070-174 06 96¦08-465 004 80¦2022-03-24¦Bangårdsgatan 71¦908 87¦Halmstad
1145¦Henrik¦Zetterqvarn¦1965-10-12¦IT-tekniker¦Kontor¦henrik.zetterqvarn@example.com¦070-174 06 22¦08-465 004 91¦2012-08-05¦Kyrkogatan 56 A¦349 84¦Mora
1166¦Lennart¦Hagströmer¦1986-11-19¦Arbetsledare¦Kök¦lennart.hagstromer@example.com¦070-174 06 49¦¦2016-02-22¦Fabriksgatan 27B¦930 62¦Skellefteå
1172¦Ulrika¦Rosenhed¦2003-08-10¦Kock¦Kök¦ulrika.rosenhed@example.com¦070-174 06 83¦¦2009-09-11¦Kyrkogatan 15¦699 25¦Norrköping
1174¦Fredrik¦Palmkvist¦1966-01-11¦Truckförare¦Lager¦fredrik.palmkvist@example.com¦070-174 06 64¦08-465 004 59¦2025-08-14¦Bangårdsgatan 13 A¦869 52¦Västerås
1187¦Cecilia¦Tegnefors¦1997-04-24¦Städare¦Produktion¦cecilia.tegnefors@example.com¦070-174 06 99¦08-465 004 60¦2020-06-01¦Kanalgatan 70¦691 83¦Nyköping`,
  },
  {
    id: 'fresh-sv-03',
    group: 'swedish',
    name: 'Leverantörsregister',
    type: 'organisation',
    columns: [
      'Lev.nr',
      'Leverantör',
      'Orgnummer',
      'Bankgiro',
      'Besöksadress',
      'Postnr',
      'Stad',
      'Växel',
      'Mejladress',
      'Hemsida',
      'Betalningsvillkor',
      'F-skatt',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'identifier', field: null, note: 'an account for payments' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'url', field: 'website' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `21¦Brunnsta Golv AB¦556117-6362¦5104-1171¦Fabriksgatan 83 A¦860 40¦Lund¦08-465 004 95¦kontakt@brunnstagolv.example.com¦https://brunnstagolv.example.com¦30 dagar netto¦Nej
23¦Hjortsjö Data AB¦556544-7897¦5486-7041¦Prästgårdsvägen 26¦635 72¦Uppsala¦040-628 04 57¦kontakt@hjortsjodata.example.com¦https://hjortsjodata.example.com¦30 dagar netto¦Ja
28¦Vassrike Fisk AB¦559025-6474¦5872-8884¦Fabriksgatan 80¦441 64¦Mora¦08-465 004 59¦kontakt@vassrikefisk.example.com¦¦30 dagar netto¦Ja
32¦Tornby Frakt AB¦557373-2470¦5479-9773¦Kanalgatan 16¦309 75¦Skellefteå¦040-628 04 14¦faktura@tornbyfrakt.example.com¦https://tornbyfrakt.example.com¦förskott¦Ja
35¦Granviks Måleri AB¦558725-8246¦5937-6463¦Östra Ringvägen 19¦569 18¦Nyköping¦08-465 004 08¦kontakt@granviksmaleri.example.com¦https://granviksmaleri.example.com¦30 dagar netto¦Ja
37¦Aspnäs Elmontage¦556422-8510¦5367-9467¦Fabriksgatan 40¦366 78¦Mölndal¦08-465 004 07¦faktura@aspnaselmontage.example.com¦https://aspnaselmontage.example.com¦30 dagar netto¦Ja
43¦Kvist & Co HB¦559149-7005¦5429-9367¦Åsvägen 28¦812 67¦Västerås¦08-465 004 74¦info@kvist.example.com¦https://kvist.example.com¦förskott¦Nej
49¦Pilängens Plåt¦559266-6035¦5544-9665¦Kanalgatan 84¦261 73¦Norrköping¦040-628 04 17¦info@pilangensplat.example.com¦¦20 dagar¦Ja
53¦Ödetorp Betong AB¦558156-3590¦5337-7937¦Skolgatan 64¦331 23¦Göteborg¦040-628 04 42¦kontakt@odetorpbetong.example.com¦https://odetorpbetong.example.com¦förskott¦Nej
55¦Lilla Ostboden¦557935-8421¦5106-5439¦Prästgårdsvägen 10B¦475 39¦Trollhättan¦031-390 06 79¦kontakt@lillaostboden.example.com¦https://lillaostboden.example.com¦förskott¦Ja
56¦Siktens Cykel¦558671-4904¦5326-2682¦Kanalgatan 34¦856 79¦Kiruna¦040-628 04 97¦kontakt@siktenscykel.example.com¦https://siktenscykel.example.com¦förskott¦Nej
58¦Nordanå Kodverk AB¦558310-9220¦5197-7101¦Östra Ringvägen 30¦669 90¦Halmstad¦08-465 004 58¦faktura@nordanakodverk.example.com¦¦10 dagar netto¦Nej
61¦Havrebäcks Kvarn¦557043-5231¦5353-7981¦Kanalgatan 74¦612 95¦Halmstad¦040-628 04 72¦order@havrebackskvarn.example.com¦¦10 dagar netto¦Ja`,
  },
  {
    id: 'fresh-sv-04',
    group: 'swedish',
    name: 'besökslista',
    type: 'organisation',
    columns: [
      'Kund',
      'Bransch',
      'Kontaktperson',
      'Titel',
      'Direktnummer',
      'Kontaktens mejl',
      'Ort',
      'Webb',
      'Antal anst.',
      'Omsättning',
      'Senaste besök',
      'Att tänka på',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: 'industry' },
      { kind: 'text', field: null, note: 'a person at the firm' },
      { kind: 'text', field: null, note: 'the title of the contact person' },
      { kind: 'phone', field: null, note: 'the number of the contact person' },
      { kind: 'email', field: null, note: 'the address of the contact person' },
      { kind: 'text', field: 'city' },
      { kind: 'url', field: 'website' },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      {
        kind: 'money',
        format: { decimal: ',', thousands: ' ', currency: 'kr' },
        field: 'turnover',
      },
      {
        kind: 'date',
        format: { date: 'd MMM yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: 'note' },
    ],
    rows: `Brunnsta Golv AB¦Programvara¦Ulrika Ekbladh¦Inköpschef¦070-174 06 18¦ulrika@brunnstagolv.example.com¦Lund¦www.brunnstagolv.example.com¦2¦3 600 000 kr¦27 december 2023¦
Vassrike Fisk AB¦Logistik¦Pernilla Wallentorp¦vd¦070-174 06 85¦pernilla@vassrikefisk.example.com¦Norrköping¦www.vassrikefisk.example.com¦18¦32 400 000 kr¦26 januari 2023¦
Siktens Cykel¦Detaljhandel¦Nils-Erik Dahlgärde¦Ekonomiansvarig¦070-174 06 46¦nils@siktenscykel.example.com¦Kiruna¦www.siktenscykel.example.com¦7¦6 300 000 kr¦24 december 2023¦
Mellgrens Möbler¦Detaljhandel¦Lennart Forsnäs¦ägare¦070-174 06 64¦lennart@mellgrensmobler.example.com¦Uppsala¦www.mellgrensmobler.example.com¦7¦19 600 000 kr¦14 november 2023¦vill se prover
Hjortsjö Data AB¦Programvara¦Didrik Rydhäll¦vd¦070-174 06 06¦didrik@hjortsjodata.example.com¦Skellefteå¦www.hjortsjodata.example.com¦7¦12 600 000 kr¦6 juli 2024¦fika ingår
Pilängens Plåt¦Livsmedel¦Oskar Zetterqvarn¦¦070-174 06 21¦¦Nyköping¦www.pilangensplat.example.com¦4¦8 000 000 kr¦22 januari 2024¦
Ödetorp Betong AB¦Detaljhandel¦Gunvor Palmkvist¦Platschef¦070-174 06 03¦¦Halmstad¦www.odetorpbetong.example.com¦2¦4 400 000 kr¦25 november 2024¦
Granviks Måleri AB¦Livsmedel¦Malin Sjöwalld¦Inköpschef¦070-174 06 67¦malin@granviksmaleri.example.com¦Göteborg¦www.granviksmaleri.example.com¦7¦7 000 000 kr¦6 juli 2024¦
Kvist & Co HB¦Programvara¦Tobias Hagströmer¦ägare¦070-174 06 25¦tobias@kvist.example.com¦Mölndal¦www.kvist.example.com¦18¦34 200 000 kr¦18 juni 2023¦
Tornby Frakt AB¦Bygg¦Fredrik Tegnefors¦vd¦070-174 06 19¦¦Trollhättan¦¦18¦25 200 000 kr¦20 september 2024¦
Havrebäcks Kvarn¦Programvara¦Bosse Sandelund¦Platschef¦070-174 06 82¦bosse@havrebackskvarn.example.com¦Mora¦www.havrebackskvarn.example.com¦12¦30 000 000 kr¦8 april 2023¦Stänger 15 på fredagar
Lilla Ostboden¦Detaljhandel¦Roland Nyqvistad¦vd¦070-174 06 00¦roland@lillaostboden.example.com¦Västerås¦www.lillaostboden.example.com¦2¦5 600 000 kr¦20 juni 2025¦
Nordanå Kodverk AB¦Detaljhandel¦Agneta Lundvarg¦Ekonomiansvarig¦070-174 06 54¦agneta@nordanakodverk.example.com¦Mölndal¦www.nordanakodverk.example.com¦4¦11 200 000 kr¦22 april 2025¦Missnöjd med frakten
Aspnäs Elmontage¦Bygg¦Elsa-Karin Hossini¦Platschef¦070-174 06 23¦elsa@aspnaselmontage.example.com¦Skellefteå¦www.aspnaselmontage.example.com¦12¦16 800 000 kr¦5 januari 2025¦Parkering på baksidan`,
  },
  {
    id: 'fresh-sv-05',
    group: 'swedish',
    name: 'Offerter',
    type: 'sale',
    columns: [
      'Offertnr',
      'Rubrik',
      'Beställare',
      'Summa exkl. moms',
      'Status',
      'Chans i %',
      'Giltig t.o.m.',
      'Väntat avslut',
      'Säljare',
      'Kanal',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', format: { decimal: ',', thousands: ' ' }, field: 'amount' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'how long the offer stands',
      },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'close_date' },
      { kind: 'choice', field: null, note: 'names of colleagues, no addresses' },
      { kind: 'choice', field: 'source' },
    ],
    rows: `O25004¦Skyltar, etapp 2¦Havrebäcks Kvarn¦84 000,00¦Kvalificerad¦25¦2025-03-17¦¦Roland T¦Telefon
O25008¦Byte av fönster¦Brunnsta Golv AB¦69 200,50¦Ny¦¦2025-11-06¦2026-11-22¦Roland T¦Webb
O25009¦Ramavtal 2026¦Granviks Måleri AB¦42 500,50¦Offert skickad¦¦2025-09-03¦2025-02-27¦Malin K¦Telefon
O25011¦Målning trapphus¦Tornby Frakt AB¦151 500,00¦Kvalificerad¦50¦2025-05-11¦¦Malin K¦Telefon
O25013¦Kylrum, etapp 2¦Gråstens Åkeri AB¦73 400,00¦Förlorad¦0¦2025-01-25¦¦Malin K¦Webb
O25016¦Belysning lager, etapp 3¦Pilängens Plåt¦222 200,50¦Ny¦90¦2025-06-01¦2025-05-21¦Malin K¦
O25017¦Hyra av lift, etapp 3¦Bruksgårdens Café¦200 800,00¦Förlorad¦0¦2025-09-23¦2025-11-10¦Viggo¦Telefon
O25020¦Ny entré¦Enebackens Förskola¦3 700,00¦Vunnen¦100¦2025-12-04¦2025-07-22¦Roland T¦Mässa
O25021¦Serviceavtal, etapp 2¦Kvist & Co HB¦204 200,00¦Offert skickad¦25¦2025-08-02¦2026-11-01¦Malin K¦Rekommendation
O25022¦Solceller, etapp 1¦Ödetorp Betong AB¦226 400,00¦Offert skickad¦25¦2025-04-14¦2025-01-22¦Malin K¦Rekommendation
O25023¦Takbyte lada¦Aspnäs Elmontage¦110 900,00¦Ny¦70¦2025-08-18¦2025-10-25¦Viggo¦Telefon
O25026¦Ventilation kök¦Klockarens Bageri¦54 200,50¦Offert skickad¦30¦2025-01-10¦2026-02-19¦Viggo¦Mässa
O25028¦Golvslipning¦Isbjörnens Kyl AB¦39 400,50¦Vunnen¦100¦2025-06-24¦2025-08-26¦Viggo¦Telefon
O25030¦Larm och lås, etapp 3¦Siktens Cykel¦22 500,00¦Vunnen¦100¦2025-02-09¦2025-02-18¦Malin K¦Telefon
O25033¦Byte av fönster¦Vassrike Fisk AB¦71 400,00¦Offert skickad¦10¦2025-08-25¦2025-05-22¦Malin K¦Webb
O25034¦Ramavtal 2026¦Mellgrens Möbler¦212 500,00¦Offert skickad¦90¦2025-05-10¦2025-12-17¦Roland T¦Rekommendation
O25038¦Kylrum¦Hjortsjö Data AB¦79 100,50¦Vunnen¦100¦2025-11-05¦2026-05-01¦Roland T¦Telefon
O25039¦Takbyte lada, etapp 3¦Lilla Ostboden¦136 800,00¦Kvalificerad¦10¦2025-09-10¦2025-09-16¦Malin K¦Rekommendation
O25042¦Golvslipning¦Nordanå Kodverk AB¦254 500,50¦Förlorad¦0¦2025-02-15¦2026-03-21¦Roland T¦Mässa
O25043¦Skyltar¦Lilla Ostboden¦167 000,00¦Offert skickad¦50¦2025-07-07¦¦Malin K¦Webb
O25047¦Målning trapphus¦Siktens Cykel¦238 000,00¦Vunnen¦100¦2025-02-20¦2025-09-17¦Malin K¦Rekommendation
O25050¦Ventilation kök¦Aspnäs Elmontage¦15 000,00¦Vunnen¦100¦2025-10-09¦2026-04-13¦Viggo¦Telefon
O25054¦Larm och lås¦Brunnsta Golv AB¦186 200,50¦Förlorad¦0¦2025-09-20¦2026-05-06¦Malin K¦Rekommendation
O25056¦Serviceavtal¦Nordanå Kodverk AB¦5 600,50¦Ny¦70¦2025-07-18¦2026-06-06¦Roland T¦
O25058¦Hyra av lift¦Mellgrens Möbler¦8 700,00¦Vunnen¦100¦2025-01-15¦2026-03-25¦Viggo¦Webb
O25061¦Solceller¦Hjortsjö Data AB¦83 900,50¦Offert skickad¦90¦2025-01-07¦2026-06-02¦Viggo¦Rekommendation
O25062¦Ny entré, etapp 2¦Gråstens Åkeri AB¦114 500,00¦Offert skickad¦90¦2025-08-01¦2025-04-11¦Viggo¦
O25063¦Belysning lager¦Isbjörnens Kyl AB¦134 700,50¦Ny¦¦2025-08-05¦2026-08-14¦Roland T¦Telefon`,
  },
  {
    id: 'fresh-sv-06',
    group: 'swedish',
    name: 'affärer våren',
    type: 'sale',
    columns: [
      'Vad det gäller',
      'Bolag',
      'Kontakt',
      'Ordervärde',
      'Läge',
      'Ansvarig säljare',
      'Avslutad',
      'Hur hittade de oss',
      'Övrigt',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'money', format: { decimal: ',', thousands: ' ', currency: 'kr' }, field: 'amount' },
      { kind: 'text', field: 'stage' },
      { kind: 'email', field: 'owner' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: 'close_date' },
      { kind: 'text', field: 'source' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Webbutik¦Mellgrens Möbler¦Lennart Nyqvistad¦40 600,00 kr¦förlorad¦roland.tegnefors@example.com¦10 juni 2025¦via Malin¦Återkommer nog i höst
Lunchavtal¦Siktens Cykel¦Ulrika Bergvallius¦46 950,00 kr¦vunnen¦malin.kronvik@example.com¦2 februari 2025¦¦
Städning kontor¦Nordanå Kodverk AB¦Yasmin Öhrnberg¦70 900,00 kr¦vunnen¦roland.tegnefors@example.com¦23 maj 2025¦via Malin¦Ring inte före nio
Utbildning ställning¦Ödetorp Betong AB¦Oskar Lundvarg¦55 400,00 kr¦Vunnen¦roland.tegnefors@example.com¦24 januari 2025¦rekommendation¦
Truckhyra tre månader¦Kvist & Co HB¦Elsa-Karin Rydhäll¦51 850,00 kr¦Vunnen¦roland.tegnefors@example.com¦21 juni 2025¦Telefonsamtal¦Vill ha delbetalning
Reparation kyldisk¦Tornby Frakt AB¦¦18 600,00 kr¦Vunnen¦roland.tegnefors@example.com¦4 mars 2025¦rekommendation¦
Nytt kassasystem¦Vassrike Fisk AB¦Inger Tegnefors¦67 650,00 kr¦förlorad¦viggo.rydhall@example.com¦21 maj 2025¦Telefonsamtal¦
2 st lastbryggor¦Lilla Ostboden¦Didrik Zetterqvarn¦90 900,00 kr¦ny¦roland.tegnefors@example.com¦¦Mässa¦Leverans tidigast vecka 20
Etiketter 20 000 st¦Havrebäcks Kvarn¦¦52 300,00 kr¦ny¦viggo.rydhall@example.com¦¦via Malin¦Avtal finns i pärmen
byte av portar¦Granviks Måleri AB¦¦17 750,00 kr¦vunnen¦roland.tegnefors@example.com¦4 mars 2025¦Webbplats¦
Reklamskyltar¦Pilängens Plåt¦Tobias Norrbystad¦56 150,00 kr¦förlorad¦viggo.rydhall@example.com¦13 april 2025¦Telefonsamtal¦
Packmaterial vår¦Aspnäs Elmontage¦¦75 400,00 kr¦förlorad¦malin.kronvik@example.com¦13 februari 2025¦via Malin¦priset pressat
Cykelställ till skolan¦Hjortsjö Data AB¦Kajsa Sjöwalld¦57 250,00 kr¦vunnen¦viggo.rydhall@example.com¦23 maj 2025¦rekommendation¦Leverans tidigast vecka 20`,
  },
  {
    id: 'fresh-sv-07',
    group: 'swedish',
    name: 'Kursutbud HT25',
    type: null,
    columns: [
      'Kurskod',
      'Kursnamn',
      'Startdatum',
      'Tid',
      'Tillfällen',
      'Lokal',
      'Kursledare',
      'Platser',
      'Avgift',
      'Beskrivning',
    ],
    expect: [
      { kind: 'identifier', field: null },
      { kind: 'text', field: null },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: null },
      { kind: 'text', field: null },
      { kind: 'number', format: { decimal: '.' }, field: null },
      { kind: 'text', field: null },
      { kind: 'text', field: null },
      { kind: 'number', format: { decimal: '.' }, field: null },
      { kind: 'money', format: { decimal: ',', thousands: ' ', currency: 'kr' }, field: null },
      { kind: 'longText', field: null },
    ],
    rows: `KER-1¦Keramik nybörjare¦2025-10-24¦18.00-20.30¦2¦Slöjdsalen¦Didrik Ekbladh¦8¦700 kr¦Drejning och glasyr.⏎Lera ingår.
KER-2¦Keramik fortsättning¦2025-09-21¦10-15¦8¦Sal 3¦Malin Rydhäll¦14¦1 550 kr¦För dig som gått nybörjarkursen.
SPA-1¦Spanska A1¦2025-09-01¦18.00-20.30¦10¦Sal 3¦Cecilia Öhrnberg¦8¦450 kr¦Bok köps separat.
SPA-2¦Spanska A2¦2025-10-24¦19-21¦2¦Aulan¦Nils-Erik Hagströmer¦8¦1 900 kr¦
TRÄ-1¦Snickra en pall¦2025-11-22¦17.30-19.00¦10¦Ateljén¦Pernilla Åkerlind¦8¦1 350 kr¦Ta med hörselskydd.⏎Verktyg finns.
VÄV-1¦Vävstuga¦2025-11-13¦18.00-20.30¦1¦Köket¦Lennart Zetterqvarn¦8¦2 350 kr¦Öppen verkstad med handledning
FOT-1¦Foto med mobilen¦2025-10-24¦10-15¦2¦Sal 3¦Elsa-Karin Palmkvist¦8¦900 kr¦
BAK-1¦Surdeg¦2025-10-23¦17.30-19.00¦6¦Sal 3¦Fredrik Rosenhed¦14¦700 kr¦Två kvällar
BAK-2¦Julbröd¦2025-10-04¦19-21¦6¦Ateljén¦Viggo Vikander¦10¦1 900 kr¦
GIT-1¦Gitarr i grupp¦2025-10-05¦18.00-20.30¦1¦Aulan¦Agneta Sandelund¦10¦1 500 kr¦Egen gitarr krävs
ODL-1¦Odla på balkong¦2025-10-22¦10-15¦10¦Slöjdsalen¦Ulrika Forsnäs¦8¦1 950 kr¦Frön ingår
KÖR-1¦Kör för alla¦2025-10-25¦18.00-20.30¦2¦Köket¦Oskar Wallentorp¦20¦1 600 kr¦`,
  },
];
