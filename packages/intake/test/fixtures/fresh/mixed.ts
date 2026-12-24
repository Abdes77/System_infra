// Fresh tables with untidy headers and two languages, made without sight of the code that will be measured on them.
// Invented data; headers and expectations are written by hand. Never change a table once it has been measured.
import type { FixtureTable } from '../types.ts';

export const MIXED_FRESH: FixtureTable[] = [
  {
    id: 'fresh-mx-01',
    group: 'mixed',
    name: 'kontakter+contacts',
    type: 'person',
    columns: [
      'Name',
      'TEL',
      'E-mail ',
      'Adress',
      'Zip',
      'Stad',
      'D.O.B',
      'Lang.',
      'column_9',
      'Newsletter J/N',
      'Remarks / övrigt',
    ],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy', dateAlternatives: ['dd/MM/yyyy', 'MM/dd/yyyy'] },
        field: 'birthday',
        note: 'day and month cannot be told apart',
      },
      { kind: 'text', field: 'language' },
      { kind: 'text', field: null, note: 'no header, and the cells do not say' },
      { kind: 'boolean', format: { trueValues: ['j'], falseValues: ['n'] }, field: 'newsletter' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Viggo Melinder¦0046 70 174 06 34¦viggo.melinder@example.com¦Fabriksgatan 21¦96267¦Nyköping¦11/07/1989¦EN¦VIP?¦J¦
Carmen Quennell¦+44 7700 900741¦CARMEN.QUENNELL@EXAMPLE.COM¦10 Hill Top¦LS2 9ZW¦Leeds¦01/12/2000¦SV¦x¦J¦ring efter 17
HENRIK EKBLADH¦070-174 06 77¦henrik.ekbladh@example.com¦Skolgatan 79B¦670 67¦Lund¦¦Svenska¦2¦J¦
Bergvallius, Gunvor¦070-174 06 89¦gunvor.bergvallius@example.com¦Skolgatan 3¦73419¦Uppsala¦03/01/1981¦SV¦¦N¦moved to Cork?
Leopold Thwaitely ¦+44 7700 900361¦leopold.thwaitely@example.com¦84 Mill Rd¦T12 X0YZ¦CORK¦¦EN¦ok¦j¦no calls pls
Oskar Lundvarg¦070-174 06 08¦oskar.lundvarg@example.com¦Nygatan 77B¦608 64¦Mölndal¦¦EN¦¦N¦Dubblett?
Lennart Hossini¦070-174 06 13¦LENNART.HOSSINI@EXAMPLE.COM¦Fabriksgatan 2¦671 77¦Halmstad¦¦SV¦¦N¦kollega till Oskar
DOROTHEA PROSSER-LANE¦+44 7700 900511¦dorothea.prosserlane@example.com¦43 Mill Rd¦T12 X0YZ¦CORK¦¦EN¦¦J¦Hälsa från Inger
Didrik Kronvik¦0046 70 174 06 22¦didrik.kronvik@example.com¦Åsvägen 58 A¦92014¦Göteborg¦11/08/2000¦eng¦¦N¦
Jonatan Norrbystad¦070-174 06 81¦jonatan.norrbystad@example.com¦Bangårdsgatan 77B¦82437¦Kiruna¦03/06/1976¦Svenska¦¦J¦
Vale, Winifred¦+44 7700 900433¦winifred.vale@example.com¦46 Hill Top¦NE46 9XA¦Hexham¦06/12/1993¦DE¦2¦j¦
Roland Rydhäll¦070-174 06 20¦ROLAND.RYDHALL@EXAMPLE.COM¦Fabriksgatan 32¦788 57¦Norrköping¦01/06/1996¦Svenska¦x¦J¦
YASMIN DAHLGÄRDE¦0046 70 174 06 47¦yasmin.dahlgarde@example.com¦Bangårdsgatan 25¦27493¦Nyköping¦03/09/1981¦EN¦VIP?¦j¦
Tobias Winterbourn¦+44 7700 900102¦tobias.winterbourn@example.com¦60 Mill Rd¦BA2 0YT¦Bath¦08/03/2001¦EN¦¦j¦`,
  },
  {
    id: 'fresh-mx-02',
    group: 'mixed',
    name: 'Ansökningar EXPORT',
    type: 'person',
    columns: [
      'First Name',
      'LAST NAME ',
      'Titel / role',
      'Employer',
      'Employer org.nr',
      'Employer web',
      'Employer Town',
      'Anst.',
      'work e-mail',
      'Mob.',
      'Språk',
      'Handled by',
      'Inkom',
    ],
    expect: [
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'text', field: 'job_title' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: null, note: 'about the employer' },
      { kind: 'url', field: null, note: 'about the employer' },
      { kind: 'text', field: null, note: 'about the employer' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'about the employer' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'language' },
      { kind: 'email', field: null, note: 'the address of a colleague' },
      {
        kind: 'date',
        format: { date: 'dd.MM.yy' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `Kajsa¦Rydhäll¦¦NORDHAMN SHIPPING AB¦557543-6496¦www.nordhamnshipping.example.com¦Gävle¦240¦kajsa.rydhall@nordhamnshipping.example.com¦070-174 06 14¦Swedish¦sanna@example.com¦14.06.24
Dorothea¦MACSORLEY¦VD¦Kettlewell Ltd¦557770-6825¦www.kettlewell.example.com¦Hull¦35¦dorothea.macsorley@kettlewell.example.com¦07700 900206¦Eng¦oskar@example.com¦05.10.24
viggo¦Hagströmer¦Inköpare¦Färgkällan¦558448-1824¦www.fargkallan.example.com¦Lund¦8¦viggo.hagstromer@fargkallan.example.com¦070-174 06 15¦svenska¦sanna@example.com¦08.09.24
Leopold¦Winterbourn¦HR¦NORDHAMN SHIPPING AB¦557543-6496¦www.nordhamnshipping.example.com¦Gävle¦240¦leopold.winterbourn@nordhamnshipping.example.com¦¦Eng¦ulrika.v@example.com¦15.11.24
Sanna¦Tegnefors¦¦BlueHeron Apps¦558861-3898¦www.blueheronapps.example.com¦Leeds¦12¦sanna.tegnefors@blueheronapps.example.com¦070-174 06 78¦Svenska¦ulrika.v@example.com¦03.02.25
Imogen¦MONTOYA¦Buyer¦Ostkompaniet Syd¦557367-3672¦www.ostkompanietsyd.example.com¦Malmö¦35¦imogen.montoya@ostkompanietsyd.example.com¦07700 900863¦English¦oskar@example.com¦08.04.24
Agneta¦Öhrnberg¦Logistics coord.¦Drumlin Foods¦558045-4122¦www.drumlinfoods.example.com¦Derry¦60¦agneta.ohrnberg@drumlinfoods.example.com¦070-174 06 61¦svenska¦ulrika.v@example.com¦24.06.24
Winifred¦Okafor¦Säljare¦Färgkällan¦558448-1824¦www.fargkallan.example.com¦Lund¦8¦winifred.okafor@fargkallan.example.com¦07700 900644¦Eng¦oskar@example.com¦09.07.25
nils-erik¦Åkerlind¦Project Mgr¦Kettlewell Ltd¦557770-6825¦www.kettlewell.example.com¦Hull¦35¦nils-erik.akerlind@kettlewell.example.com¦070-174 06 79¦Swedish¦ulrika.v@example.com¦04.05.25
Priya¦DEMIREL¦Tekniker¦NORDHAMN SHIPPING AB¦557543-6496¦www.nordhamnshipping.example.com¦Gävle¦240¦priya.demirel@nordhamnshipping.example.com¦07700 900423¦English¦oskar@example.com¦14.12.24
Fredrik¦Dahlgärde¦Buyer¦Ostkompaniet Syd¦557367-3672¦www.ostkompanietsyd.example.com¦Malmö¦35¦fredrik.dahlgarde@ostkompanietsyd.example.com¦070-174 06 19¦svenska¦sanna@example.com¦07.07.25
Anneke¦Thwaitely¦Project Mgr¦BlueHeron Apps¦558861-3898¦www.blueheronapps.example.com¦Leeds¦12¦anneke.thwaitely@blueheronapps.example.com¦¦Eng¦ulrika.v@example.com¦07.11.25
Bosse¦Norrbystad¦VD¦Drumlin Foods¦558045-4122¦www.drumlinfoods.example.com¦Derry¦60¦bosse.norrbystad@drumlinfoods.example.com¦070-174 06 83¦Swedish¦sanna@example.com¦28.02.25
Ruairi¦VALE¦HR¦Kettlewell Ltd¦557770-6825¦www.kettlewell.example.com¦Hull¦35¦ruairi.vale@kettlewell.example.com¦07700 900445¦English¦oskar@example.com¦14.06.25`,
  },
  {
    id: 'fresh-mx-03',
    group: 'mixed',
    name: 'KUNDREG 2025-final',
    type: 'organisation',
    columns: [
      'CUSTOMER NAME',
      'Org.nr',
      'Addr 1',
      'Addr 2',
      'Post code',
      'TOWN',
      'Cntry',
      'Email',
      'Email_2',
      'Sector',
      'Turn-over',
      'Staff',
      'Tags/taggar',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: null, note: 'a second address line' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'choice', field: 'country' },
      { kind: 'email', field: 'email' },
      { kind: 'email', field: null, note: 'a second address, the first one is taken' },
      { kind: 'choice', field: 'industry' },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',' },
        field: 'turnover',
        note: 'two currencies',
      },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      { kind: 'multiChoice', format: { separator: ',' }, field: 'tags' },
    ],
    rows: `Orrery Systems Ltd¦556787-6613¦Bangårdsgatan 35 A¦Unit 6¦SE-645 20¦Visby¦SE¦office@orrerysystems.example.com¦¦Food¦€ 12,225,000.00¦22¦Prioriterad, Export, Local
HALYARD FREIGHT LTD¦03819002¦26 Dock Rd¦Unit 9¦LS9 7QW¦Hull¦GB¦info@halyardfreight.example.com¦ap@halyardfreight.example.com¦Retail¦SEK 2,975,000.00¦5¦Partner, Export, Prioriterad
Kettlewell Ltd¦08629743¦16 Canal St¦c/o Sandelund¦HU1 9ZX¦LEEDS¦GB¦hej@kettlewell.example.com¦¦Software¦23,375,000.00 SEK¦14¦Export, Partner
Drumlin Foods¦973332204¦Bangårdsgatan 72¦¦5473¦Bergen¦NO¦order@drumlinfoods.example.com¦¦Logistics¦1,500,000.00 SEK¦22¦Export
Juniper Bygg  ¦556948-7978¦Bangårdsgatan 62¦¦SE-509 77¦LUND¦SE¦office@juniperbygg.example.com¦¦Construction¦€ 4,475,000.00¦22¦
Enebacken GmbH¦¦Hafenweg 55¦c/o Bergvallius¦20403¦Hamburg¦DE¦order@enebackengmbh.example.com¦ap@enebackengmbh.example.com¦Logistics¦€ 1,975,000.00¦5¦Local
Dockside Bygg¦¦Hafenweg 59¦¦21071¦Hamburg¦DE¦order@docksidebygg.example.com¦¦Retail¦¦1¦
Kustlinjen Logistik AB¦558767-8920¦Nygatan 77¦Port 6¦SE-894 16¦Gävle¦SE¦info@kustlinjenlogistik.example.com¦¦Retail¦¦14¦Partner, Local, Prioriterad
Cinderford Trading¦556147-7906¦Fabriksgatan 88¦¦SE-808 90¦Gävle¦SE¦order@cinderfordtrading.example.com¦¦Retail¦€ 1,800,000.00¦5¦Prioriterad, Partner, Local
Sundby Skor¦¦Hafenweg 19¦¦22418¦Kiel¦DE¦office@sundbyskor.example.com¦¦Software¦SEK 7,950,000.00¦3¦Partner, Local
BlueHeron Apps¦558755-2350¦Östra Ringvägen 32 A¦¦SE-392 64¦Gävle¦SE¦info@blueheronapps.example.com¦¦Construction¦SEK 19,500,000.00¦3¦
Bruksgården Ltd¦558562-9512¦Fabriksgatan 33B¦c/o Nyqvistad¦SE-908 71¦Visby¦SE¦info@bruksgarden.example.com¦¦Logistics¦10,375,000.00 SEK¦110¦Prioriterad
Ostkompaniet Syd¦556221-7952¦Åsvägen 53B¦Box 672¦SE-617 94¦LUND¦SE¦hej@ostkompanietsyd.example.com¦¦Food¦150,000.00 SEK¦22¦Prioriterad, Local
QUAYSIDE FOODS  ¦948742235¦Kanalgatan 72¦c/o Melinder¦5802¦Oslo¦NO¦order@quaysidefoods.example.com¦¦Software¦SEK 18,900,000.00¦110¦Partner, Prioriterad, Local
Gråsten AB¦¦Hafenweg 42¦Port 2¦23370¦Hamburg¦DE¦hej@grasten.example.com¦¦¦20,700,000.00 SEK¦9¦Local, Export, Prioriterad
Tornedals Trä¦921801451¦Nygatan 17B¦¦5568¦Bergen¦NO¦order@tornedalstra.example.com¦invoice@tornedalstra.example.com¦Software¦SEK 11,475,000.00¦48¦
järnviksbyggen ab¦950800729¦Kanalgatan 74B¦¦5030¦Oslo¦NO¦order@jarnviksbyggen.example.com¦ap@jarnviksbyggen.example.com¦Software¦21,625,000.00 SEK¦9¦
Lantern & Co¦558965-8422¦Skolgatan 40¦¦SE-600 95¦Malmö¦SE¦hej@lantern.example.com¦¦Construction¦€ 9,950,000.00¦3¦Export
Foxglove & Co¦557430-5716¦Prästgårdsvägen 40¦¦SE-422 23¦Visby¦SE¦order@foxglove.example.com¦ap@foxglove.example.com¦Logistics¦¦3¦Partner
Alderbrook AB¦557722-1994¦Östra Ringvägen 59¦c/o Ekbladh¦SE-385 52¦Gävle¦SE¦order@alderbrook.example.com¦¦Software¦19,975,000.00 SEK¦22¦Prioriterad, Export
Murbruket i Väst AB¦¦Hafenweg 40¦¦20621¦Hamburg¦DE¦office@murbruketi.example.com¦¦Software¦¦9¦Partner
Pebble Trading¦922501900¦Nygatan 73¦¦5168¦Oslo¦NO¦hej@pebbletrading.example.com¦ap@pebbletrading.example.com¦Software¦19,975,000.00 SEK¦¦Partner, Prioriterad
Hollowell Ltd  ¦986287037¦Åsvägen 40 A¦¦5824¦Bergen¦NO¦info@hollowell.example.com¦¦Food¦SEK 19,000,000.00¦3¦Export, Prioriterad, Partner
NORDHAMN SHIPPING AB¦¦Hafenweg 38¦¦23935¦Hamburg¦DE¦hej@nordhamnshipping.example.com¦¦Construction¦SEK 10,500,000.00¦3¦Local
Färgkällan¦556235-7393¦Bangårdsgatan 41B¦Port 3¦SE-538 64¦LUND¦SE¦info@fargkallan.example.com¦¦Construction¦SEK 6,000,000.00¦48¦Partner, Prioriterad, Local
Klockarens GmbH¦09060922¦90 Dock Rd¦¦HU1 9ZX¦Hull¦GB¦office@klockarensgmbh.example.com¦¦Construction¦€ 16,125,000.00¦22¦Local
Tall & Tegel¦07166975¦27 Dock Rd¦¦LS9 7QW¦Bath¦GB¦info@talltegel.example.com¦¦Food¦€ 18,975,000.00¦110¦Export, Partner
Isbjörnen Trading¦559356-9856¦Fabriksgatan 7¦Unit 25¦SE-878 79¦Malmö¦SE¦order@isbjornentrading.example.com¦¦Software¦€ 11,250,000.00¦250¦`,
  },
  {
    id: 'fresh-mx-04',
    group: 'mixed',
    name: 'Blad1 (2)',
    type: 'organisation',
    columns: [
      'Namn',
      'Telefon ',
      'E-POST',
      'Web adress',
      'Postnr + ort',
      'Land',
      'Contact',
      'Contact date',
      'Anstälda',
      'Fax',
      'column_10',
      'Noteringar',
    ],
    expect: [
      { kind: 'text', field: 'name', note: 'firms, not people' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'url', field: 'website' },
      { kind: 'text', field: null, note: 'two fields in one column' },
      { kind: 'text', field: 'country' },
      { kind: 'text', field: null, note: 'a person at the firm' },
      {
        kind: 'date',
        format: { date: 'MM/dd/yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      { kind: 'empty', field: null, note: 'no cell to go by' },
      { kind: 'text', field: null, note: 'no header, and the cells do not say' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Kustlinjen Logistik AB¦+46 31 390 06 09¦hello@kustlinjenlogistik.example.com¦http://kustlinjenlogistik.example.com¦333 88 Halmstad¦SE¦Sanna Lundvarg¦06/14/2024¦¦¦¦
HALYARD FREIGHT LTD¦¦sales@halyardfreight.example.com¦http://halyardfreight.example.com¦981 36 MORA¦SE¦Nils-Erik Tegnefors¦09/05/2024¦2¦¦ny¦
NORDHAMN SHIPPING AB¦040-628 04 72¦info@nordhamnshipping.example.com¦¦525 53 Norrköping¦SE¦Lennart Rydhäll¦10/03/2024¦2¦¦ny¦
Pebble Trading¦+46 31 390 06 71¦info@pebbletrading.example.com¦http://pebbletrading.example.com¦436 63 Lund¦Danmark¦Yasmin Sandelund¦06/16/2025¦5¦¦OLD¦Betalar sent
Färgkällan¦040-628 04 06¦hello@fargkallan.example.com¦¦497 21 Nyköping¦Sverige¦Agneta Nyqvistad¦02/05/2024¦5¦¦kolla¦Bra kaffe
Sundby Skor¦031-390 06 15¦kontakt@sundbyskor.example.com¦¦925 40 SKELLEFTEÅ¦SE¦Viggo Sjöwalld¦01/04/2024¦75¦¦OLD¦vill ha pappersfaktura
Murbruket i Väst AB¦+46 31 390 06 68¦kontakt@murbruketi.example.com¦www.murbruketi.example.com¦859 83 Göteborg¦Sweden¦Pernilla Öhrnberg¦12/24/2024¦2¦¦¦prefers English
Orrery Systems Ltd¦031-390 06 49¦sales@orrerysystems.example.com¦http://orrerysystems.example.com¦775 88 Trollhättan¦Sweden¦Didrik Dahlgärde¦11/15/2025¦2¦¦ny¦new owner since May
Ostkompaniet Syd¦031-390 06 64¦info@ostkompanietsyd.example.com¦www.ostkompanietsyd.example.com¦899 64 Västerås¦Sweden¦Bosse Ekbladh¦02/07/2025¦5¦¦¦Slutar med oss?
Kettlewell Ltd¦+46 31 390 06 53¦sales@kettlewell.example.com¦http://kettlewell.example.com¦861 75 KIRUNA¦SE¦¦04/23/2024¦¦¦¦Betalar sent
Drumlin Foods¦040-628 04 92¦info@drumlinfoods.example.com¦http://drumlinfoods.example.com¦575 22 Mölndal¦Sverige¦Malin Hagströmer¦06/06/2025¦2¦¦ny¦prefers English
BlueHeron Apps¦040-628 04 85¦sales@blueheronapps.example.com¦¦696 56 Uppsala¦SE¦Fredrik Melinder¦08/15/2024¦¦¦¦
Tall & Tegel¦+46 31 390 06 29¦info@talltegel.example.com¦http://talltegel.example.com¦876 68 Trollhättan¦Sweden¦Ulrika Åkerlind¦06/17/2025¦5¦¦¦Bra kaffe`,
  },
  {
    id: 'fresh-mx-05',
    group: 'mixed',
    name: 'pipeline_export',
    type: 'sale',
    columns: [
      'DEAL',
      'Kund',
      'Belopp',
      'Curr.',
      'Stage ',
      'Prob',
      'Close dt',
      'Skapad',
      'Owner',
      'Källa',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', format: { decimal: '.' }, field: 'amount' },
      { kind: 'text', field: null, note: 'the currency of the amount beside it' },
      { kind: 'text', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'date', format: { date: 'dd/MM/yyyy' }, field: 'close_date' },
      {
        kind: 'date',
        format: { date: 'MM/dd/yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'email', field: 'owner' },
      { kind: 'text', field: 'source' },
    ],
    rows: `Support plan¦Drumlin Foods¦44201.50¦SEK¦kvalificerad¦10¦05/01/2026¦08/10/2024¦sanna@example.com¦Telefon
Konsulttimmar maj¦Kustlinjen Logistik AB¦20278.50¦GBP¦Lost¦0¦08/07/2026¦11/04/2025¦sanna@example.com¦Website
Mässmonter¦Färgkällan¦14427.50¦EUR¦offert¦90¦20/07/2026¦12/05/2024¦sanna@example.com¦Website
Ny kyl¦järnviksbyggen ab¦50112.00¦SEK¦Won¦100¦20/07/2026¦10/16/2024¦sanna@example.com¦Website
Container Hull-Göteborg¦Ostkompaniet Syd¦55577.00¦EUR¦Proposal¦90¦21/09/2025¦10/04/2024¦callum@example.com¦
Licences x 25¦HALYARD FREIGHT LTD¦27540.50¦SEK¦Lost¦0¦13/04/2026¦02/20/2024¦j.palm@example.com¦
Skyltpaket¦Pebble Trading¦23900.00¦SEK¦New¦25¦14/09/2025¦08/28/2024¦sanna@example.com¦mässa
Freight Q3¦NORDHAMN SHIPPING AB¦1345.50¦GBP¦New¦75¦09/12/2025¦01/06/2025¦j.palm@example.com¦Referral
Montage¦Kettlewell Ltd¦32229.90¦SEK¦WON¦100¦07/01/2026¦08/12/2025¦j.palm@example.com¦mässa
REFILL ORDER¦Sundby Skor¦47502.50¦EUR¦Proposal¦75¦¦12/09/2025¦j.palm@example.com¦Referral
Trial -> yearly¦BlueHeron Apps¦2392.25¦SEK¦kvalificerad¦25¦20/09/2025¦12/17/2024¦sanna@example.com¦
pallställ 40 m¦Orrery Systems Ltd¦6983.25¦GBP¦Lost¦0¦¦12/12/2025¦sanna@example.com¦mässa
Website relaunch¦Murbruket i Väst AB¦21993.25¦SEK¦kvalificerad¦¦28/10/2025¦09/21/2024¦j.palm@example.com¦webbplats`,
  },
  {
    id: 'fresh-mx-06',
    group: 'mixed',
    name: 'SALES_forsaljning',
    type: 'sale',
    columns: [
      'Order ref',
      'Descripton',
      'Buyer',
      'TOTAL',
      'TOTAL_2',
      'Säljfas',
      'Avslut',
      'Handled by',
      'Notes ',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      {
        kind: 'text',
        field: 'name',
        note: 'a short title of the sale; the remarks have their own column',
      },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'money', format: { decimal: '.', thousands: ',', currency: 'EUR' }, field: 'amount' },
      {
        kind: 'number',
        field: null,
        note: 'a second total nobody explained; the comma cannot be read',
      },
      { kind: 'text', field: 'stage' },
      { kind: 'date', format: { date: 'd-MMM-yyyy' }, field: 'close_date' },
      { kind: 'email', field: 'owner', note: 'the colleague who has the sale' },
      { kind: 'text', field: 'note' },
    ],
    rows: `2025/0011¦Second trial batch¦Yasmin Bergvallius¦7,432.00 EUR¦¦vunnen¦18-Mar-2025¦ulrika.v@example.com¦deliver to back door
2025/0018¦Hyllor till butik, fas 2¦Malin Öhrnberg¦€1,086.50¦38,886¦Lost¦15-Aug-2025¦oskar@example.com¦
2025/0022¦Provleverans¦Ostkompaniet Syd¦EUR 2,936.40¦39,796¦proposal¦10-Feb-2025¦leo@example.com¦väntar på PO
2025/0029¦Signage for lobby¦HALYARD FREIGHT LTD¦€6,115.00¦10,860¦proposal¦¦ulrika.v@example.com¦Kreditkoll ok
2025/0032¦LED strips¦Sundby Skor¦2,936.00 EUR¦46,956¦vunnen¦16-Jun-2025¦ulrika.v@example.com¦
2025/0038¦Transport Kiel¦Tall & Tegel¦€9,360.00¦52,341¦Offert¦18-Jul-2025¦oskar@example.com¦
2025/0042¦Service visit¦Elsa-Karin Wallentorp¦EUR 8,548.40¦76,770¦Offert¦2-Aug-2025¦ulrika.v@example.com¦Same as last year
2025/0047¦Emballage¦Drumlin Foods¦5,568.00 EUR¦33,373¦Offert¦18-Jul-2025¦ulrika.v@example.com¦del 1 fakturerad
2025/0050¦Spare filters¦Murbruket i Väst AB¦7,223.40 EUR¦63,439¦Won¦27-Jul-2025¦leo@example.com¦
2025/0053¦Kontorsstolar¦Kettlewell Ltd¦EUR 9,132.50¦¦Lost¦2-May-2025¦oskar@example.com¦
2025/0057¦Arbetskläder 30 pers¦Pernilla Sjöwalld¦€9,654.40¦7,300¦NY¦3-Dec-2025¦oskar@example.com¦
2025/0060¦Ombyggnad kassa¦Inger Zetterqvarn¦7,825.00 EUR¦36,354¦vunnen¦12-May-2025¦leo@example.com¦Same as last year`,
  },
  {
    id: 'fresh-mx-07',
    group: 'mixed',
    name: 'fordon_vehicles',
    type: null,
    columns: [
      'REG NO',
      'Make/märke',
      'Modell',
      'Year',
      'Mätarställning',
      'Fuel',
      'Last service',
      'Nästa besiktning',
      'Driver',
      'Driver tel',
      'Lease/mån',
      'column_12',
    ],
    expect: [
      { kind: 'identifier', field: null },
      { kind: 'text', field: null },
      { kind: 'text', field: null },
      { kind: 'number', format: { decimal: '.' }, field: null },
      { kind: 'number', format: { decimal: ',', thousands: ' ' }, field: null },
      { kind: 'text', field: null },
      { kind: 'date', format: { date: 'dd/MM/yyyy' }, field: null },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: null },
      { kind: 'text', field: null },
      { kind: 'phone', field: null },
      { kind: 'number', format: { decimal: ',', thousands: ' ' }, field: null },
      { kind: 'text', field: null },
    ],
    rows: `KLM41E¦Volta¦Transit 3¦2018¦100 322¦Diesel¦22/05/2024¦2025-08-27¦Fredrik Sjöwalld¦070-174 06 10¦8 560,00¦
GNU534¦Halden¦Combi¦2018¦167 597¦HVO¦22/02/2025¦2025-09-11¦Bosse Hossini¦070-174 06 17¦4 453,50¦repa vä dörr
RTX96A¦Halden¦Combi¦2018¦192 111¦Diesel¦13/04/2024¦2025-04-07¦Tobias Rosenhed¦070-174 06 24¦8 672,00¦såld?
GNU447¦Norsk El¦E-Van¦2018¦60 043¦diesel¦10/07/2025¦2025-02-06¦Elsa-Karin Hagströmer¦070-174 06 31¦5 781,00¦winter tyres in garage
KLM15A¦Volta¦Pickup¦2021¦69 022¦Diesel¦¦2025-09-14¦Agneta Ekbladh¦070-174 06 38¦¦winter tyres in garage
KLM614¦Brask¦B12 lastbil¦2018¦165 904¦HVO¦24/01/2025¦2025-09-24¦Lennart Lundvarg¦070-174 06 45¦5 051,00¦repa vä dörr
BHW47K¦Trailer¦¦2015¦¦¦09/10/2025¦2026-05-11¦¦¦6 934,50¦
RTX184¦Volta¦Transit 3¦2021¦34 790¦EL¦12/05/2025¦2026-07-16¦Cecilia Sandelund¦070-174 06 59¦4 089,50¦såld?
RTX66E¦Halden¦Kombi¦2017¦218 799¦Petrol¦21/04/2024¦2026-01-06¦Inger Öhrnberg¦070-174 06 66¦¦
BHW99E¦Brask¦B7¦2021¦9 586¦Diesel¦03/12/2025¦2025-02-03¦Nils-Erik Norrbystad¦070-174 06 73¦3 765,50¦winter tyres in garage
BHW58K¦Norsk El¦E-Van L¦2018¦10 479¦Diesel¦20/06/2024¦2025-06-23¦Ulrika Wallentorp¦070-174 06 80¦2 290,00¦repa vä dörr
BHW457¦Släp¦2 axlar¦2017¦¦¦22/10/2024¦2026-11-07¦¦¦¦såld?`,
  },
];
