// Tables as they come from real life: two languages, capitals, no headers, two notations.
// Invented data; headers and expectations are written by hand.
import type { FixtureTable } from '../types.ts';

export const MIXED: FixtureTable[] = [
  {
    id: 'mx-01',
    group: 'mixed',
    name: 'KONTAKTLISTA',
    type: 'person',
    columns: [
      'FÖRNAMN',
      'EFTERNAMN ',
      'E-MAIL',
      'TEL ',
      'MOBIL',
      'ADDR 1',
      'ZIP',
      'ORT ',
      'column_9',
      'HANDLED BY',
    ],
    expect: [
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      {
        kind: 'boolean',
        format: { trueValues: ['ja'], falseValues: ['nej'] },
        field: null,
        note: 'the person would have to ask',
      },
      { kind: 'email', field: null, note: 'the address of a colleague' },
    ],
    rows: `Harald¦Strömkulla¦harald.stromkulla@example.com¦031-390 06 69¦0701740696¦Södra gatan 96¦591 17¦Motala¦nej¦tuva@example.com
Hedda¦Sjöklint¦hedda.sjoklint@example.com¦08-465 004 81¦0701740612¦Södra gatan 80¦276 76¦Ystad¦ja¦tuva@example.com
Ture¦Åbrant¦ture.abrant@example.com¦031-390 06 59¦0701740606¦Södra gatan 85¦839 49¦Östersund¦ja¦tuva@example.com
Vidar¦Furukulla¦vidar.furukulla@example.com¦040-628 04 07¦0701740670¦Hamngatan 106 B¦978 70¦Luleå¦ja¦tuva@example.com
Greta¦Kvarnhage¦greta.kvarnhage@example.com¦031-390 06 30¦0701740621¦Smedjegatan 8¦541 32¦Skövde¦ja¦ivar@example.com
Hjalmar¦Lövbrant¦hjalmar.lovbrant@example.com¦040-628 04 70¦0701740653¦Hamngatan 5¦706 61¦Örebro¦ja¦ivar@example.com
Signe¦Säveklint¦signe.saveklint@example.com¦08-465 004 99¦0701740632¦Smedjegatan 7¦358 33¦Växjö¦nej¦ivar@example.com
Folke¦Näsmyra¦folke.nasmyra@example.com¦040-628 04 31¦0701740628¦Kvarngatan 105¦802 84¦Gävle¦ja¦ivar@example.com
Birk¦Videkulla¦birk.videkulla@example.com¦040-628 04 50¦0701740622¦Hamngatan 84¦621 58¦Visby¦ja¦ivar@example.com
Ivar¦Granhage¦ivar.granhage@example.com¦031-390 06 41¦0701740637¦Kvarngatan 10 B¦798 79¦Falun¦nej¦tuva@example.com
Linnéa¦Ängsbrant¦linnea.angsbrant@example.com¦040-628 04 97¦0701740662¦Skolgatan 82 B¦652 73¦Karlstad¦nej¦ivar@example.com
Ylva¦Lingonhage¦ylva.lingonhage@example.com¦08-465 004 91¦0701740615¦Södra gatan 11¦909 46¦Umeå¦nej¦tuva@example.com`,
  },
  {
    id: 'mx-02',
    group: 'mixed',
    name: 'export (3)',
    type: 'person',
    columns: [
      'Fist name',
      'Last nmae',
      'Email',
      'Email_2',
      'Telefon',
      'Compny',
      'Befattning',
      'Contact date',
      'Birth date',
      'Kommentar',
    ],
    expect: [
      { kind: 'text', field: 'first_name', note: 'misspelt' },
      { kind: 'text', field: 'last_name', note: 'misspelt' },
      { kind: 'email', field: 'email' },
      { kind: 'email', field: null, note: 'a second address; the type has one' },
      { kind: 'phone', field: 'phone' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy' },
        field: null,
        note: 'when somebody was in touch; the type has no such field',
      },
      { kind: 'date', format: { date: 'MM/dd/yyyy' }, field: 'birthday' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Isolde¦Quarrington¦isolde.quarrington@example.com¦¦01632 960758¦Ravensby Supplies Ltd¦Buyer¦05/01/2024¦07/23/1965¦Wants a new price list
Ivo¦Loxbury¦ivo.loxbury@example.com¦ivo@quillgate-freight.example.com¦01632 960506¦Quillgate Freight Limited¦Sales manager¦02/04/2024¦03/25/1955¦
Leopold¦Elderfen¦leopold.elderfen@example.com¦¦01632 960529¦Underhill Bakery¦Production planner¦03/04/2025¦06/13/1968¦Met at the autumn fair
Petra¦Ravenhurst¦petra.ravenhurst@example.com¦¦01632 960954¦Ashlock Builders LLP¦Project coordinator¦27/09/2025¦01/24/1976¦Back from leave next month
Delphine¦Northgale¦delphine.northgale@example.com¦delphine@pebblebrook-supplies.example.com¦01632 960421¦Pebblebrook Supplies¦Site engineer¦26/03/2024¦04/11/1996¦Needs an answer this week
Honor¦Emberley¦honor.emberley@example.com¦honor@hollybank-textiles.example.com¦01632 960260¦Hollybank Textiles LLP¦Head of finance¦12/06/2025¦01/03/1977¦
Alaric¦Mirefield¦alaric.mirefield@example.com¦alaric@saltmarsh-printing.example.com¦01632 960787¦Saltmarsh Printing¦Warehouse lead¦16/01/2024¦09/12/1992¦Has used us before
Wendell¦Kettlebrook¦wendell.kettlebrook@example.com¦wendell@fernholt-printing.example.com¦01632 960711¦Fernholt Printing¦IT support¦07/11/2024¦03/13/1962¦
Osric¦Ivorstone¦osric.ivorstone@example.com¦osric@hartbeck-freight.example.com¦01632 960356¦Hartbeck Freight LLP¦Managing director¦16/11/2025¦01/05/1985¦Prefers a call in the morning
Gideon¦Greywell¦gideon.greywell@example.com¦gideon@maplecross-bakery.example.com¦01632 960476¦Maplecross Bakery LLP¦Designer¦24/05/2024¦01/19/1976¦Speaks to the board in June
Zelda¦Vexley¦zelda.vexley@example.com¦zelda@pinfold-foods.example.com¦01632 960555¦Pinfold Foods¦Office manager¦18/04/2025¦09/10/1963¦Moved to a bigger office
Edric¦Thistlewick¦edric.thistlewick@example.com¦edric@millbeck-foods.example.com¦01632 960337¦Millbeck Foods Limited¦Receptionist¦04/03/2025¦03/07/1983¦Asked for references
Nolan¦Pennyfold¦nolan.pennyfold@example.com¦nolan@tidewell-textiles.example.com¦01632 960377¦Tidewell Textiles LLP¦Buyer¦19/08/2024¦06/07/1970¦Asked for references
Garrick¦Dunmarsh¦garrick.dunmarsh@example.com¦garrick@eastmere-gardens.example.com¦01632 960297¦Eastmere Gardens¦Managing director¦13/05/2025¦03/13/2002¦Prefers a call in the morning`,
  },
  {
    id: 'mx-03',
    group: 'mixed',
    name: 'Sheet1',
    type: 'person',
    columns: [
      'column_1',
      'column_2',
      'column_3',
      'column_4',
      'column_5',
      'column_6',
      'column_7',
      'column_8',
    ],
    expect: [
      { kind: 'text', field: 'first_name', note: 'told from the cells' },
      { kind: 'text', field: 'last_name', note: 'told from the cells' },
      { kind: 'email', field: 'email', note: 'told from the cells' },
      { kind: 'phone', field: 'phone', note: 'told from the cells' },
      { kind: 'text', field: 'street', note: 'told from the cells' },
      { kind: 'text', field: 'postal_code', note: 'told from the cells' },
      { kind: 'text', field: 'city', note: 'told from the cells' },
      {
        kind: 'number',
        format: { decimal: '.' },
        field: null,
        note: 'the person would have to ask',
      },
    ],
    rows: `Siri¦Askmyra¦saskmyra@example.com¦08-465 004 12¦Industrivägen 32¦908 71¦Umeå¦2
Ivar¦Vidhage¦ividhage@example.com¦031-390 06 63¦Lärkvägen 11¦501 38¦Borås¦5
Östen¦Ekskär¦oekskar@example.com¦040-628 04 07¦Åkervägen 78¦623 84¦Visby¦1
Love¦Rågmyra¦lragmyra@example.com¦031-390 06 32¦Åkervägen 87¦971 53¦Luleå¦2
Ture¦Näsmyra¦tnasmyra@example.com¦08-465 004 67¦Södra gatan 23¦807 55¦Gävle¦2
Göran¦Granhage¦ggranhage@example.com¦040-628 04 19¦Ängsvägen 67¦833 94¦Östersund¦2
Signe¦Hasselklint¦shasselklint@example.com¦08-465 004 27¦Stationsvägen 1 B¦599 57¦Motala¦1
Torsten¦Kvarnhage¦tkvarnhage@example.com¦040-628 04 01¦Lärkvägen 37¦358 67¦Växjö¦3
Arvid¦Almmyr¦aalmmyr@example.com¦031-390 06 88¦Hamngatan 107 B¦276 37¦Ystad¦5
Hedda¦Rönnbrant¦hronnbrant@example.com¦040-628 04 57¦Tallstigen 64 B¦549 76¦Skövde¦5
Märta¦Björkmyra¦mbjorkmyra@example.com¦031-390 06 09¦Åkervägen 37¦702 28¦Örebro¦5
Folke¦Fjällmyra¦ffjallmyra@example.com¦031-390 06 41¦Kvarngatan 79¦651 46¦Karlstad¦3`,
  },
  {
    id: 'mx-04',
    group: 'mixed',
    name: 'Mailing list',
    type: 'person',
    columns: [
      'E-mail ',
      'Förnamn',
      'Surname',
      'Sprak',
      'Kundstatus',
      'Land',
      'Newsletter ',
      'Phone type',
      'Unsubscribed on',
      'Senast öppnad',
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
        format: { trueValues: ['yes'], falseValues: ['no'] },
        field: 'newsletter',
      },
      { kind: 'choice', field: null, note: 'the sort of telephone, not a number' },
      { kind: 'empty', field: null, note: 'the type has no such field' },
      {
        kind: 'dateTime',
        format: { date: 'dd.MM.yyyy HH:mm' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `adela.copperthorne@example.com¦Adela¦Copperthorne¦de¦Former customer¦DE¦Yes¦Work¦¦13.02.2024 16:48
caspian.junipeck@example.com¦Caspian¦Junipeck¦sv¦Lead¦SE¦Yes¦Mobile¦¦11.04.2025 12:26
honor.silverdene@example.com¦Honor¦Silverdene¦sv¦Lead¦GB¦Yes¦Work¦¦10.02.2024 16:09
isolde.brackenridge@example.com¦Isolde¦Brackenridge¦fr¦Customer¦GB¦Yes¦Mobile¦¦19.10.2025 12:38
ulric.amberstone@example.com¦Ulric¦Amberstone¦en¦Customer¦DE¦Yes¦Home¦¦07.11.2024 08:45
osric.northgale@example.com¦Osric¦Northgale¦de¦Lead¦GB¦Yes¦Home¦¦08.07.2024 18:49
dalia.vexley@example.com¦Dalia¦Vexley¦en¦Lead¦SE¦Yes¦Mobile¦¦17.07.2025 18:03
lavinia.loxbury@example.com¦Lavinia¦Loxbury¦fr¦Lead¦SE¦Yes¦Mobile¦¦06.09.2025 08:44
rosalind.driftmere@example.com¦Rosalind¦Driftmere¦en¦Lead¦GB¦Yes¦Mobile¦¦09.07.2025 14:30
verity.ivorstone@example.com¦Verity¦Ivorstone¦en¦Customer¦GB¦Yes¦Mobile¦¦20.08.2025 18:26
petra.knapweed@example.com¦Petra¦Knapweed¦fr¦Customer¦SE¦Yes¦Mobile¦¦13.09.2024 09:56
nerys.greywell@example.com¦Nerys¦Greywell¦sv¦Lead¦GB¦No¦Home¦¦22.06.2025 08:00
zelda.larkmoor@example.com¦Zelda¦Larkmoor¦fr¦Customer¦GB¦No¦Home¦¦18.08.2024 17:55
edric.emberley@example.com¦Edric¦Emberley¦en¦Customer¦GB¦Yes¦Home¦¦01.09.2025 15:06
milo.nettleby@example.com¦Milo¦Nettleby¦en¦Customer¦SE¦No¦Mobile¦¦17.07.2025 15:00
silas.yarrowby@example.com¦Silas¦Yarrowby¦de¦Customer¦GB¦No¦Mobile¦¦10.11.2024 15:28
kerensa.mirefield@example.com¦Kerensa¦Mirefield¦fr¦Lead¦GB¦No¦Work¦¦27.01.2025 12:37
kester.pennyfold@example.com¦Kester¦Pennyfold¦fr¦Former customer¦GB¦No¦Mobile¦¦11.07.2024 17:20
gideon.kettlebrook@example.com¦Gideon¦Kettlebrook¦en¦Customer¦SE¦Yes¦Work¦¦11.09.2025 15:00
wendell.gorsedown@example.com¦Wendell¦Gorsedown¦en¦Former customer¦SE¦Yes¦Work¦¦12.04.2025 12:01
delphine.dunmarsh@example.com¦Delphine¦Dunmarsh¦fr¦Customer¦SE¦Yes¦Home¦¦26.12.2025 12:59
emrys.elderfen@example.com¦Emrys¦Elderfen¦sv¦Customer¦GB¦No¦Mobile¦¦01.04.2025 09:45
nolan.ashcombe@example.com¦Nolan¦Ashcombe¦en¦Lead¦DE¦Yes¦Mobile¦¦06.09.2025 15:19
garrick.coldwater@example.com¦Garrick¦Coldwater¦sv¦Lead¦DE¦Yes¦Home¦¦11.05.2024 17:20
tamsin.hollowell@example.com¦Tamsin¦Hollowell¦de¦Lead¦GB¦Yes¦Mobile¦¦19.12.2025 14:49
xanthe.thistlewick@example.com¦Xanthe¦Thistlewick¦de¦Customer¦DE¦Yes¦Home¦¦11.05.2024 17:27
alaric.whitlowe@example.com¦Alaric¦Whitlowe¦sv¦Former customer¦GB¦Yes¦Work¦¦01.05.2025 11:58
leopold.ravenhurst@example.com¦Leopold¦Ravenhurst¦en¦Former customer¦GB¦No¦Work¦¦11.03.2024 10:59`,
  },
  {
    id: 'mx-05',
    group: 'mixed',
    name: 'CUSTOMERS',
    type: 'organisation',
    columns: [
      'CUST NO',
      'NAMN',
      'Org.nr',
      'ADDR 1',
      'ADDR 2',
      'POSTNR',
      'CITY',
      'Tel',
      'Tel_2',
      'SALDO',
      'CREDIT LIMIT',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'text', field: 'street' },
      { kind: 'empty', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'phone', field: 'phone' },
      { kind: 'phone', field: null, note: 'a second number; the type has one' },
      {
        kind: 'number',
        format: { decimal: ',', thousands: ' ' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
    ],
    rows: `000313¦Norrskäret System¦555477-6513¦Björkvägen 16¦¦798 62¦Falun¦08-465 004 44¦¦3 223,89¦90000.00
000314¦Askhaga Snickeri AB¦967393-3191¦Stationsvägen 49¦¦831 69¦Östersund¦040-628 04 85¦¦40 397,11¦50000.00
000316¦Sjöbranten Livs¦963646-9041¦Industrivägen 89¦¦977 23¦Luleå¦031-390 06 43¦¦-7 506,76¦67500.00
000320¦Hasselmyr Trädgård AB¦556992-8937¦Stationsvägen 112¦¦808 39¦Gävle¦031-390 06 38¦070-174 06 86¦-37 247,42¦40000.00
000321¦Videmossen Tryckeri AB¦554995-4659¦Lärkvägen 85¦¦624 20¦Visby¦031-390 06 29¦¦-30 996,25¦17500.00
000322¦Källmossen Åkeri AB¦554750-7096¦Skolgatan 28¦¦358 64¦Växjö¦08-465 004 11¦070-174 06 24¦-9 723,08¦80000.00
000323¦Hedkulla Bygg HB¦559489-8824¦Kvarngatan 67¦¦904 83¦Umeå¦08-465 004 12¦¦-27 894,38¦35000.00
000325¦Dalmossa Bygg HB¦967093-3024¦Industrivägen 46¦¦503 59¦Borås¦08-465 004 36¦¦23 898,57¦42500.00
000329¦Almbranten Åkeri AB¦556766-5957¦Stationsvägen 65¦¦542 83¦Skövde¦031-390 06 84¦¦-41 283,63¦7500.00
000332¦Tallmyra Elteknik AB¦765021-9379¦Stationsvägen 61¦¦658 52¦Karlstad¦08-465 004 60¦070-174 06 12¦20 024,45¦85000.00
000333¦Strandmyra Tryckeri¦968872-9454¦Stationsvägen 91¦¦273 35¦Ystad¦031-390 06 22¦¦25 616,37¦52500.00
000334¦Kvarnbranten Livs AB¦967840-7954¦Stationsvägen 2¦¦709 10¦Örebro¦031-390 06 73¦070-174 06 54¦28 849,49¦22500.00`,
  },
  {
    id: 'mx-06',
    group: 'mixed',
    name: 'Accounts export',
    type: 'organisation',
    columns: [
      'Company Name ',
      'Reg No',
      'Hemsida',
      'Bransch',
      'No of employes',
      'Revenue',
      'Etiketter',
      'Land',
      'Contact date',
      'Account mgr',
      'Anteckning',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', format: { decimal: '.' }, field: 'number' },
      { kind: 'url', field: 'website' },
      { kind: 'choice', field: 'industry' },
      { kind: 'number', format: { decimal: '.' }, field: 'employees', note: 'misspelt' },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',', currency: 'EUR' },
        field: 'turnover',
        note: 'two marks of one currency',
      },
      { kind: 'multiChoice', format: { separator: ',' }, field: 'tags' },
      { kind: 'choice', field: 'country' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy', dateAlternatives: ['dd/MM/yyyy', 'MM/dd/yyyy'] },
        field: null,
        note: 'when somebody was in touch; the type has no such field',
      },
      { kind: 'email', field: null, note: 'the address of a colleague' },
      { kind: 'longText', field: 'note' },
    ],
    rows: `Hollybank Freight Ltd¦88730934¦https://hollybank-freight.example.com¦Retail¦60¦€21,850,000¦Local¦Sweden¦04/02/2025¦milo@example.com¦Back from leave next month
Kestrelway Freight¦30056051¦https://kestrelway-freight.example.com¦Food¦90¦EUR 9,400,000¦¦Sweden¦01/09/2025¦dalia@example.com¦The first meeting went well.⏎Next is a visit to the warehouse.
Windlass Foods Limited¦59923462¦https://windlass-foods.example.com¦Retail¦5¦€9,125,000¦Priority, Local, Export¦Germany¦09/01/2025¦dalia@example.com¦
Pebblebrook Foods Ltd¦63405362¦https://pebblebrook-foods.example.com¦Food¦8¦€11,200,000¦Priority¦Germany¦03/01/2025¦milo@example.com¦Moved to a bigger office
Underhill Printing Ltd¦66676656¦https://underhill-printing.example.com¦Logistics¦12¦EUR 35,375,000¦Export, Partner¦United Kingdom¦12/09/2025¦dalia@example.com¦Prefers a call in the morning
Millbeck Bakery¦67759048¦https://millbeck-bakery.example.com¦Software¦5¦€28,600,000¦Partner, Export¦Sweden¦11/09/2025¦edric@example.com¦Call the front desk.⏎Ask for purchasing.
Lowfen Supplies Limited¦52739737¦https://lowfen-supplies.example.com¦Food¦12¦€16,950,000¦Local¦Germany¦09/08/2025¦edric@example.com¦Needs an answer this week
Oxmoor Printing Limited¦62831526¦https://oxmoor-printing.example.com¦Logistics¦16¦EUR 29,525,000¦Partner, Priority¦Sweden¦03/05/2025¦milo@example.com¦
Pinfold Builders Limited¦56802530¦https://pinfold-builders.example.com¦Food¦12¦€23,350,000¦Partner, Export¦United Kingdom¦10/11/2025¦milo@example.com¦
Brackenby Printing¦68245137¦https://brackenby-printing.example.com¦Food¦60¦€12,500,000¦Priority¦Sweden¦04/09/2025¦dalia@example.com¦A trial at the smallest site comes first; if it goes well the next three follow before the summer and the others once the budget is settled. They ask for one plan with dates, one person on our side and a short report every month, and the bill is to be split between the two offices.
Thornvale Systems Ltd¦45119622¦https://thornvale-systems.example.com¦Retail¦24¦EUR 24,250,000¦¦Germany¦11/04/2025¦milo@example.com¦
Ravensby Printing¦83377234¦https://ravensby-printing.example.com¦Logistics¦5¦€23,550,000¦Priority, Export, Local¦United Kingdom¦02/12/2025¦milo@example.com¦
Stonewick Textiles¦39395998¦https://stonewick-textiles.example.com¦Logistics¦35¦€8,375,000¦¦Sweden¦09/02/2025¦milo@example.com¦
Copperdale Freight¦84016268¦https://copperdale-freight.example.com¦Construction¦16¦EUR 5,600,000¦Priority¦Germany¦05/04/2025¦edric@example.com¦The first meeting went well.⏎Next is a visit to the warehouse.
Greyfold Supplies¦48176291¦https://greyfold-supplies.example.com¦Construction¦8¦€24,750,000¦¦Germany¦05/06/2025¦dalia@example.com¦
Ashlock Gardens Limited¦40184608¦https://ashlock-gardens.example.com¦Software¦12¦€33,375,000¦Export¦Germany¦08/01/2025¦dalia@example.com¦
Juniper Foods¦71018215¦https://juniper-foods.example.com¦Software¦24¦EUR 7,850,000¦Partner, Local¦Germany¦02/11/2025¦milo@example.com¦Likes short messages
Fernholt Printing Limited¦78963119¦https://fernholt-printing.example.com¦Logistics¦150¦€1,925,000¦¦United Kingdom¦12/04/2025¦dalia@example.com¦Call the front desk.⏎Ask for purchasing.
Wexcombe Gardens¦61964313¦https://wexcombe-gardens.example.com¦Food¦12¦€22,725,000¦Export¦Germany¦01/10/2025¦edric@example.com¦
Tidewell Systems Limited¦22935348¦https://tidewell-systems.example.com¦Food¦24¦EUR 19,350,000¦Export¦Sweden¦04/04/2025¦dalia@example.com¦
Hartbeck Builders Ltd¦29646787¦https://hartbeck-builders.example.com¦Food¦24¦€35,225,000¦Partner¦Germany¦08/09/2025¦edric@example.com¦Asked for references
Eastmere Gardens¦65796166¦https://eastmere-gardens.example.com¦Software¦16¦€32,500,000¦Partner¦United Kingdom¦04/03/2025¦dalia@example.com¦A trial at the smallest site comes first; if it goes well the next three follow before the summer and the others once the budget is settled. They ask for one plan with dates, one person on our side and a short report every month, and the bill is to be split between the two offices.
Yarrowfield Foods¦27869916¦https://yarrowfield-foods.example.com¦Logistics¦35¦EUR 14,500,000¦Priority, Partner, Export¦United Kingdom¦10/05/2025¦edric@example.com¦Send the brochure again
Saltmarsh Foods LLP¦63496735¦https://saltmarsh-foods.example.com¦Retail¦150¦€26,550,000¦Partner, Local¦Germany¦09/10/2025¦edric@example.com¦
Larkfield Textiles¦52171426¦https://larkfield-textiles.example.com¦Retail¦16¦€20,950,000¦Priority¦United Kingdom¦04/11/2025¦milo@example.com¦Back from leave next month
Ironwick Joinery Ltd¦81220330¦https://ironwick-joinery.example.com¦Retail¦5¦EUR 15,025,000¦Export¦Sweden¦11/04/2025¦milo@example.com¦The first meeting went well.⏎Next is a visit to the warehouse.
Swanwater Foods¦75692965¦https://swanwater-foods.example.com¦Retail¦8¦€14,900,000¦Local, Export, Partner¦Germany¦06/03/2025¦dalia@example.com¦Likes short messages`,
  },
  {
    id: 'mx-07',
    group: 'mixed',
    name: 'suppliers_eu',
    type: 'organisation',
    columns: [
      'Leverantör',
      'Supplier no',
      'Telefon ',
      'Website',
      'VAT',
      'Turnover',
      'Antal anst.',
      'Str.',
      'Post nr',
      'City',
      'Land',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'phone', field: 'phone' },
      { kind: 'url', field: 'website' },
      { kind: 'identifier', field: null, note: 'the type has no such field' },
      {
        kind: 'money',
        format: { decimal: ',', thousands: '.', currency: 'EUR' },
        field: 'turnover',
      },
      {
        kind: 'identifier',
        format: { decimal: '.' },
        field: 'employees',
        note: 'abbreviated; whole numbers, all different',
      },
      { kind: 'text', field: 'street', note: 'abbreviated' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'choice', field: 'country' },
    ],
    rows: `Mårdskäret Trädgård AB¦L0062¦030 23125 615¦https://mardskaret-tradgard.example.com/kontakt¦SE555030817201¦8.735.200,00 €¦27¦Åkervägen 41¦541 16¦Skövde¦SE
Lingonmyr Snickeri AB¦L0065¦030 23125 640¦https://lingonmyr-snickeri.example.com/kontakt¦SE553175025201¦2.057.100,00 €¦9¦Industrivägen 75 B¦707 27¦Örebro¦DE
Örnmossa Tryckeri¦L0066¦030 23125 538¦https://ornmossa-tryckeri.example.com/kontakt¦SE964357249601¦372.300,00 €¦36¦Kvarngatan 21¦904 38¦Umeå¦SE
Furuskäret Livs AB¦L0069¦030 23125 458¦https://furuskaret-livs.example.com/kontakt¦SE965021228701¦6.621.300,00 €¦18¦Björkvägen 64¦593 79¦Motala¦DE
Norrskäret Livs AB¦L0072¦030 23125 370¦https://norrskaret-livs.example.com/kontakt¦SE765043727301¦4.658.600,00 €¦23¦Smedjegatan 30¦508 76¦Borås¦SE
Hedkulla Tryckeri HB¦L0073¦030 23125 347¦https://hedkulla-tryckeri.example.com/kontakt¦SE555842261801¦5.219.500,50 €¦48¦Södra gatan 91¦831 58¦Östersund¦DE
Näskulla Bygg AB¦L0076¦030 23125 453¦https://naskulla-bygg.example.com/kontakt¦SE764306219601¦1.830.600,50 €¦5¦Smedjegatan 26¦398 97¦Kalmar¦SE
Stenmyra System¦L0079¦030 23125 422¦https://stenmyra-system.example.com/kontakt¦SE557422146401¦9.248.800,00 €¦3¦Åkervägen 51¦807 59¦Gävle¦SE
Rågkulla Livs AB¦L0081¦030 23125 179¦https://ragkulla-livs.example.com/kontakt¦SE766373990501¦8.348.600,00 €¦120¦Smedjegatan 79¦621 14¦Visby¦DE
Björkmossa Snickeri¦L0082¦030 23125 676¦https://bjorkmossa-snickeri.example.com/kontakt¦SE763248560501¦4.554.900,00 €¦11¦Kvarngatan 119¦973 42¦Luleå¦DE
Västerklint System¦L0083¦030 23125 419¦https://vasterklint-system.example.com/kontakt¦SE765342292101¦4.337.500,50 €¦14¦Hamngatan 2¦274 29¦Ystad¦SE
Kvarnbranten Åkeri¦L0086¦030 23125 802¦https://kvarnbranten-akeri.example.com/kontakt¦SE553170458001¦9.772.300,00 €¦75¦Industrivägen 112¦356 13¦Växjö¦DE`,
  },
  {
    id: 'mx-08',
    group: 'mixed',
    name: 'Blad1',
    type: 'organisation',
    columns: ['column_1', 'column_2', 'column_3', 'column_4', 'Phone', 'column_6', 'column_7'],
    expect: [
      { kind: 'text', field: 'name', note: 'told from the cells' },
      { kind: 'identifier', field: 'number', note: 'told from the cells' },
      { kind: 'email', field: 'email', note: 'told from the cells' },
      { kind: 'url', field: 'website', note: 'told from the cells' },
      { kind: 'phone', field: 'phone' },
      { kind: 'text', field: null, note: 'the person would have to ask' },
      {
        kind: 'number',
        format: { decimal: ',' },
        field: null,
        note: 'the person would have to ask',
      },
    ],
    rows: `Strandmyra Elteknik¦962029-8580¦office@strandmyra-elteknik.example.com¦www.strandmyra-elteknik.example.com¦070-174 06 53¦Virke¦21,1
Kvarnbranten Snickeri AB¦556704-0027¦info@kvarnbranten-snickeri.example.com¦www.kvarnbranten-snickeri.example.com¦070-174 06 51¦Papper¦12,4
Lingonmyr Textil AB¦769836-5945¦info@lingonmyr-textil.example.com¦www.lingonmyr-textil.example.com¦070-174 06 33¦Frakt¦26,9
Norrskäret Livs AB¦968272-9669¦kontakt@norrskaret-livs.example.com¦www.norrskaret-livs.example.com¦070-174 06 86¦Frakt¦18,0
Tallmyra Elteknik AB¦768213-9266¦kontakt@tallmyra-elteknik.example.com¦www.tallmyra-elteknik.example.com¦070-174 06 43¦Papper¦21,0
Hasselmyr System AB¦769042-3227¦kontakt@hasselmyr-system.example.com¦www.hasselmyr-system.example.com¦070-174 06 76¦Frakt¦20,5
Åsbranten Livs AB¦552527-9144¦kontakt@asbranten-livs.example.com¦www.asbranten-livs.example.com¦070-174 06 14¦Virke¦16,9
Furuskäret Åkeri AB¦968057-3288¦info@furuskaret-akeri.example.com¦www.furuskaret-akeri.example.com¦070-174 06 13¦Papper¦12,7
Hedkulla Åkeri¦559594-6964¦office@hedkulla-akeri.example.com¦www.hedkulla-akeri.example.com¦070-174 06 61¦Papper¦40,9
Örnmossa Snickeri AB¦965567-2048¦office@ornmossa-snickeri.example.com¦www.ornmossa-snickeri.example.com¦070-174 06 84¦Färg¦24,6
Almbranten Livs HB¦965295-4929¦office@almbranten-livs.example.com¦www.almbranten-livs.example.com¦070-174 06 44¦Färg¦24,8
Rönnkulla Textil AB¦964765-0402¦office@ronnkulla-textil.example.com¦www.ronnkulla-textil.example.com¦070-174 06 11¦Papper¦39,8`,
  },
  {
    id: 'mx-09',
    group: 'mixed',
    name: 'DEALS',
    type: 'sale',
    columns: [
      'DEAL',
      'KUND',
      'AMOUNT',
      'VALUTA',
      'FAS',
      'PROB',
      'CLOSE DATE',
      'SKAPAD',
      'KALLA',
      'HANDLED BY',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      {
        kind: 'number',
        format: { decimal: '.' },
        field: 'amount',
        note: 'an amount, all different, and no identifier',
      },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability', note: 'abbreviated' },
      { kind: 'date', format: { date: 'MM/dd/yyyy' }, field: 'close_date' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'choice', field: 'source' },
      { kind: 'email', field: 'owner', note: 'here the type has a field for the colleague' },
    ],
    rows: `Label printers¦Pinfold Bakery Limited¦55757.25¦SEK¦Qualified¦100¦08/19/2026¦12/01/2025¦Referral¦petra@example.com
Office move¦Saltmarsh Textiles¦73021.50¦GBP¦Proposal¦10¦02/22/2025¦26/10/2024¦Website¦silas@example.com
Service agreement¦Greyfold Bakery Ltd¦59622.75¦SEK¦Won¦50¦01/02/2025¦23/12/2025¦Trade fair¦adela@example.com
Front painting¦Ironwick Foods LLP¦15850.50¦EUR¦Qualified¦10¦06/21/2026¦09/11/2024¦Referral¦silas@example.com
Yearly service¦Hollybank Printing Ltd¦45219.25¦EUR¦Qualified¦30¦08/16/2026¦23/06/2025¦Referral¦silas@example.com
Machine relocation¦Windlass Builders Ltd¦31696.50¦SEK¦Qualified¦100¦10/16/2025¦21/06/2025¦Website¦petra@example.com
Web shop¦Kestrelway Bakery¦84924.00¦EUR¦Proposal¦100¦09/21/2026¦17/12/2024¦Referral¦silas@example.com
Forklift training¦Juniper Systems Limited¦38669.75¦EUR¦Qualified¦100¦10/28/2026¦22/01/2024¦Trade fair¦silas@example.com
Spring catalogue¦Vantry Foods¦91656.00¦GBP¦Proposal¦10¦06/06/2026¦18/02/2025¦Referral¦adela@example.com
Entrance signs¦Millbeck Builders Ltd¦93559.00¦GBP¦New¦50¦12/26/2025¦15/07/2025¦Trade fair¦petra@example.com
Workbenches¦Swanwater Printing¦15283.25¦GBP¦New¦0¦08/13/2026¦07/01/2024¦Phone call¦adela@example.com
Noise survey¦Maplecross Foods Limited¦46501.75¦SEK¦Lost¦30¦01/18/2025¦01/10/2024¦Referral¦adela@example.com
Warehouse scanners¦Pebblebrook Builders¦10099.25¦EUR¦Won¦100¦04/22/2025¦25/09/2025¦Trade fair¦silas@example.com
Alarm system¦Thornvale Textiles Ltd¦57942.00¦EUR¦Lost¦0¦07/23/2026¦08/06/2024¦Website¦petra@example.com
Sun blinds¦Stonewick Supplies Limited¦79408.75¦GBP¦Qualified¦70¦05/19/2025¦17/07/2025¦Referral¦adela@example.com
Kitchen upgrade¦Lowfen Builders Ltd¦46272.25¦EUR¦Proposal¦70¦08/03/2026¦25/02/2024¦Referral¦silas@example.com
Cleaning contract¦Hartbeck Foods¦35302.25¦GBP¦Qualified¦50¦05/18/2026¦16/07/2025¦Referral¦adela@example.com
Coffee corner¦Underhill Supplies Limited¦864.50¦SEK¦Lost¦100¦12/05/2025¦28/04/2024¦Trade fair¦silas@example.com
Loading ramp¦Ashlock Joinery LLP¦62677.75¦GBP¦Proposal¦70¦03/19/2025¦07/04/2025¦Website¦silas@example.com
Cold room¦Oxmoor Gardens¦20846.75¦GBP¦Proposal¦70¦09/09/2026¦05/10/2024¦Phone call¦silas@example.com
Workshop lighting¦Wexcombe Gardens LLP¦62601.25¦GBP¦Won¦70¦02/05/2026¦09/02/2025¦Trade fair¦petra@example.com
Cellar ventilation¦Eastmere Textiles¦95000.25¦GBP¦New¦100¦04/11/2025¦01/08/2024¦Trade fair¦petra@example.com
Safety inspection¦Brackenby Systems¦2933.75¦SEK¦Proposal¦10¦11/14/2025¦19/06/2024¦Referral¦adela@example.com
Roof repair¦Quillgate Joinery¦40314.25¦EUR¦Proposal¦0¦08/12/2025¦05/04/2025¦Website¦petra@example.com
Delivery vans, phase one¦Tidewell Foods Ltd¦89769.75¦GBP¦Proposal¦30¦07/28/2025¦20/01/2024¦Trade fair¦petra@example.com
Shop shelves¦Yarrowfield Joinery¦57337.25¦EUR¦Qualified¦0¦10/27/2026¦25/05/2025¦Website¦petra@example.com`,
  },
  {
    id: 'mx-10',
    group: 'mixed',
    name: 'Affärer Q3',
    type: 'sale',
    columns: ['Affär', 'Customer', 'Belopp', 'Avslutdatum', 'Betald?', 'Sales rep', 'Notes'],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', field: 'amount', note: 'every comma could be the decimal sign' },
      {
        kind: 'date',
        format: { date: 'dd.MM.yyyy', dateAlternatives: ['dd.MM.yyyy', 'MM.dd.yyyy'] },
        field: 'close_date',
        note: 'misspelt',
      },
      {
        kind: 'boolean',
        format: { trueValues: ['j'], falseValues: ['n'] },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: null, note: 'users without e-mail addresses' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Ombyggnad av kontor¦Videmossen Bageri AB¦70,050¦08.03.2025¦J¦Tuva¦
Ventilation i källaren¦Almbranten Tryckeri¦71,200¦03.04.2025¦J¦Hedda¦Träffades på höstmässan
Ny webbutik¦Rågkulla Livs HB¦55,550¦08.06.2025¦N¦Ivar¦
Målning av fasad¦Sjöbranten Livs HB¦10,550¦06.11.2025¦N¦Torsten¦Ring helst på förmiddagen
Årlig besiktning¦Hedkulla Elteknik HB¦19,800¦09.07.2025¦N¦Ivar¦Föredrar korta mejl
Hyllor till butiken¦Tallmyra Bageri HB¦10,050¦12.04.2025¦N¦Hedda¦Har flyttat till större lokal
Utbildning i truckkörning¦Furuskäret Bageri AB¦84,850¦07.09.2025¦N¦Tuva¦Vill ha ny prislista
Arbetsbord¦Näskulla Textil AB¦25,550¦10.10.2025¦J¦Hedda¦Skicka broschyren igen
Lastbrygga¦Säveklint Trädgård AB¦58,150¦12.08.2025¦N¦Hedda¦Bad om referenser
Solskydd¦Granhaga Trädgård AB¦80,200¦12.06.2025¦N¦Torsten¦Har handlat av oss förut
Etikettskrivare¦Kvarnbranten Åkeri AB¦94,850¦12.09.2025¦N¦Tuva¦Återkommer efter semestern
Skåpbilar, etapp ett¦Dalmossa System HB¦71,850¦04.08.2025¦J¦Tuva¦`,
  },
  {
    id: 'mx-11',
    group: 'mixed',
    name: 'offers_2025',
    type: 'sale',
    columns: [
      'Offer no',
      'Rubrik',
      'Company',
      'Total ',
      'Rabatt',
      'Valid until',
      'Steg',
      'Owner e-mail',
      'Anteckningar ',
    ],
    expect: [
      {
        kind: 'identifier',
        field: null,
        note: "the number of the offer; the sale's own is not writable",
      },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',' },
        field: 'amount',
        note: 'codes and signs of several currencies',
      },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'date',
        format: { date: 'd MMM yyyy' },
        field: null,
        note: 'the end of the offer, not the day the sale closes',
      },
      { kind: 'text', field: 'stage' },
      { kind: 'email', field: 'owner' },
      { kind: 'text', field: 'note' },
    ],
    rows: `O-0042¦Front painting¦Hollybank Printing LLP¦€36,112.50¦5¦18 Nov 2025¦Proposal¦osric@example.com¦
O-0044¦Roof repair¦Ironwick Systems Ltd¦27,382.95 USD¦0¦27 Dec 2025¦Lost¦osric@example.com¦
O-0048¦Reception carpets¦Windlass Freight¦£26,839.95¦0¦7 Feb 2026¦New¦honor@example.com¦Back from leave next month
O-0050¦Safety inspection¦Thornvale Supplies¦SEK 11,443.50¦0¦6 Dec 2025¦New¦honor@example.com¦
O-0051¦Packaging trial¦Copperdale Systems LLP¦€22,019.95¦2.5¦8 Dec 2025¦Lost¦osric@example.com¦Send the brochure again
O-0055¦Alarm system¦Yarrowfield Foods LLP¦14,381.50 USD¦0¦6 Feb 2025¦New¦honor@example.com¦Asked for references
O-0056¦Entrance signs¦Stonewick Textiles Ltd¦£30,174.00¦2.5¦10 Sep 2026¦Won¦osric@example.com¦Interested in the yearly agreement
O-0057¦Service agreement¦Oxmoor Joinery¦SEK 17,906.50¦7.5¦13 Mar 2026¦New¦honor@example.com¦
O-0060¦Label printers¦Greyfold Builders Limited¦€38,453.95¦10¦21 May 2025¦Lost¦honor@example.com¦Moved to a bigger office
O-0063¦Forklift training¦Tidewell Printing¦19,190.95 USD¦0¦2 Mar 2025¦Lost¦osric@example.com¦Likes short messages
O-0065¦Warehouse scanners¦Ravensby Bakery¦£12,818.50¦7.5¦12 Feb 2026¦New¦honor@example.com¦
O-0066¦Cleaning contract¦Fernholt Systems¦SEK 27,114.50¦0¦28 Jun 2025¦Lost¦honor@example.com¦Met at the autumn fair
O-0070¦Workbenches¦Ashlock Builders Ltd¦€3,648.95¦10¦14 Mar 2025¦Lost¦osric@example.com¦
O-0072¦Work clothes¦Eastmere Builders Ltd¦8,954.00 USD¦7.5¦18 Dec 2025¦New¦honor@example.com¦Speaks to the board in June`,
  },
  {
    id: 'mx-12',
    group: 'mixed',
    name: 'ARTICLES',
    type: null,
    columns: [
      'ART NR',
      'Description',
      'Inköpspris',
      'List price',
      'QTY ',
      'In stock',
      'Uppdaterad',
      'column_8',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: ',' }, field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      {
        kind: 'boolean',
        format: { trueValues: ['y'], falseValues: ['n'] },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'date', format: { date: 'yyyy/MM/dd' }, field: null, note: 'the table has no type' },
      { kind: 'empty', field: null, note: 'the table has no type' },
    ],
    rows: `004101¦Krok¦85,90¦409.95¦100¦Y¦2024/08/18¦
004102¦Tape¦253,50¦127.50¦10¦N¦2025/04/07¦
004103¦Pärm¦59,90¦802.50¦0¦Y¦2025/12/09¦
004104¦Skrivbord¦178,25¦146.50¦10¦N¦2024/05/07¦
004107¦Whiteboard¦407,50¦468.95¦100¦Y¦2025/03/06¦
004109¦Spade¦95,90¦30.50¦100¦Y¦2024/02/27¦
004112¦Kartong¦309,00¦38.95¦10¦N¦2024/07/13¦
004115¦Waste bin¦425,50¦17.50¦24¦Y¦2025/03/13¦
004117¦Penna¦386,50¦689.00¦3¦Y¦2024/10/05¦
004119¦Saxar¦322,90¦488.95¦0¦Y¦2024/01/09¦
004123¦Hylla¦140,50¦182.95¦15¦Y¦2024/03/04¦
004124¦Mug¦172,90¦92.00¦50¦N¦2025/09/16¦
004126¦Stege¦433,25¦293.00¦100¦Y¦2024/12/25¦
004129¦Kontorsstol¦280,00¦631.00¦24¦Y¦2025/07/12¦
004132¦Bubble wrap¦469,90¦808.50¦3¦Y¦2025/12/25¦
004136¦Folder¦446,50¦810.95¦15¦N¦2025/08/10¦
004137¦Clock¦206,00¦447.95¦100¦Y¦2024/05/28¦
004141¦Door mat¦320,00¦119.95¦50¦N¦2024/11/07¦
004143¦Extension lead¦113,50¦619.95¦50¦Y¦2025/09/22¦
004145¦Desk lamp¦476,00¦165.50¦50¦Y¦2025/09/06¦
004147¦Arbetshandskar¦28,00¦462.50¦15¦Y¦2024/09/05¦
004151¦Label roll¦130,50¦140.95¦100¦N¦2024/05/02¦
004152¦Hammer¦264,90¦126.50¦50¦Y¦2024/01/22¦
004156¦Stickers¦36,00¦378.00¦10¦Y¦2025/04/11¦
004157¦Bucket¦119,90¦82.00¦3¦Y¦2025/09/12¦`,
  },
  {
    id: 'mx-13',
    group: 'mixed',
    name: 'time log',
    type: null,
    columns: [
      'Datum',
      'Employee ',
      'Work email',
      'Projekt',
      'Hours',
      'Rate',
      'Start',
      'Godkänd',
      'Coment',
    ],
    expect: [
      { kind: 'date', format: { date: 'dd.MM.yy' }, field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'email', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: ',' }, field: null, note: 'the table has no type' },
      {
        kind: 'money',
        format: { decimal: '.', currency: '$' },
        field: null,
        note: 'the table has no type',
      },
      {
        kind: 'dateTime',
        format: { date: 'MM/dd/yyyy h:mm a' },
        field: null,
        note: 'the table has no type',
      },
      {
        kind: 'boolean',
        format: { trueValues: ['true'], falseValues: ['false'] },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'text', field: null, note: 'the table has no type' },
    ],
    rows: `05.05.25¦Tamsin Plumtrey¦tamsin.plumtrey@example.com¦Cold room¦7,5¦$92.50¦04/01/2025 12:13 PM¦TRUE¦Has used us before
17.08.25¦Verity Coldwater¦verity.coldwater@example.com¦Kitchen upgrade¦4¦$110.00¦02/05/2025 12:53 PM¦TRUE¦
19.10.25¦Isolde Dunmarsh¦isolde.dunmarsh@example.com¦Roof repair¦6,5¦$110.00¦03/24/2025 3:55 PM¦FALSE¦Prefers a call in the morning
22.08.25¦Xanthe Gorsedown¦xanthe.gorsedown@example.com¦Kitchen upgrade¦7,5¦$85.00¦03/28/2025 10:16 AM¦TRUE¦Needs an answer this week
16.08.25¦Honor Brackenridge¦honor.brackenridge@example.com¦Office move¦3,25¦$110.00¦08/07/2025 4:44 PM¦TRUE¦Moved to a bigger office
06.12.25¦Rosalind Ravenhurst¦rosalind.ravenhurst@example.com¦Office move¦4¦$85.00¦12/14/2025 1:30 PM¦FALSE¦Met at the autumn fair
12.03.25¦Kerensa Orchardson¦kerensa.orchardson@example.com¦Kitchen upgrade¦3,25¦$78.00¦04/08/2025 12:15 PM¦TRUE¦Asked for references
27.09.25¦Osric Amberstone¦osric.amberstone@example.com¦Office move¦3,25¦$110.00¦11/13/2025 6:25 PM¦FALSE¦Interested in the yearly agreement
14.05.25¦Caspian Yarrowby¦caspian.yarrowby@example.com¦Roof repair¦6,5¦$92.50¦04/19/2025 10:59 AM¦TRUE¦Speaks to the board in June
13.11.25¦Silas Pennyfold¦silas.pennyfold@example.com¦Roof repair¦3,25¦$110.00¦08/21/2025 11:31 AM¦TRUE¦
11.11.25¦Wendell Loxbury¦wendell.loxbury@example.com¦Roof repair¦4¦$110.00¦11/02/2025 2:17 PM¦TRUE¦
07.05.25¦Alaric Greywell¦alaric.greywell@example.com¦Office move¦6,5¦$110.00¦04/28/2025 2:19 PM¦TRUE¦
17.11.25¦Ivo Quarrington¦ivo.quarrington@example.com¦Kitchen upgrade¦8¦$85.00¦01/01/2025 3:51 PM¦FALSE¦Met at the autumn fair
26.08.25¦Kester Vexley¦kester.vexley@example.com¦Office move¦6,5¦$78.00¦02/23/2025 10:04 AM¦TRUE¦Back from leave next month`,
  },
];
