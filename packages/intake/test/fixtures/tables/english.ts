// Tables with English headers. Invented data; headers and expectations are written by hand.
import type { FixtureTable } from '../types.ts';

export const ENGLISH: FixtureTable[] = [
  {
    id: 'en-01',
    group: 'english',
    name: 'contacts',
    type: 'person',
    columns: [
      'First Name',
      'Middle Name',
      'Last Name',
      'Company',
      'Job Title',
      'E-mail Address',
      'Business Phone',
      'Mobile Phone',
      'Business Street',
      'Business City',
      'Business Postal Code',
      'Birthday',
      'Notes',
    ],
    expect: [
      { kind: 'text', field: 'first_name' },
      { kind: 'empty', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'last_name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'birthday' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Jarvis¦¦Driftmere¦Copperdale Supplies LLP¦Project coordinator¦jarvis.driftmere@example.com¦0113 496 0167¦+44 20 7946 0711¦93 Mill Lane¦Stirling¦EX17 7HB¦¦Likes short messages
Kerensa¦¦Ravenhurst¦Saltmarsh Systems¦Production planner¦kerensa.ravenhurst@example.com¦0113 496 0733¦+44 20 7946 0142¦125 Station Road¦Leeds¦EX6 5AE¦1979-04-04¦Interested in the yearly agreement
Verity¦¦Loxbury¦Hartbeck Bakery¦Warehouse lead¦verity.loxbury@example.com¦0113 496 0171¦+44 20 7946 0706¦8 Chapel Hill¦Durham¦EX7 8BJ¦1962-10-08¦
Tamsin¦¦Larkmoor¦Pebblebrook Systems Limited¦Head of finance¦tamsin.larkmoor@example.com¦0113 496 0669¦+44 20 7946 0343¦52 Weaver Close¦Norwich¦DH12 5JG¦¦Has used us before
Alaric¦¦Knapweed¦Vantry Foods Ltd¦Receptionist¦alaric.knapweed@example.com¦0113 496 0490¦+44 20 7946 0946¦80 Foundry Row¦Carlisle¦TR19 9DJ¦1998-04-21¦
Xanthe¦¦Hollowell¦Larkfield Textiles¦Buyer¦xanthe.hollowell@example.com¦0113 496 0667¦+44 20 7946 0780¦45 Canal Walk¦Exeter¦CA9 5GH¦1990-01-20¦Wants a new price list
Gideon¦¦Coldwater¦Ironwick Textiles Limited¦Site engineer¦gideon.coldwater@example.com¦0113 496 0500¦+44 20 7946 0279¦110 Canal Walk¦Hereford¦NR18 5JE¦1966-08-03¦
Garrick¦¦Mirefield¦¦Managing director¦garrick.mirefield@example.com¦0113 496 0254¦+44 20 7946 0111¦139 Weaver Close¦Ipswich¦CA5 7GG¦¦Moved to a bigger office
Leopold¦¦Elderfen¦Fernholt Bakery Ltd¦Sales manager¦leopold.elderfen@example.com¦0113 496 0828¦+44 20 7946 0200¦26 Meadow Drive¦Preston¦PR11 7EG¦¦Needs an answer this week
Ulric¦¦Ivorstone¦Quillgate Systems LLP¦Office manager¦ulric.ivorstone@example.com¦0113 496 0375¦+44 20 7946 0508¦13 Station Road¦Truro¦IP5 3EJ¦1961-06-11¦Back from leave next month
Maren¦¦Vexley¦Wexcombe Joinery¦IT support¦maren.vexley@example.com¦0113 496 0504¦+44 20 7946 0494¦11 Station Road¦Lincoln¦IP18 4AG¦1985-05-10¦Asked for references
Yorick¦¦Copperthorne¦¦Designer¦yorick.copperthorne@example.com¦0113 496 0793¦+44 20 7946 0384¦110 Meadow Drive¦Bangor¦LS2 6GG¦1972-07-21¦`,
  },
  {
    id: 'en-02',
    group: 'english',
    name: 'people_export',
    type: 'person',
    columns: [
      'Contact ID',
      'First name',
      'Last name',
      'Email',
      'Phone',
      'Position',
      'Status',
      'Preferred language',
      'Newsletter',
      'Created at',
      'Contact owner',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'text', field: 'job_title' },
      { kind: 'choice', field: 'status' },
      { kind: 'choice', field: 'language' },
      {
        kind: 'boolean',
        format: { trueValues: ['yes'], falseValues: ['no'] },
        field: 'newsletter',
      },
      {
        kind: 'dateTime',
        format: { date: 'yyyy-MM-dd HH:mm' },
        field: null,
        note: 'the field is not writable',
      },
      { kind: 'choice', field: null, note: 'the type has no such field' },
    ],
    rows: `C-1041¦Wendell¦Kettlebrook¦wendell.kettlebrook@example.com¦+442079460670¦IT support¦Former customer¦English¦yes¦2024-04-03 14:54¦Caspian
C-1044¦Caspian¦Whitlowe¦caspian.whitlowe@example.com¦+442079460808¦Marketing assistant¦Customer¦English¦yes¦2023-02-23 13:23¦Caspian
C-1045¦Honor¦Plumtrey¦honor.plumtrey@example.com¦+442079460241¦Receptionist¦Lead¦French¦no¦2025-07-23 11:21¦Caspian
C-1049¦Jarvis¦Silverdene¦jarvis.silverdene@example.com¦+442079460136¦Project coordinator¦Customer¦German¦yes¦2025-06-24 18:43¦Caspian
C-1051¦Delphine¦Quarrington¦delphine.quarrington@example.com¦+442079460967¦Sales manager¦Former customer¦English¦yes¦2021-08-17 15:34¦Caspian
C-1053¦Ulric¦Mirefield¦ulric.mirefield@example.com¦+442079460638¦Purchasing manager¦Former customer¦English¦no¦2021-02-07 13:20¦Honor
C-1055¦Verity¦Thistlewick¦verity.thistlewick@example.com¦+442079460720¦Warehouse lead¦Customer¦French¦no¦2023-12-28 14:49¦Wendell
C-1058¦Garrick¦Amberstone¦garrick.amberstone@example.com¦+442079460844¦Site engineer¦Customer¦French¦no¦2025-12-12 12:42¦Caspian
C-1059¦Petra¦Coldwater¦petra.coldwater@example.com¦+442079460825¦Head of finance¦Customer¦English¦yes¦2025-09-25 17:28¦Nerys
C-1062¦Quill¦Larkmoor¦quill.larkmoor@example.com¦+442079460278¦Buyer¦Lead¦English¦yes¦2021-10-20 14:28¦Nerys
C-1064¦Hester¦Hazelbeck¦hester.hazelbeck@example.com¦+442079460712¦Production planner¦Customer¦French¦yes¦2024-12-08 11:22¦Nerys
C-1068¦Dalia¦Farthingale¦dalia.farthingale@example.com¦+442079460461¦Office manager¦Lead¦English¦yes¦2025-08-17 14:10¦Caspian
C-1072¦Bram¦Ivorstone¦bram.ivorstone@example.com¦+442079460352¦Managing director¦Lead¦French¦no¦2022-10-21 11:55¦Nerys
C-1073¦Ivo¦Brackenridge¦ivo.brackenridge@example.com¦+442079460265¦Designer¦Former customer¦German¦yes¦2021-12-06 12:44¦Caspian
C-1077¦Corin¦Pennyfold¦corin.pennyfold@example.com¦+442079460618¦Marketing assistant¦Customer¦English¦yes¦2024-03-28 18:38¦Wendell
C-1081¦Fenna¦Nettleby¦fenna.nettleby@example.com¦+442079460481¦Project coordinator¦Former customer¦German¦no¦2021-08-27 11:00¦Caspian
C-1083¦Kerensa¦Copperthorne¦kerensa.copperthorne@example.com¦+442079460177¦Office manager¦Lead¦English¦no¦2025-06-10 10:52¦Caspian
C-1084¦Osric¦Gorsedown¦osric.gorsedown@example.com¦+442079460315¦Production planner¦Lead¦French¦no¦2024-01-19 18:34¦Wendell
C-1088¦Emrys¦Knapweed¦emrys.knapweed@example.com¦+442079460834¦IT support¦Lead¦English¦yes¦2021-08-09 17:12¦Wendell
C-1092¦Silas¦Mossgrave¦silas.mossgrave@example.com¦+442079460728¦Designer¦Customer¦French¦no¦2021-02-20 16:22¦Nerys
C-1093¦Tamsin¦Elderfen¦tamsin.elderfen@example.com¦+442079460409¦Buyer¦Customer¦French¦no¦2023-11-28 13:02¦Honor
C-1096¦Maren¦Emberley¦maren.emberley@example.com¦+442079460241¦Receptionist¦Customer¦English¦no¦2023-03-04 15:06¦Wendell
C-1097¦Isolde¦Orchardson¦isolde.orchardson@example.com¦+442079460508¦Sales manager¦Former customer¦English¦yes¦2021-09-12 12:52¦Wendell
C-1101¦Flora¦Brindlewood¦flora.brindlewood@example.com¦¦Managing director¦Former customer¦English¦yes¦2024-11-26 09:45¦Caspian
C-1104¦Xanthe¦Oakhanger¦xanthe.oakhanger@example.com¦+442079460637¦Head of finance¦Former customer¦English¦yes¦2025-03-19 17:08¦Nerys
C-1107¦Leopold¦Underbarrow¦leopold.underbarrow@example.com¦+442079460513¦Warehouse lead¦Customer¦English¦yes¦2021-08-10 11:15¦Nerys
C-1110¦Nerys¦Hollowell¦nerys.hollowell@example.com¦+442079460789¦Purchasing manager¦Former customer¦German¦no¦2022-12-16 16:22¦Honor
C-1114¦Edric¦Loxbury¦edric.loxbury@example.com¦+442079460895¦Site engineer¦Lead¦English¦yes¦2024-06-28 08:23¦Honor
C-1117¦Lavinia¦Ashcombe¦lavinia.ashcombe@example.com¦+442079460998¦Project coordinator¦Former customer¦German¦no¦2022-07-24 12:02¦Wendell
C-1120¦Rosalind¦Northgale¦rosalind.northgale@example.com¦+442079460554¦Designer¦Customer¦French¦yes¦2023-02-20 15:42¦Nerys`,
  },
  {
    id: 'en-03',
    group: 'english',
    name: 'Client people',
    type: 'person',
    columns: ['Name', 'Company', 'Role', 'Email', 'Mobile', 'Town', 'Comments'],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Nolan Mirefield¦Vantry Printing Limited¦Head of finance¦nmirefield@example.com¦+44 7700 900692¦Preston¦Likes short messages
Verity Gorsedown¦Ashlock Builders Limited¦Office manager¦vgorsedown@example.com¦+44 7700 900607¦Carlisle¦Speaks to the board in June
Tamsin Dunmarsh¦Thornvale Printing Ltd¦Receptionist¦tdunmarsh@example.com¦+44 7700 900321¦Ipswich¦Send the brochure again
Osric Brackenridge¦Pebblebrook Bakery¦Production planner¦obrackenridge@example.com¦+44 7700 900359¦Durham¦
Milo Foxcroft-Hale¦Hartbeck Foods Ltd¦Designer¦mfoxcrofthale@example.com¦+44 7700 900754¦Lincoln¦Interested in the yearly agreement
Caspian Knapweed¦Larkfield Systems LLP¦Purchasing manager¦cknapweed@example.com¦+44 7700 900113¦Bangor¦
Ivo Ivorstone¦Maplecross Gardens¦Sales manager¦iivorstone@example.com¦+44 7700 900778¦Hereford¦
Dalia Northgale¦Quillgate Systems Limited¦Project coordinator¦dnorthgale@example.com¦+44 7700 900854¦Truro¦
Petra Pennyfold¦Tidewell Textiles¦Buyer¦ppennyfold@example.com¦+44 7700 900637¦Stirling¦Asked for references
Wendell Larkmoor¦Copperdale Systems¦Warehouse lead¦wlarkmoor@example.com¦+44 7700 900564¦Norwich¦Needs an answer this week
Kester Amberstone¦Eastmere Bakery Ltd¦Managing director¦kamberstone@example.com¦+44 7700 900671¦Leeds¦Met at the autumn fair
Lavinia Nettleby¦Windlass Supplies LLP¦Site engineer¦lnettleby@example.com¦+44 7700 900272¦Exeter¦Wants a new price list`,
  },
  {
    id: 'en-04',
    group: 'english',
    name: 'Members 2025',
    type: 'person',
    columns: [
      'No.',
      'Name',
      'Address',
      'Postcode',
      'Town',
      'Tel.',
      'E-mail',
      'Date of birth',
      'Joined',
      'Fee paid',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: 'street', note: 'the town and the postcode have their own columns' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'date', format: { date: 'dd/MM/yyyy' }, field: 'birthday' },
      {
        kind: 'date',
        format: { date: 'd MMM yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      {
        kind: 'boolean',
        format: { trueValues: ['y'], falseValues: ['n'] },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `215¦Ivo Nettleby¦108 Mill Lane¦LS15 3FD¦Exeter¦0113 496 0942¦ivo.nettleby@example.com¦24/09/1989¦26 December 2020¦Y
216¦Emrys Plumtrey¦51 Quarry Street¦LS14 7HD¦Carlisle¦0113 496 0455¦emrys.plumtrey@example.com¦03/02/1971¦26 July 2020¦Y
218¦Flora Gorsedown¦23 Harbour View¦TR3 8JH¦Bangor¦0113 496 0617¦flora.gorsedown@example.com¦12/08/1982¦7 September 2013¦Y
219¦Verity Knapweed¦83 Mill Lane¦CA6 8HE¦Hereford¦0113 496 0963¦verity.knapweed@example.com¦04/09/1957¦8 August 2021¦Y
223¦Kerensa Loxbury¦96 Chapel Hill¦PR3 9GD¦Stirling¦¦kerensa.loxbury@example.com¦26/12/1966¦24 July 2013¦Y
225¦Nerys Orchardson¦51 Chapel Hill¦CA18 7FE¦Ipswich¦0113 496 0774¦nerys.orchardson@example.com¦21/05/1962¦27 February 2019¦N
228¦Quill Inkpenny¦12 Weaver Close¦PR6 9JH¦Durham¦0113 496 0372¦quill.inkpenny@example.com¦11/10/1994¦2 December 2019¦Y
229¦Jorun Dunmarsh¦72 Mill Lane¦CA6 7DA¦Lincoln¦0113 496 0932¦jorun.dunmarsh@example.com¦02/08/1984¦28 April 2022¦N
233¦Edric Silverdene¦69 Station Road¦NR3 2JF¦Leeds¦0113 496 0924¦edric.silverdene@example.com¦25/09/1987¦14 October 2012¦Y
235¦Jarvis Foxcroft-Hale¦99 Meadow Drive¦DH8 2GA¦Preston ¦¦jarvis.foxcroft-hale@example.com¦17/03/1970¦13 November 2020¦N
237¦Petra Junipeck¦82 Quarry Street¦TR5 5ED¦Norwich¦¦petra.junipeck@example.com¦17/05/1996¦21 September 2013¦N
241¦Wendell Quarrington¦132 Foundry Row¦TR13 1BA¦Truro ¦¦wendell.quarrington@example.com¦06/05/1967¦5 September 2023¦Y
243¦Leopold Brackenridge¦49 Meadow Drive¦EX11 1EB¦Bangor¦0113 496 0460¦leopold.brackenridge@example.com¦28/05/1951¦8 September 2023¦Y
247¦Bram Kettlebrook¦73 Quarry Street¦TR12 8EE¦Leeds¦0113 496 0925¦bram.kettlebrook@example.com¦28/12/1974¦17 August 2023¦Y`,
  },
  {
    id: 'en-05',
    group: 'english',
    name: 'companies',
    type: 'organisation',
    columns: [
      'Company name',
      'Registration number',
      'Industry',
      'Employees',
      'Annual revenue',
      'Website',
      'Main phone',
      'Country',
      'Tags',
      'Last activity',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', format: { decimal: '.' }, field: 'number' },
      { kind: 'choice', field: 'industry' },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',', currency: 'GBP' },
        field: 'turnover',
      },
      { kind: 'url', field: 'website' },
      { kind: 'phone', field: 'phone' },
      { kind: 'choice', field: 'country' },
      { kind: 'multiChoice', format: { separator: ';' }, field: 'tags' },
      {
        kind: 'dateTime',
        format: { date: "yyyy-MM-dd'T'HH:mm:ss" },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `Brackenby Bakery¦84027530¦Software¦15¦£185,000¦https://brackenby-bakery.example.com¦+44 20 7946 0685¦Netherlands¦Priority¦2025-11-10T09:07:59
Lowfen Printing Ltd¦32549029¦Software¦110¦£1,255,000¦https://lowfen-printing.example.com¦+44 20 7946 0510¦United Kingdom¦Local;Export¦2024-10-03T16:01:57
Hartbeck Bakery Limited¦74718005¦Logistics¦25¦£650,000¦https://hartbeck-bakery.example.com¦+44 20 7946 0662¦Netherlands¦Partner;Priority¦2025-03-05T10:33:29
Ollerton Foods LLP¦28962721¦Logistics¦4¦£3,415,000¦https://ollerton-foods.example.com¦+44 20 7946 0603¦United Kingdom¦Partner;Local¦2024-09-08T11:18:55
Larkfield Gardens LLP¦97706079¦Food¦12¦£112,000¦https://larkfield-gardens.example.com¦+44 20 7946 0180¦Ireland¦Local;Export¦2025-10-04T12:33:33
Ashlock Systems¦68109593¦Construction¦4¦£12,825,000¦https://ashlock-systems.example.com¦+44 20 7946 0247¦Ireland¦¦2024-03-13T14:06:25
Underhill Foods¦31258836¦Construction¦4¦£805,000¦https://underhill-foods.example.com¦+44 20 7946 0416¦Netherlands¦¦2024-03-19T11:33:11
Ravensby Systems LLP¦90612041¦Construction¦8¦£2,135,000¦https://ravensby-systems.example.com¦+44 20 7946 0266¦United Kingdom¦Priority;Local¦2024-10-21T13:43:44
Bellwether Foods Ltd¦66612430¦Retail¦250¦£225,000¦https://bellwether-foods.example.com¦+44 20 7946 0170¦United Kingdom¦Priority;Local;Partner¦2024-09-04T14:18:42
Vantry Supplies LLP¦87215912¦Logistics¦40¦£1,295,000¦https://vantry-supplies.example.com¦+44 20 7946 0405¦Ireland¦¦2024-05-05T09:09:30
Copperdale Bakery¦72566464¦Construction¦60¦£690,000¦https://copperdale-bakery.example.com¦+44 20 7946 0144¦United Kingdom¦Priority;Partner¦2025-10-06T17:08:08
Fernholt Freight LLP¦38607370¦Logistics¦110¦£3,455,000¦https://fernholt-freight.example.com¦+44 20 7946 0937¦Ireland¦¦2024-06-14T18:39:55
Stonecrop Gardens LLP¦34503063¦Retail¦60¦£152,000¦https://stonecrop-gardens.example.com¦+44 20 7946 0993¦United Kingdom¦Priority;Local¦2025-06-18T12:50:00
Thornvale Supplies¦88609977¦Software¦40¦£12,865,000¦https://thornvale-supplies.example.com¦+44 20 7946 0745¦United Kingdom¦Local;Partner;Export¦2025-03-20T18:09:17
Tidewell Supplies¦27828154¦Food¦8¦£845,000¦https://tidewell-supplies.example.com¦+44 20 7946 0321¦United Kingdom¦Partner¦2025-06-09T18:39:36
Maplecross Bakery Ltd¦58320209¦Retail¦8¦£2,175,000¦https://maplecross-bakery.example.com¦+44 20 7946 0156¦United Kingdom¦Partner;Export;Priority¦2024-01-10T15:44:55
Saltmarsh Joinery¦51291611¦Retail¦15¦£265,000¦https://saltmarsh-joinery.example.com¦+44 20 7946 0901¦Ireland¦Export¦2024-08-20T15:26:57
Kestrelway Foods¦69001635¦Logistics¦250¦£1,335,000¦https://kestrelway-foods.example.com¦+44 20 7946 0487¦United Kingdom¦Priority;Local¦2024-09-25T17:04:50
Wexcombe Bakery¦15383896¦Software¦250¦£730,000¦https://wexcombe-bakery.example.com¦+44 20 7946 0588¦Netherlands¦Priority;Partner¦2024-03-12T16:23:37
Oxmoor Textiles Ltd¦22932457¦Food¦12¦£3,495,000¦https://oxmoor-textiles.example.com¦+44 20 7946 0977¦United Kingdom¦Export;Partner¦2024-11-19T18:38:03
Windlass Bakery LLP¦69031065¦Retail¦25¦£192,000¦https://windlass-bakery.example.com¦+44 20 7946 0544¦Netherlands¦Priority;Export¦2024-11-05T13:00:59
Pebblebrook Supplies Limited¦35209694¦Food¦60¦£12,905,000¦https://pebblebrook-supplies.example.com¦+44 20 7946 0767¦Netherlands¦Export;Priority;Local¦2025-01-16T18:31:51
Juniper Gardens Limited¦68782068¦Software¦40¦£885,000¦https://juniper-gardens.example.com¦+44 20 7946 0586¦United Kingdom¦Local;Priority¦2024-12-20T16:33:22
Pinfold Foods¦74246435¦Food¦110¦£2,215,000¦https://pinfold-foods.example.com¦+44 20 7946 0416¦United Kingdom¦Priority;Local;Export¦2024-03-20T12:29:18
Nethergate Gardens¦17107252¦Retail¦15¦£305,000¦https://nethergate-gardens.example.com¦+44 20 7946 0302¦United Kingdom¦Local;Partner;Priority¦2025-12-04T16:07:30
Quillgate Supplies Limited¦21613685¦Food¦8¦£1,375,000¦https://quillgate-supplies.example.com¦+44 20 7946 0301¦Netherlands¦Partner;Local¦2024-01-03T10:26:34
Eastmere Builders LLP¦62960849¦Software¦4¦£770,000¦https://eastmere-builders.example.com¦+44 20 7946 0869¦United Kingdom¦Export;Local¦2024-10-15T17:22:25
Millrace Builders¦33247559¦Retail¦60¦£3,535,000¦https://millrace-builders.example.com¦+44 20 7946 0935¦Ireland¦¦2024-04-06T16:39:17
Yarrowfield Bakery¦34151225¦Food¦15¦£232,000¦https://yarrowfield-bakery.example.com¦+44 20 7946 0335¦Netherlands¦Priority;Partner¦2025-01-19T18:13:25
Ironwick Gardens Limited¦97994329¦Food¦4¦£12,945,000¦https://ironwick-gardens.example.com¦+44 20 7946 0312¦United Kingdom¦¦2024-12-07T08:11:47`,
  },
  {
    id: 'en-06',
    group: 'english',
    name: 'Customers',
    type: 'organisation',
    columns: [
      'Customer no.',
      'Name',
      'VAT number',
      'Address line 1',
      'Address line 2',
      'City',
      'Post code',
      'Country code',
      'Invoice email',
      'Payment terms (days)',
      'Credit limit',
      'Balance',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'choice', field: 'country' },
      { kind: 'email', field: 'email' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'number',
        format: { decimal: '.', thousands: ',' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
    ],
    rows: `10011¦Quillgate Printing LLP¦GB211860603¦94 Orchard Way¦¦Truro¦TR17 1AB¦GB¦office@quillgate-printing.example.com¦30¦5,500.00¦0.00
10013¦Ironwick Builders¦GB948429623¦56 Station Road¦Unit 4¦Leeds¦EX12 9BA¦GB¦info@ironwick-builders.example.com¦14¦17,000.00¦412.50
10016¦Tidewell Textiles Ltd¦GB874169391¦116 Station Road¦¦Lincoln¦IP8 4GE¦IE¦accounts@tidewell-textiles.example.com¦30¦20,500.00¦-86.20
10019¦Nethergate Printing¦GB989017590¦4 Chapel Hill¦¦Ipswich¦IP10 6JA¦GB¦accounts@nethergate-printing.example.com¦10¦8,000.00¦1250.00
10023¦Underhill Freight¦GB195307632¦136 Mill Lane¦Second floor¦Carlisle¦IP19 1JD¦GB¦info@underhill-freight.example.com¦30¦11,500.00¦0.00
10025¦Hartbeck Freight LLP¦GB762069391¦47 Meadow Drive¦¦Durham¦LS19 2AJ¦GB¦accounts@hartbeck-freight.example.com¦14¦26,000.00¦73.95
10026¦Brackenby Gardens¦GB250968529¦17 Quarry Street¦The Old Dairy¦Hereford¦NR4 4BB¦IE¦info@brackenby-gardens.example.com¦30¦3,000.00¦-15.00
10030¦Larkfield Supplies Ltd¦GB654119289¦60 Tanner Street¦¦Norwich¦EX14 5EG¦GB¦info@larkfield-supplies.example.com¦14¦6,500.00¦918.40
10032¦Pebblebrook Bakery¦GB105161568¦54 Orchard Way¦¦Preston¦DH5 1HF¦GB¦office@pebblebrook-bakery.example.com¦30¦10,000.00¦0.00
10034¦Copperdale Gardens Ltd¦GB674572338¦120 Orchard Way¦Gate B¦Bangor¦IP17 5FD¦GB¦info@copperdale-gardens.example.com¦10¦2,000.00¦2044.10
10037¦Wexcombe Freight LLP¦GB123784110¦97 Station Road¦¦Stirling¦NR19 6DE¦IE¦info@wexcombe-freight.example.com¦30¦26,000.00¦35.75
10040¦Millrace Systems¦GB810568329¦86 Beacon Road¦¦Exeter¦EX3 4JD¦GB¦office@millrace-systems.example.com¦14¦11,000.00¦0.00`,
  },
  {
    id: 'en-07',
    group: 'english',
    name: 'deals',
    type: 'sale',
    columns: [
      'Deal ID',
      'Deal title',
      'Value',
      'Stage',
      'Probability',
      'Contact person',
      'Organization',
      'Expected close date',
      'Source',
      'Owner',
      'Deal created',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'money', format: { decimal: '.', thousands: ',', currency: '$' }, field: 'amount' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'date', format: { date: 'MM/dd/yyyy' }, field: 'close_date' },
      { kind: 'choice', field: 'source' },
      { kind: 'email', field: 'owner' },
      {
        kind: 'dateTime',
        format: { date: 'yyyy-MM-dd HH:mm:ss' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `5301¦Label printers¦$21,050.00¦New¦10¦Emrys Orchardson¦Eastmere Textiles¦06/12/2026¦Website¦nerys@example.com¦2024-01-18 08:42:38
5304¦Delivery vans, phase one¦$25,500.50¦Won¦10¦Nerys Yarrowby¦Pinfold Gardens¦12/22/2026¦Referral¦nerys@example.com¦2025-04-15 15:51:40
5307¦Paint and signs¦$33,800.95¦Proposal¦90¦Kerensa Northgale¦Underhill Bakery¦09/12/2025¦Trade fair¦wendell@example.com¦2024-08-10 12:33:16
5308¦Spare parts 2025¦$5,800.50¦Proposal¦75¦Dalia Mossgrave¦Ironwick Gardens LLP¦09/05/2025¦Referral¦wendell@example.com¦2025-08-27 16:20:37
5312¦Heating controls¦$39,000.50¦Won¦50¦Honor Emberley¦Kestrelway Textiles LLP¦02/10/2025¦Referral¦nerys@example.com¦2024-04-19 11:34:19
5314¦Coffee corner¦$31,000.95¦Qualified¦10¦Briony Inkpenny¦Tidewell Bakery¦03/02/2026¦Referral¦honor@example.com¦2024-02-01 14:07:48
5318¦Loading dock¦$36,650.50¦Proposal¦90¦Hester Vexley¦Windlass Bakery LLP¦06/06/2026¦Phone call¦honor@example.com¦2025-06-03 18:41:38
5322¦Office refit¦$42,050.95¦Qualified¦25¦Jarvis Foxcroft-Hale¦Thornvale Bakery¦06/25/2026¦Trade fair¦caspian@example.com¦2025-12-05 08:24:25
5326¦Fence and gates¦$37,650.95¦Lost¦90¦Lavinia Kettlebrook¦Larkfield Builders¦01/09/2026¦Phone call¦honor@example.com¦2024-12-26 17:09:05
5328¦Forklift lease¦$10,200.00¦Proposal¦25¦Tamsin Pennyfold¦Hartbeck Supplies¦10/14/2026¦Trade fair¦wendell@example.com¦2025-06-25 14:20:11
5329¦Pallet racks¦$33,100.95¦New¦25¦Garrick Ivorstone¦Pebblebrook Supplies Ltd¦01/07/2026¦Referral¦nerys@example.com¦2025-12-23 18:40:37
5331¦Cold room repair¦$44,350.00¦Qualified¦10¦Adela Gorsedown¦Vantry Foods Ltd¦07/18/2026¦Website¦nerys@example.com¦2025-09-12 16:07:06
5332¦Packaging trial¦$17,900.00¦Qualified¦50¦Xanthe Amberstone¦Nethergate Gardens¦11/14/2026¦Referral¦honor@example.com¦2024-02-07 10:18:30
5333¦Garden furniture¦$19,300.50¦Proposal¦75¦Milo Hollowell¦Saltmarsh Builders LLP¦08/19/2025¦Website¦wendell@example.com¦2025-09-25 18:37:51
5337¦Reception desk¦$8,950.50¦Won¦25¦Yorick Silverdene¦Ashlock Gardens¦01/10/2026¦Website¦wendell@example.com¦2024-02-02 14:47:35
5340¦Safety inspection¦$26,600.50¦Qualified¦50¦Ivo Thistlewick¦Stonecrop Gardens LLP¦05/07/2025¦Website¦nerys@example.com¦2025-09-16 14:14:48
5343¦Warehouse scanners¦$28,100.95¦Won¦50¦Jorun Plumtrey¦Brackenby Bakery¦07/19/2026¦Website¦honor@example.com¦2025-06-02 11:56:14
5346¦Uniforms for spring¦$6,600.50¦Proposal¦50¦Quill Ashcombe¦Maplecross Freight¦10/08/2025¦Trade fair¦caspian@example.com¦2024-01-15 18:10:37
5350¦Exhibition stand¦$27,850.95¦New¦50¦Bram Knapweed¦Ollerton Builders¦06/07/2025¦Trade fair¦honor@example.com¦2025-12-22 14:24:22
5352¦Meeting room screens¦$44,950.50¦New¦75¦Kester Jessamer¦Lowfen Freight Ltd¦09/14/2025¦Referral¦nerys@example.com¦2025-11-08 18:18:43
5353¦Website relaunch¦$1,750.95¦New¦25¦Rosalind Oakhanger¦Bellwether Freight LLP¦03/28/2026¦Website¦wendell@example.com¦2025-06-06 12:51:29
5357¦Training for twelve¦$10,000.00¦Lost¦50¦Zelda Coldwater¦Fernholt Systems¦07/05/2026¦Referral¦caspian@example.com¦2024-09-25 10:33:35
5361¦Roof survey¦$14,250.50¦Lost¦90¦Maren Driftmere¦Yarrowfield Gardens¦08/01/2026¦Website¦caspian@example.com¦2025-09-14 15:46:26
5363¦Extra storage¦$8,750.50¦Won¦50¦Isolde Copperthorne¦Quillgate Textiles¦06/03/2026¦Website¦caspian@example.com¦2025-06-18 13:51:53
5366¦Archive move¦$23,150.95¦Won¦75¦Caspian Hazelbeck¦Juniper Printing¦11/09/2026¦Phone call¦nerys@example.com¦2025-07-11 08:20:47
5368¦Yearly service agreement¦$31,850.50¦Qualified¦10¦Osric Nettleby¦Oxmoor Joinery Ltd¦02/19/2026¦Trade fair¦caspian@example.com¦2024-01-17 11:37:26
5370¦New shelving¦$37,450.95¦Won¦90¦Flora Quarrington¦Copperdale Bakery Ltd¦09/11/2025¦Phone call¦wendell@example.com¦2024-07-10 17:16:18
5372¦Workshop lighting¦$8,550.95¦Qualified¦90¦Corin Brindlewood¦Wexcombe Printing¦04/17/2025¦Website¦wendell@example.com¦2025-04-24 17:32:09
5376¦Kitchen upgrade¦$1,300.50¦New¦75¦Verity Elderfen¦Millrace Textiles¦09/12/2026¦Referral¦nerys@example.com¦2025-03-20 08:50:15
5378¦Window cleaning¦$35,700.00¦New¦10¦Gideon Dunmarsh¦Ravensby Builders Limited¦06/12/2025¦Website¦honor@example.com¦2024-12-08 08:19:05`,
  },
  {
    id: 'en-08',
    group: 'english',
    name: 'Sales 2025',
    type: 'sale',
    columns: ['Deal', 'Customer', 'Amount', 'Closed', 'Paid?', 'Salesperson', 'Comment'],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', field: 'amount', note: 'every comma could be the decimal sign' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy', dateAlternatives: ['dd/MM/yyyy', 'MM/dd/yyyy'] },
        field: 'close_date',
      },
      {
        kind: 'boolean',
        format: { trueValues: ['yes'], falseValues: ['no'] },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'text', field: null, note: 'users without e-mail addresses' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Packaging trial¦Juniper Bakery LLP¦1,200¦03/06/2025¦Yes¦Honor¦Interested in the yearly agreement
Kitchen upgrade¦Tidewell Printing LLP¦850¦07/05/2025¦Yes¦Milo¦Moved to a bigger office
Safety inspection¦Nethergate Freight¦2,350¦04/05/2025¦Yes¦Petra¦Prefers a call in the morning
Spare parts 2025¦Millrace Foods Limited¦14,500¦08/05/2025¦No¦Honor¦Asked for references
Label printers¦Eastmere Foods Ltd¦975¦11/07/2025¦Yes¦Silas¦Has used us before
Exhibition stand¦Brackenby Freight¦3,100¦01/09/2025¦Yes¦Milo¦Met at the autumn fair
Window cleaning¦Ironwick Builders Limited¦640¦12/04/2025¦No¦Honor¦
Uniforms for spring¦Fernholt Gardens¦1,850¦07/02/2025¦Yes¦Milo¦Likes short messages
Heating controls¦Thornvale Gardens Ltd¦22,000¦10/08/2025¦Yes¦Petra¦
Archive move¦Wexcombe Textiles¦4,400¦11/04/2025¦Yes¦Honor¦Send the brochure again
New shelving¦Lowfen Supplies Limited¦760¦05/02/2025¦No¦Silas¦Back from leave next month
Forklift lease¦Larkfield Supplies¦5,250¦08/10/2025¦Yes¦Milo¦Needs an answer this week`,
  },
  {
    id: 'en-09',
    group: 'english',
    name: 'opportunities',
    type: 'sale',
    columns: [
      'Opportunity Name',
      'Account Name',
      'Amount',
      'Currency',
      'Stage',
      'Probability (%)',
      'Close Date',
      'Lead Source',
      'Opportunity Owner',
      'Next Step',
      'Description',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'number', format: { decimal: '.' }, field: 'amount' },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'date', format: { date: 'yyyy-MM-dd' }, field: 'close_date' },
      { kind: 'choice', field: 'source' },
      { kind: 'choice', field: null, note: 'users without e-mail addresses' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'longText', field: 'note' },
    ],
    rows: `Safety inspection¦Fernholt Printing LLP¦82000.25¦CAD¦Lost¦0¦2026-08-07¦Website¦Petra Loxbury¦Agree on the date¦A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. Their finance department wants one invoice a month with the reference number of every order on its own line. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies.
Coffee corner¦Underhill Joinery LLP¦62800.00¦USD¦Proposal¦60¦2025-08-24¦Website¦Milo Emberley¦Check the drawings¦They have three sites today and expect to open another one, so the volume may grow during the second half of the year. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer.
Spare parts 2025¦Saltmarsh Gardens LLP¦16400.25¦CAD¦New¦40¦2026-02-28¦Referral¦Honor Vexley¦Call back¦
Packaging trial¦Ravensby Freight¦78900.00¦USD¦Proposal¦100¦2025-10-26¦Referral¦Milo Emberley¦Meet on site¦Wants a new price list
Reception desk¦Ollerton Printing Limited¦4400.50¦USD¦New¦0¦2026-02-20¦Website¦Honor Vexley¦Wait for the board¦
Workshop lighting¦Yarrowfield Systems Limited¦54300.25¦EUR¦New¦40¦2025-10-03¦Referral¦Honor Vexley¦Ask for the budget¦They have three sites today and expect to open another one, so the volume may grow during the second half of the year. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer.
Loading dock¦Nethergate Bakery Limited¦33300.25¦USD¦Won¦100¦2026-08-15¦¦Milo Emberley¦Send the offer¦They have three sites today and expect to open another one, so the volume may grow during the second half of the year. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer.
Fence and gates¦Juniper Builders LLP¦68000.25¦USD¦Proposal¦20¦2026-08-10¦Website¦Milo Emberley¦Book a visit¦Likes short messages
Yearly service agreement¦Thornvale Gardens Ltd¦3400.50¦EUR¦Proposal¦0¦2026-11-20¦Trade fair¦Petra Loxbury¦¦Asked for references
Garden furniture¦Vantry Gardens Limited¦10900.00¦USD¦Proposal¦40¦2026-02-24¦Trade fair¦Honor Vexley¦Book a visit¦
Training for twelve¦Quillgate Printing Ltd¦63000.50¦CAD¦Lost¦40¦2026-03-03¦Website¦Honor Vexley¦Ask for the budget¦We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer. A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. They have three sites today and expect to open another one, so the volume may grow during the second half of the year.
Cold room repair¦Larkfield Bakery¦34200.50¦USD¦New¦100¦2026-07-26¦Referral¦Honor Vexley¦Meet on site¦Send the brochure again
Heating controls¦Pinfold Builders¦9300.25¦USD¦New¦0¦2025-02-20¦Website¦Honor Vexley¦Wait for the board¦Interested in the yearly agreement
Meeting room screens¦Maplecross Systems LLP¦45600.00¦EUR¦Won¦60¦2025-07-21¦Trade fair¦Milo Emberley¦Agree on the date¦The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. They have three sites today and expect to open another one, so the volume may grow during the second half of the year. A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers.
Office refit¦Pebblebrook Freight¦84400.50¦EUR¦Qualified¦0¦2026-10-16¦¦Milo Emberley¦Send the offer¦We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer. Their finance department wants one invoice a month with the reference number of every order on its own line. They have three sites today and expect to open another one, so the volume may grow during the second half of the year.
Archive move¦Copperdale Bakery Limited¦69300.50¦USD¦Lost¦0¦2025-04-20¦Website¦Honor Vexley¦Call back¦The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. Their finance department wants one invoice a month with the reference number of every order on its own line. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer.
Forklift lease¦Bellwether Builders¦19400.25¦EUR¦Lost¦40¦2025-06-10¦Website¦Petra Loxbury¦Check the drawings¦A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer.
Website relaunch¦Lowfen Textiles¦53700.00¦USD¦Won¦60¦2026-11-24¦Website¦Milo Emberley¦Book a visit¦
Window cleaning¦Tidewell Textiles¦39300.25¦USD¦Lost¦0¦2026-08-24¦Trade fair¦Honor Vexley¦Agree on the date¦A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. Their finance department wants one invoice a month with the reference number of every order on its own line. They have three sites today and expect to open another one, so the volume may grow during the second half of the year.
Label printers¦Ashlock Builders¦20700.50¦CAD¦Qualified¦60¦2026-01-17¦Trade fair¦Honor Vexley¦Ask for the budget¦A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. They have three sites today and expect to open another one, so the volume may grow during the second half of the year. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer.
Delivery vans, phase one¦Stonecrop Bakery¦32500.00¦EUR¦Qualified¦100¦2026-01-02¦Referral¦Petra Loxbury¦Check the drawings¦Back from leave next month
Uniforms for spring¦Hartbeck Supplies Limited¦82600.00¦USD¦Lost¦20¦2026-08-26¦Trade fair¦Honor Vexley¦Meet on site¦Back from leave next month
New shelving¦Millrace Joinery Limited¦8000.50¦CAD¦Qualified¦60¦2026-04-11¦Trade fair¦Milo Emberley¦Wait for the board¦
Roof survey¦Kestrelway Freight LLP¦61300.25¦USD¦Won¦0¦2025-08-26¦Website¦Milo Emberley¦Send the offer¦
Warehouse scanners¦Windlass Printing LLP¦16300.25¦EUR¦Won¦40¦2025-07-20¦Referral¦Petra Loxbury¦Call back¦We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer. A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies.`,
  },
  {
    id: 'en-10',
    group: 'english',
    name: 'Products',
    type: null,
    columns: [
      'SKU',
      'Product',
      'Category',
      'Unit price',
      'In stock',
      'Weight (kg)',
      'Active',
      'Barcode',
      'Added',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'choice', field: null, note: 'the table has no type' },
      {
        kind: 'money',
        format: { decimal: '.', currency: 'EUR' },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      {
        kind: 'boolean',
        format: { trueValues: ['true'], falseValues: ['false'] },
        field: null,
        note: 'the table has no type',
      },
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'd-MMM-yyyy' }, field: null, note: 'the table has no type' },
    ],
    rows: `PRE-4359¦Waste bin¦Furniture¦€ 39.50¦60¦28.6¦false¦7380824658768¦21-Mar-2023
ETR-2160¦Label roll¦Office¦€ 6.50¦4¦5.9¦true¦7379736729613¦1-Feb-2024
PDD-7881¦Folding table¦Workshop¦€ 207.95¦35¦26.3¦true¦7391457848274¦18-Jun-2023
CFB-4924¦Coat rack¦Storage¦€ 230.25¦35¦14.4¦true¦7350071039809¦5-Jun-2024
FBL-7181¦Paper tray¦Office¦€ 88.25¦35¦22.6¦true¦7330816002478¦16-Feb-2022
MNG-6427¦Packing tape¦Furniture¦€ 196.50¦12¦22.2¦true¦7362680511766¦24-Jun-2025
RES-4339¦Hand truck¦Furniture¦€ 71.95¦12¦14.4¦true¦7320621098564¦11-Nov-2025
NEA-9807¦Wall clock¦Workshop¦€ 117.50¦35¦3.1¦true¦7392886737939¦11-Nov-2025
FMA-8636¦Work gloves¦Office¦€ 248.50¦35¦28.8¦false¦7325712646347¦25-Jul-2023
BLP-7395¦Step ladder¦Furniture¦€ 240.25¦18¦13.1¦true¦7350962063878¦17-Apr-2025
GFA-7595¦Door mat¦Storage¦€ 3.95¦4¦18.5¦true¦7395805366904¦14-Jun-2025
LKN-4366¦First aid kit¦Furniture¦€ 247.50¦35¦17.1¦false¦7392209226111¦3-Jan-2024
SCG-5346¦Floor lamp¦Workshop¦€ 279.50¦18¦15.0¦false¦7347971532000¦17-Mar-2024
GBE-4012¦Notice board¦Office¦€ 242.25¦12¦11.2¦true¦7337036552365¦14-Aug-2023
CBS-8294¦Storage bin¦Workshop¦€ 201.50¦35¦8.2¦true¦7361712815266¦27-Mar-2024
SBR-1341¦Desk lamp¦Workshop¦€ 159.50¦35¦18.8¦true¦7311936353178¦19-Sep-2024
GNT-6388¦Drawer unit¦Furniture¦€ 275.95¦7¦0.3¦true¦7386467970715¦22-Jan-2024
DCL-3574¦Parcel scale¦Workshop¦€ 124.95¦0¦4.8¦true¦7356133173705¦1-Jun-2022
NFG-9654¦Key cabinet¦Storage¦€ 64.25¦18¦22.5¦true¦7358996182818¦5-Jun-2022
KPN-1439¦Steel bracket¦Storage¦€ 221.50¦35¦26.1¦true¦7332384637335¦20-Oct-2023
SGN-2112¦Bench seat¦Storage¦€ 76.25¦18¦11.7¦true¦7343759521004¦23-Apr-2023
NDN-4604¦Oak shelf¦Workshop¦€ 166.25¦4¦17.1¦true¦7335748489599¦1-Apr-2023
ARN-1853¦Cable drum¦Storage¦€ 63.95¦0¦10.7¦true¦7385836811889¦4-Oct-2022
BAM-6340¦Pen holder¦Storage¦€ 226.50¦7¦14.6¦true¦7356652012934¦6-Jun-2025
EKM-3195¦Tool box¦Office¦€ 129.95¦0¦1.6¦true¦7328897007519¦24-Aug-2022`,
  },
  {
    id: 'en-11',
    group: 'english',
    name: 'Bookings',
    type: null,
    columns: [
      'Booking ref',
      'Guest',
      'Email',
      'Phone',
      'Arrival',
      'Nights',
      'Room',
      'Total',
      'Booked at',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'email', field: null, note: 'the table has no type' },
      { kind: 'phone', field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'd MMM yyyy' }, field: null, note: 'the table has no type' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'money', format: { decimal: '.' }, field: null, note: 'the table has no type' },
      {
        kind: 'dateTime',
        format: { date: 'MM/dd/yyyy h:mm a' },
        field: null,
        note: 'the table has no type',
      },
    ],
    rows: `B6AEQU¦Ivo Nettleby¦inettleby@example.com¦¦14 Dec 2025¦3¦Garden room¦€477.00¦02/10/2025 11:09 AM
B593EG¦Hester Junipeck¦hjunipeck@example.com¦+44 20 7946 0733¦20 Jan 2025¦1¦Attic¦€631.50¦07/21/2025 9:29 AM
B3F2Q3¦Lavinia Dunmarsh¦ldunmarsh@example.com¦+44 20 7946 0672¦5 Sep 2025¦5¦Lake view¦€751.00¦08/02/2025 2:05 PM
B4P3L5¦Dalia Hollowell¦dhollowell@example.com¦+44 20 7946 0323¦1 Jun 2025¦3¦Courtyard¦€505.50¦02/11/2025 4:59 PM
B3WMRR¦Wendell Amberstone¦wamberstone@example.com¦+44 20 7946 0707¦5 Jul 2025¦2¦Attic¦€531.00¦06/05/2025 10:11 AM
B4ULJX¦Alaric Elderfen¦aelderfen@example.com¦+44 20 7946 0200¦19 Oct 2025¦3¦Lake view¦€255.00¦10/25/2025 9:36 AM
B9XH5S¦Kester Plumtrey¦kplumtrey@example.com¦+44 20 7946 0724¦9 May 2025¦5¦Garden room¦£571.00¦07/28/2025 4:11 PM
B8CUK4¦Delphine Farthingale¦dfarthingale@example.com¦+44 20 7946 0259¦18 Nov 2025¦5¦Attic¦€471.00¦11/27/2025 11:15 AM
B7D7SN¦Garrick Silverdene¦gsilverdene@example.com¦+44 20 7946 0138¦5 Aug 2025¦3¦Lake view¦£842.50¦06/23/2025 2:54 PM
B4599L¦Gideon Ashcombe¦gashcombe@example.com¦+44 20 7946 0611¦15 May 2025¦2¦Courtyard¦£679.50¦10/20/2025 6:49 PM
B57ZA2¦Caspian Underbarrow¦cunderbarrow@example.com¦+44 20 7946 0386¦1 Oct 2025¦2¦Attic¦€768.50¦11/18/2025 10:43 AM
B4L7MV¦Corin Orchardson¦corchardson@example.com¦+44 20 7946 0689¦14 Aug 2025¦5¦Lake view¦£733.50¦11/18/2025 5:54 PM
B7WBFP¦Leopold Gorsedown¦lgorsedown@example.com¦+44 20 7946 0197¦1 Apr 2025¦7¦Garden room¦£355.50¦06/08/2025 10:45 AM
B9QTGP¦Maren Thistlewick¦mthistlewick@example.com¦+44 20 7946 0921¦16 Aug 2025¦7¦Attic¦€515.50¦04/04/2025 12:58 PM`,
  },
  {
    id: 'en-12',
    group: 'english',
    name: 'subscribers',
    type: 'person',
    columns: [
      'Email Address',
      'First Name',
      'Last Name',
      'Phone Number',
      'Street Address',
      'City',
      'ZIP',
      'Country',
      'Language',
      'Subscribed',
      'Interests',
      'Signup date',
    ],
    expect: [
      { kind: 'email', field: 'email' },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'phone', field: 'phone', note: 'one cell in 26 holds no number' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'city' },
      { kind: 'identifier', format: { decimal: '.' }, field: 'postal_code' },
      { kind: 'choice', field: 'country' },
      { kind: 'choice', field: 'language' },
      {
        kind: 'boolean',
        format: { trueValues: ['true'], falseValues: ['false'] },
        field: 'newsletter',
      },
      {
        kind: 'multiChoice',
        format: { separator: ',' },
        field: null,
        note: 'the type has no such field',
      },
      {
        kind: 'date',
        format: { date: 'MMM d, yyyy' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `hester.amberstone@example.com¦Hester¦¦802-555-0172¦1326 Canal Road¦Portland¦73674¦US¦fr¦true¦Events, Offers, News¦May 28, 2022
lavinia.foxcroft-hale@example.com¦Lavinia¦Foxcroft-Hale¦802-555-0124¦1450 Union Street¦Concord¦75396¦US¦en¦true¦Offers¦Mar 13, 2024
osric.hollowell@example.com¦Osric¦Hollowell¦508-555-0174¦1063 Maple Avenue¦Quincy¦24353¦US¦en¦false¦News, Offers¦Feb 12, 2025
gideon.kettlebrook@example.com¦Gideon¦Kettlebrook¦617-555-0161¦599 Maple Avenue¦Lowell¦40436¦US¦en¦true¦Offers, News¦Oct 15, 2022
isolde.orchardson@example.com¦Isolde¦Orchardson¦508-555-0112¦1730 Union Street¦Burlington¦65873¦US¦fr¦false¦Events, News¦Jun 16, 2024
maren.coldwater@example.com¦Maren¦Coldwater¦802-555-0138¦391 Lakeview Drive¦Bangor¦13597¦US¦fr¦false¦News¦Jul 19, 2025
rosalind.quarrington@example.com¦¦Quarrington¦508-555-0152¦763 Union Street¦Worcester¦37902¦US¦en¦true¦Events, Offers¦Jun 25, 2022
ulric.pennyfold@example.com¦Ulric¦Pennyfold¦n/a¦662 Canal Road¦Springfield¦33035¦US¦fr¦false¦Offers, Events, News¦Apr 15, 2025
adela.junipeck@example.com¦Adela¦Junipeck¦508-555-0154¦632 Canal Road¦Newport¦26826¦US¦en¦false¦News, Offers¦Aug 2, 2024
ivo.ashcombe@example.com¦Ivo¦Ashcombe¦603-555-0126¦459 Maple Avenue¦Hartford¦72380¦US¦fr¦true¦Events, Offers¦Mar 13, 2023
tamsin.hazelbeck@example.com¦Tamsin¦Hazelbeck¦802-555-0186¦2163 Lakeview Drive¦Nashua¦10435¦US¦fr¦true¦News¦May 13, 2023
nolan.oakhanger@example.com¦Nolan¦Oakhanger¦603-555-0134¦351 Prospect Street¦Salem¦48059¦US¦en¦false¦Events, Offers, News¦Oct 17, 2024
wendell.ivorstone@example.com¦Wendell¦Ivorstone¦617-555-0157¦2273 Canal Road¦Quincy¦29310¦US¦en¦false¦Events¦Jun 7, 2024
alaric.silverdene@example.com¦Alaric¦Silverdene¦860-555-0146¦432 Prospect Street¦Lowell¦71990¦US¦fr¦true¦News¦Apr 3, 2024
briony.thistlewick@example.com¦Briony¦Thistlewick¦508-555-0163¦1375 Maple Avenue¦Burlington¦42100¦CA¦en¦true¦Offers, News¦Apr 18, 2023
emrys.mirefield@example.com¦¦Mirefield¦603-555-0112¦546 Maple Avenue¦Salem¦67344¦CA¦fr¦true¦News¦Jan 1, 2025
xanthe.dunmarsh@example.com¦Xanthe¦Dunmarsh¦603-555-0191¦403 Canal Road¦Newport¦60216¦US¦en¦true¦Offers, Events¦Nov 21, 2025
garrick.loxbury@example.com¦¦Loxbury¦802-555-0143¦621 Second Street¦Bangor¦40137¦US¦en¦true¦Events¦Aug 5, 2023
flora.farthingale@example.com¦Flora¦Farthingale¦603-555-0122¦1931 Lakeview Drive¦Springfield¦23315¦US¦en¦true¦News, Offers¦Feb 5, 2023
yorick.mossgrave@example.com¦Yorick¦Mossgrave¦207-555-0163¦1865 Prospect Street¦Concord¦95390¦US¦en¦false¦Events, News, Offers¦Feb 5, 2024
kerensa.brackenridge@example.com¦Kerensa¦Brackenridge¦860-555-0114¦810 Canal Road¦Portland¦40243¦US¦en¦true¦Events, News¦Nov 25, 2024
silas.plumtrey@example.com¦Silas¦¦508-555-0197¦833 Union Street¦Hartford¦82655¦US¦fr¦true¦News, Offers¦Feb 3, 2025
honor.brindlewood@example.com¦Honor¦Brindlewood¦508-555-0156¦925 Union Street¦Worcester¦44842¦US¦fr¦true¦Events, News, Offers¦Jun 21, 2024
corin.jessamer@example.com¦Corin¦Jessamer¦617-555-0185¦774 Prospect Street¦Nashua¦63365¦CA¦en¦true¦Offers, Events, News¦Nov 23, 2024
leopold.yarrowby@example.com¦Leopold¦Yarrowby¦802-555-0135¦2325 Prospect Street¦Lowell¦72780¦CA¦en¦false¦News¦Mar 8, 2024
zelda.underbarrow@example.com¦Zelda¦Underbarrow¦802-555-0179¦2090 Union Street¦Concord¦60909¦US¦en¦true¦News, Offers¦Oct 14, 2025`,
  },
  {
    id: 'en-13',
    group: 'english',
    name: 'Accounts',
    type: 'organisation',
    columns: [
      'Account Name',
      'Parent Account',
      'Billing Street',
      'Billing City',
      'Billing State',
      'Billing Zip',
      'Billing Country',
      'Phone',
      'Fax',
      'Website',
      'Number of Employees',
      'Annual Revenue',
      'Account Owner',
      'Type',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'identifier', field: 'postal_code', note: 'a leading zero: a code, not a number' },
      { kind: 'choice', field: 'country' },
      { kind: 'phone', field: 'phone' },
      { kind: 'empty', field: null, note: 'the type has no such field' },
      { kind: 'url', field: 'website' },
      {
        kind: 'identifier',
        format: { decimal: '.' },
        field: 'employees',
        note: 'whole numbers, all different',
      },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',', currency: 'USD' },
        field: 'turnover',
      },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: null, note: 'the type has no such field' },
    ],
    rows: `Saltmarsh Joinery Limited¦¦1060 Maple Avenue¦Portland¦NH¦06495¦United States¦(207) 555-0181¦¦www.saltmarsh-joinery.example.com¦12¦USD 45,437,000¦Petra Loxbury¦Customer
Yarrowfield Foods Ltd¦¦855 Union Street¦Lowell¦ME¦03920¦United States¦(860) 555-0124¦¦www.yarrowfield-foods.example.com¦48¦USD 43,587,000¦Silas Greywell¦Prospect
Fernholt Builders LLP¦Oxmoor Group¦834 Union Street¦Springfield¦CT¦02369¦United States¦(860) 555-0193¦¦www.fernholt-builders.example.com¦130¦USD 31,321,000¦Milo Emberley¦Partner
Oxmoor Gardens LLP¦¦1236 Union Street¦Nashua¦RI¦03760¦United States¦(207) 555-0187¦¦www.oxmoor-gardens.example.com¦7¦USD 1,936,000¦Honor Vexley¦Customer
Millrace Gardens LLP¦¦315 Prospect Street¦Newport¦MA¦06569¦United States¦(207) 555-0106¦¦www.millrace-gardens.example.com¦320¦USD 29,678,000¦Honor Vexley¦Customer
Nethergate Textiles Ltd¦¦161 Second Street¦Burlington¦VT¦01292¦United States¦(802) 555-0166¦¦www.nethergate-textiles.example.com¦25¦USD 7,920,000¦Petra Loxbury¦Prospect
Bellwether Supplies¦Fernholt Holding¦1876 Canal Road¦Bangor¦NH¦07588¦United States¦(860) 555-0113¦¦www.bellwether-supplies.example.com¦64¦USD 17,828,000¦Milo Emberley¦Partner
Pinfold Systems Ltd¦¦893 Canal Road¦Concord¦VT¦07255¦United States¦(603) 555-0159¦¦www.pinfold-systems.example.com¦9¦USD 14,093,000¦Silas Greywell¦Customer
Lowfen Builders LLP¦¦1881 Canal Road¦Salem¦CT¦06079¦United States¦(617) 555-0116¦¦www.lowfen-builders.example.com¦210¦USD 31,141,000¦Milo Emberley¦Customer
Stonecrop Gardens¦Vantry Group¦1102 Prospect Street¦Worcester¦MA¦07339¦United States¦(617) 555-0120¦¦www.stonecrop-gardens.example.com¦33¦USD 6,829,000¦Honor Vexley¦Prospect
Underhill Systems¦¦1779 Maple Avenue¦Quincy¦RI¦04127¦United States¦(207) 555-0119¦¦www.underhill-systems.example.com¦85¦USD 44,319,000¦Petra Loxbury¦Partner
Thornvale Gardens¦¦621 Second Street¦Hartford¦ME¦01105¦United States¦(207) 555-0119¦¦www.thornvale-gardens.example.com¦1500¦USD 26,429,000¦Silas Greywell¦Customer`,
  },
  {
    id: 'en-14',
    group: 'english',
    name: 'Suppliers',
    type: 'organisation',
    columns: [
      'Supplier',
      'Contact',
      'Telephone',
      'Mail',
      'Web',
      'Company reg. no.',
      'Delivers',
      'Supplier since',
      'Last order',
      'Remarks',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'url', field: 'website' },
      { kind: 'identifier', field: 'number' },
      { kind: 'text', field: null, note: 'the person would have to ask' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yy' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'longText', field: 'note' },
    ],
    rows: `Eastmere Joinery¦Maren Plumtrey¦0113 496 0723¦office@eastmere-joinery.example.com¦http://www.eastmere-joinery.example.com/¦60-6542907¦Paint¦2011¦15/06/25¦Speaks to the board in June
Tidewell Freight¦Adela Ashcombe¦0113 496 0139¦info@tidewell-freight.example.com¦¦44-7644363¦Timber¦2020¦04/11/25¦Wants a new price list⏎Met at the autumn fair
Ollerton Textiles¦Wendell Kettlebrook¦0113 496 0870¦info@ollerton-textiles.example.com¦http://www.ollerton-textiles.example.com/¦68-2963505¦Work clothes¦2018¦03/02/25¦Send the brochure again
Maplecross Foods¦Verity Ravenhurst¦0113 496 0726¦info@maplecross-foods.example.com¦http://www.maplecross-foods.example.com/¦90-3173333¦Screws and bolts¦2018¦06/03/25¦Needs an answer this week
Pinfold Builders¦Nerys Dunmarsh¦0113 496 0814¦office@pinfold-builders.example.com¦http://www.pinfold-builders.example.com/¦94-6610740¦Cleaning¦2023¦15/03/25¦Met at the autumn fair⏎Back from leave next month
Oxmoor Printing¦Hester Thistlewick¦0113 496 0646¦office@oxmoor-printing.example.com¦http://www.oxmoor-printing.example.com/¦51-3881756¦Cardboard boxes¦2014¦23/05/25¦Wants a new price list
Nethergate Supplies LLP¦Flora Silverdene¦0113 496 0388¦office@nethergate-supplies.example.com¦http://www.nethergate-supplies.example.com/¦49-2266751¦Screws and bolts¦2021¦27/10/25¦Moved to a bigger office
Copperdale Foods Limited¦Lavinia Gorsedown¦0113 496 0213¦office@copperdale-foods.example.com¦http://www.copperdale-foods.example.com/¦83-4105168¦Timber¦2020¦16/04/24¦Has used us before⏎Needs an answer this week
Lowfen Supplies Limited¦Bram Quarrington¦0113 496 0651¦info@lowfen-supplies.example.com¦¦47-9765426¦Cardboard boxes¦2020¦06/12/25¦Wants a new price list
Windlass Joinery¦Kerensa Nettleby¦0113 496 0166¦info@windlass-joinery.example.com¦http://www.windlass-joinery.example.com/¦28-3300898¦Work clothes¦2020¦27/03/25¦Wants a new price list
Wexcombe Joinery¦Garrick Pennyfold¦0113 496 0638¦accounts@wexcombe-joinery.example.com¦¦65-6632733¦Cleaning¦2018¦03/01/24¦Prefers a call in the morning⏎Asked for references
Saltmarsh Freight LLP¦Jorun Vexley¦0113 496 0513¦accounts@saltmarsh-freight.example.com¦¦21-2432023¦Paint¦2021¦19/12/25¦`,
  },
];
