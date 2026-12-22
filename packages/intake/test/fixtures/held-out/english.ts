// The held-out tables with English headers: whoever builds detection or matching does not read them.
import type { FixtureTable } from '../types.ts';

export const ENGLISH_HELD_OUT: FixtureTable[] = [
  {
    id: 'en-15',
    group: 'english',
    name: 'Contact list',
    type: 'person',
    columns: ['Name', 'Job', 'Phone', 'Email', 'Address', 'Birthday', 'Notes'],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: 'job_title' },
      { kind: 'phone', field: 'phone' },
      { kind: 'email', field: 'email' },
      { kind: 'text', field: null, note: 'a whole address in one column' },
      { kind: 'date', format: { date: 'dd-MM-yyyy' }, field: 'birthday' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Edric Thistlewick¦Head of finance¦¦edric.thistlewick@example.com¦100 Orchard Way, Durham CA3 5HA¦21-03-1982¦
Nolan Larkmoor¦Marketing assistant¦207-555-0173¦nolan.larkmoor@example.com¦10 Orchard Way, Stirling TR18 8HJ¦28-06-1955¦
Ivo Knapweed¦Designer¦508-555-0176¦ivo.knapweed@example.com¦7 Tanner Street, Durham PR1 1JB¦25-03-1987¦Asked for references
Fenna Inkpenny¦Receptionist¦860-555-0168¦fenna.inkpenny@example.com¦43 Foundry Row, Norwich LS17 8EB¦25-02-1966¦
Silas Jessamer¦IT support¦860-555-0143¦silas.jessamer@example.com¦49 Station Road, Truro TR8 6GJ¦23-11-1966¦
Jarvis Driftmere¦Project coordinator¦603-555-0177¦jarvis.driftmere@example.com¦52 Quarry Street, Hereford IP12 4BB¦25-12-1997¦
Quill Hazelbeck¦Sales manager¦617-555-0143¦quill.hazelbeck@example.com¦41 Chapel Hill, Exeter LS8 9AJ¦21-05-1994¦Wants a new price list
Yorick Vexley¦Purchasing manager¦860-555-0186¦yorick.vexley@example.com¦17 Beacon Road, Leeds PR19 8EF¦08-02-1966¦Needs an answer this week
Kerensa Farthingale¦Warehouse lead¦508-555-0106¦kerensa.farthingale@example.com¦110 Canal Walk, Lincoln LS6 5EG¦08-07-1963¦Likes short messages
Xanthe Plumtrey¦Site engineer¦860-555-0147¦xanthe.plumtrey@example.com¦11 Beacon Road, Exeter PR10 5FH¦17-04-1955¦Has used us before
Hester Kettlebrook¦Buyer¦617-555-0166¦hester.kettlebrook@example.com¦17 Mill Lane, Preston EX8 3FG¦02-08-1993¦Back from leave next month
Petra Ashcombe¦Office manager¦617-555-0122¦petra.ashcombe@example.com¦18 Canal Walk, Norwich NR12 1FF¦13-01-1997¦`,
  },
  {
    id: 'en-16',
    group: 'english',
    name: 'leads',
    type: 'person',
    columns: [
      'Lead ID',
      'First Name',
      'Surname',
      'Work Email',
      'Cell Phone',
      'Company',
      'Title',
      'Status',
      'Lead Source',
      'Score',
      'Submitted',
      'Notes',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'choice', field: 'status' },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'dateTime',
        format: { date: "yyyy-MM-dd'T'HH:mm:ss" },
        field: null,
        note: 'the field is not writable',
      },
      { kind: 'longText', field: 'note' },
    ],
    rows: `LD-0093¦Zelda¦Copperthorne¦zcopperthorne@example.com¦(508) 555-0122¦Kestrelway Printing¦Production planner¦Customer¦Referral¦35¦2025-12-09T17:30:12¦Back from leave next month
LD-0096¦Verity¦Driftmere¦vdriftmere@example.com¦(860) 555-0162¦Copperdale Foods Ltd¦Sales manager¦New¦Trade fair¦10¦2025-11-12T10:55:34¦A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. They have three sites today and expect to open another one, so the volume may grow during the second half of the year.
LD-0098¦Quill¦Plumtrey¦qplumtrey@example.com¦(617) 555-0106¦Ashlock Joinery¦Buyer¦Contacted¦Trade fair¦10¦2025-12-09T10:22:27¦
LD-0101¦Garrick¦Ivorstone¦givorstone@example.com¦(603) 555-0121¦Maplecross Printing LLP¦Project coordinator¦Customer¦Trade fair¦15¦2025-06-09T16:48:42¦Interested in the yearly agreement
LD-0103¦Rosalind¦Inkpenny¦rinkpenny@example.com¦(508) 555-0157¦Ollerton Joinery Limited¦Site engineer¦Contacted¦Trade fair¦40¦2025-01-06T08:09:37¦
LD-0107¦Edric¦Oakhanger¦eoakhanger@example.com¦(802) 555-0192¦Wexcombe Builders¦Managing director¦New¦Website¦10¦2025-08-12T13:52:32¦Wants a new price list
LD-0109¦Adela¦Quarrington¦aquarrington@example.com¦(207) 555-0162¦Eastmere Printing Limited¦Designer¦Contacted¦Referral¦80¦2025-04-21T18:21:40¦Interested in the yearly agreement
LD-0112¦Jarvis¦Ravenhurst¦jravenhurst@example.com¦¦Juniper Gardens Limited¦Warehouse lead¦Customer¦Referral¦55¦2025-05-24T08:11:31¦Speaks to the board in June
LD-0114¦Alaric¦Mirefield¦amirefield@example.com¦(603) 555-0171¦Underhill Freight Limited¦Purchasing manager¦New¦Trade fair¦40¦2025-02-20T17:12:33¦Wants a new price list
LD-0118¦Honor¦Elderfen¦helderfen@example.com¦(617) 555-0111¦Stonecrop Textiles Ltd¦IT support¦Customer¦Referral¦80¦2025-10-20T11:32:06¦They have three sites today and expect to open another one, so the volume may grow during the second half of the year. A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies.
LD-0122¦Gideon¦Brackenridge¦gbrackenridge@example.com¦(802) 555-0190¦Yarrowfield Textiles LLP¦Receptionist¦Contacted¦Website¦20¦2025-03-21T08:02:21¦
LD-0126¦Tamsin¦Coldwater¦tcoldwater@example.com¦(860) 555-0160¦Ravensby Joinery Limited¦Head of finance¦Contacted¦Referral¦35¦2025-03-23T08:28:57¦We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer. A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. Their finance department wants one invoice a month with the reference number of every order on its own line.
LD-0130¦Jorun¦Silverdene¦jsilverdene@example.com¦(802) 555-0115¦Hartbeck Freight LLP¦Marketing assistant¦Contacted¦Trade fair¦15¦2025-12-24T14:32:18¦
LD-0134¦Ivo¦Ashcombe¦iashcombe@example.com¦¦Vantry Systems Ltd¦Office manager¦Contacted¦Trade fair¦55¦2025-08-24T11:02:12¦The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. We went through the whole order and agreed that the delivery is split in two parts, with the first one before the summer. They have three sites today and expect to open another one, so the volume may grow during the second half of the year.
LD-0137¦Hester¦Kettlebrook¦hkettlebrook@example.com¦(508) 555-0140¦Millrace Supplies Limited¦Project coordinator¦Customer¦Trade fair¦10¦2025-03-27T08:33:05¦Send the brochure again
LD-0140¦Leopold¦Loxbury¦lloxbury@example.com¦(603) 555-0193¦Quillgate Freight Limited¦Buyer¦New¦Trade fair¦35¦2025-09-19T16:29:53¦
LD-0141¦Silas¦Brindlewood¦sbrindlewood@example.com¦(802) 555-0166¦Thornvale Printing Limited¦Purchasing manager¦Customer¦Website¦70¦2025-11-07T13:50:24¦
LD-0145¦Lavinia¦Foxcroft-Hale¦lfoxcrofthale@example.com¦(207) 555-0183¦Pebblebrook Printing Limited¦IT support¦Customer¦Referral¦80¦2025-09-17T13:49:53¦
LD-0147¦Osric¦Underbarrow¦ounderbarrow@example.com¦(207) 555-0172¦Oxmoor Bakery¦Office manager¦Contacted¦Referral¦70¦2025-02-27T08:33:27¦Likes short messages
LD-0149¦Isolde¦Greywell¦igreywell@example.com¦(508) 555-0121¦Fernholt Gardens¦Sales manager¦New¦Referral¦35¦2025-02-08T09:27:31¦Moved to a bigger office
LD-0152¦Dalia¦Knapweed¦dknapweed@example.com¦(603) 555-0198¦Saltmarsh Textiles LLP¦Marketing assistant¦Customer¦Trade fair¦55¦2025-02-03T16:36:31¦
LD-0153¦Milo¦Farthingale¦mfarthingale@example.com¦¦Tidewell Supplies¦Site engineer¦Customer¦Website¦35¦2025-01-13T11:01:45¦Send the brochure again
LD-0155¦Flora¦Thistlewick¦fthistlewick@example.com¦(508) 555-0113¦Windlass Supplies LLP¦Designer¦Customer¦Trade fair¦80¦2025-02-04T14:04:18¦The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. A trial at the smallest site comes first; if it goes well the other sites follow without a new round of offers. Their finance department wants one invoice a month with the reference number of every order on its own line.
LD-0158¦Ulric¦Gorsedown¦ugorsedown@example.com¦(207) 555-0101¦Brackenby Builders¦Production planner¦Customer¦Trade fair¦20¦2025-10-14T13:53:04¦They have three sites today and expect to open another one, so the volume may grow during the second half of the year. The current supplier is slow to answer, which is why they asked for a fixed contact person and a clear time for replies. Their finance department wants one invoice a month with the reference number of every order on its own line.
LD-0159¦Caspian¦Pennyfold¦cpennyfold@example.com¦(603) 555-0197¦Nethergate Bakery LLP¦Warehouse lead¦New¦Referral¦55¦2025-10-11T16:24:58¦Send the brochure again
LD-0163¦Briony¦Hollowell¦bhollowell@example.com¦(603) 555-0136¦Larkfield Freight Ltd¦Head of finance¦New¦Trade fair¦40¦2025-11-14T08:19:36¦Back from leave next month`,
  },
  {
    id: 'en-17',
    group: 'english',
    name: 'clients',
    type: 'organisation',
    columns: [
      'Client',
      'Company number',
      'Email',
      'Telephone',
      'Street',
      'Town/City',
      'Postcode',
      'Country',
      'Default currency',
      'Outstanding',
      'Last invoice',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'choice', field: 'country' },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',', currency: 'GBP' },
        field: null,
        note: 'the type has no such field',
      },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `Pinfold Supplies LLP¦NI809971¦office@pinfold-supplies.example.com¦+44 20 7946 0153¦135 Chapel Hill¦Leeds¦CA6 3FA¦United Kingdom¦GBP¦£1,219.90¦23/11/2025
Pebblebrook Freight Limited¦NI524789¦accounts@pebblebrook-freight.example.com¦+44 20 7946 0953¦9 Tanner Street¦Hereford¦DH8 9HG¦United Kingdom¦GBP¦£6,499.90¦12/11/2024
Ravensby Builders Ltd¦SC338294¦accounts@ravensby-builders.example.com¦+44 20 7946 0932¦1 Meadow Drive¦Stirling¦EX8 2GA¦United Kingdom¦GBP¦£1,669.55¦22/03/2025
Nethergate Textiles Ltd¦NI867131¦info@nethergate-textiles.example.com¦+44 20 7946 0235¦48 Mill Lane¦Ipswich¦NR16 4GE¦Ireland¦EUR¦£1,253.90¦16/06/2025
Thornvale Textiles¦SC971169¦accounts@thornvale-textiles.example.com¦+44 20 7946 0844¦130 Beacon Road¦Norwich¦LS8 9JJ¦United Kingdom¦GBP¦£7,765.90¦11/11/2024
Fernholt Supplies Limited¦NI752105¦accounts@fernholt-supplies.example.com¦+44 20 7946 0163¦138 Station Road¦Lincoln¦PR7 8BH¦United Kingdom¦GBP¦£5,998.55¦23/07/2024
Vantry Freight Limited¦OC466065¦office@vantry-freight.example.com¦+44 20 7946 0179¦115 Meadow Drive¦Carlisle¦IP14 8FE¦United Kingdom¦GBP¦£3,198.90¦17/02/2024
Copperdale Textiles¦NI989172¦info@copperdale-textiles.example.com¦+44 20 7946 0752¦29 Weaver Close¦Preston¦LS4 8FJ¦Ireland¦EUR¦£4,851.55¦20/07/2025
Wexcombe Builders Ltd¦NI859500¦accounts@wexcombe-builders.example.com¦+44 20 7946 0627¦11 Quarry Street¦Truro¦LS3 1JA¦United Kingdom¦GBP¦£1,964.20¦17/05/2025
Underhill Textiles Ltd¦SC881776¦info@underhill-textiles.example.com¦+44 20 7946 0262¦17 Chapel Hill¦Exeter¦IP11 1AF¦United Kingdom¦GBP¦£8,362.90¦23/06/2024
Brackenby Foods Ltd¦OC665740¦info@brackenby-foods.example.com¦+44 20 7946 0432¦138 Quarry Street¦Durham¦IP3 3HA¦United Kingdom¦GBP¦£335.20¦20/02/2025
Tidewell Bakery¦OC397035¦info@tidewell-bakery.example.com¦+44 20 7946 0316¦53 Chapel Hill¦Bangor¦TR7 3FJ¦Ireland¦EUR¦£119.20¦27/05/2025`,
  },
  {
    id: 'en-18',
    group: 'english',
    name: 'pipeline',
    type: 'sale',
    columns: [
      'Reference',
      'Opportunity',
      'Client',
      'Deal value',
      'Phase',
      'Win probability',
      'Closing date',
      'Sales rep',
      'Lead source',
      'Notes',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      {
        kind: 'money',
        format: { currency: 'EUR' },
        field: 'amount',
        note: 'every comma could be the decimal sign',
      },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'date', format: { date: 'MMM d, yyyy' }, field: 'close_date' },
      { kind: 'email', field: 'owner' },
      { kind: 'choice', field: 'source' },
      { kind: 'text', field: 'note' },
    ],
    rows: `OPP-2213¦Warehouse scanners¦Pebblebrook Joinery Ltd¦€39,500¦Lost¦30¦Dec 17, 2025¦wendell@example.com¦Referral¦
OPP-2217¦Delivery vans, phase one¦Larkfield Bakery¦€65,700¦New¦50¦Jun 4, 2026¦caspian@example.com¦Website¦Prefers a call in the morning
OPP-2218¦Pallet racks¦Maplecross Foods LLP¦€65,000¦Lost¦80¦Dec 28, 2025¦nerys@example.com¦Referral¦Wants a new price list
OPP-2219¦Forklift lease¦Brackenby Textiles¦€42,600¦Proposal¦50¦Nov 26, 2025¦wendell@example.com¦Referral¦Moved to a bigger office
OPP-2220¦Office refit¦Thornvale Printing Limited¦€82,600¦New¦10¦Dec 10, 2025¦wendell@example.com¦Phone call¦
OPP-2222¦Packaging trial¦Nethergate Gardens Ltd¦€64,200¦Won¦50¦Dec 9, 2026¦wendell@example.com¦Phone call¦Met at the autumn fair
OPP-2225¦Garden furniture¦Hartbeck Foods LLP¦€77,700¦Won¦80¦Mar 14, 2025¦wendell@example.com¦Phone call¦Send the brochure again
OPP-2226¦Coffee corner¦Quillgate Foods Limited¦€69,700¦Won¦30¦Jun 9, 2026¦caspian@example.com¦Referral¦
OPP-2227¦Exhibition stand¦Wexcombe Joinery¦€51,000¦New¦30¦Jun 6, 2026¦nerys@example.com¦Website¦Likes short messages
OPP-2228¦Extra storage¦Tidewell Supplies Limited¦€67,100¦Proposal¦80¦Sep 1, 2025¦caspian@example.com¦Website¦Interested in the yearly agreement
OPP-2231¦Yearly service agreement¦Ollerton Freight Ltd¦€8,000¦Proposal¦50¦Mar 10, 2026¦honor@example.com¦Phone call¦Asked for references
OPP-2234¦Cold room repair¦Pinfold Gardens Ltd¦€68,600¦Lost¦10¦Apr 24, 2025¦honor@example.com¦Phone call¦
OPP-2236¦Fence and gates¦Juniper Gardens¦€85,600¦Proposal¦50¦Feb 20, 2026¦honor@example.com¦Referral¦Needs an answer this week
OPP-2239¦Uniforms for spring¦Ravensby Freight Limited¦€3,900¦Qualified¦80¦Oct 13, 2025¦nerys@example.com¦Referral¦Has used us before
OPP-2242¦Training for twelve¦Ironwick Textiles LLP¦€21,700¦Proposal¦30¦Sep 3, 2025¦wendell@example.com¦Phone call¦Speaks to the board in June
OPP-2243¦Spare parts 2025¦Kestrelway Foods Limited¦€50,600¦New¦10¦May 1, 2026¦wendell@example.com¦Phone call¦Back from leave next month
OPP-2244¦Meeting room screens¦Saltmarsh Supplies Ltd¦€58,600¦Proposal¦30¦Mar 6, 2026¦nerys@example.com¦Website¦Likes short messages
OPP-2245¦Heating controls¦Oxmoor Freight¦€83,000¦Lost¦80¦Dec 19, 2026¦nerys@example.com¦Phone call¦
OPP-2248¦Kitchen upgrade¦Copperdale Bakery¦€64,600¦Qualified¦80¦Mar 28, 2026¦wendell@example.com¦Phone call¦
OPP-2250¦Loading dock¦Underhill Freight¦€33,100¦Qualified¦10¦Aug 28, 2025¦honor@example.com¦Phone call¦Interested in the yearly agreement
OPP-2252¦Roof survey¦Millrace Foods Limited¦€82,700¦New¦10¦Jan 24, 2026¦caspian@example.com¦Referral¦Send the brochure again
OPP-2253¦Website relaunch¦Lowfen Textiles Limited¦€89,000¦New¦10¦Apr 27, 2025¦caspian@example.com¦Website¦Has used us before
OPP-2254¦Window cleaning¦Vantry Joinery Limited¦€82,800¦Won¦30¦Dec 9, 2026¦wendell@example.com¦Phone call¦Met at the autumn fair
OPP-2255¦Workshop lighting¦Eastmere Foods LLP¦€18,100¦Qualified¦30¦Mar 14, 2025¦wendell@example.com¦Referral¦Prefers a call in the morning
OPP-2257¦Archive move¦Stonecrop Supplies LLP¦€16,600¦Lost¦30¦Nov 27, 2026¦caspian@example.com¦Website¦Back from leave next month`,
  },
  {
    id: 'en-19',
    group: 'english',
    name: 'organisations',
    type: 'organisation',
    columns: [
      'ID',
      'Organisation',
      'Sector',
      'Homepage',
      'Headcount',
      'Turnover',
      'City',
      'Status',
      'Labels',
      'Description',
      'Last updated',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'choice', field: 'industry' },
      { kind: 'url', field: 'website' },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      { kind: 'number', format: { decimal: '.' }, field: 'turnover' },
      { kind: 'text', field: 'city' },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      { kind: 'multiChoice', format: { separator: '|' }, field: 'tags' },
      { kind: 'text', field: 'note' },
      {
        kind: 'dateTime',
        format: { date: 'dd/MM/yyyy HH:mm' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `704¦Ashlock Supplies Ltd¦Construction¦https://www.ashlock-supplies.example.com¦11¦5389250.75¦Durham¦Dormant¦Priority|Export¦Moved to a bigger office¦14/05/2025 18:40
705¦Ravensby Printing Ltd¦Retail¦https://www.ravensby-printing.example.com¦20¦5544000.00¦Norwich¦Active¦Partner|Local¦Has used us before¦25/09/2024 18:24
708¦Vantry Printing Ltd¦Construction¦https://www.vantry-printing.example.com¦35¦5002250.75¦Truro¦Closed¦Priority|Local¦¦08/06/2024 10:16
712¦Eastmere Textiles LLP¦Construction¦https://www.eastmere-textiles.example.com¦20¦8835000.50¦Carlisle¦Active¦Priority|Partner¦Likes short messages¦13/01/2025 12:19
713¦Copperdale Textiles Ltd¦Software¦https://www.copperdale-textiles.example.com¦140¦3161250.75¦Leeds¦Dormant¦Partner|Export|Priority¦Needs an answer this week¦19/09/2024 09:24
716¦Oxmoor Builders¦Retail¦https://www.oxmoor-builders.example.com¦140¦5833250.75¦Ipswich¦Active¦Partner¦¦05/03/2024 16:38
719¦Fernholt Builders Limited¦Retail¦https://www.fernholt-builders.example.com¦35¦200250.75¦Lincoln¦Dormant¦Priority¦¦11/07/2025 17:29
723¦Yarrowfield Bakery LLP¦Construction¦https://www.yarrowfield-bakery.example.com¦20¦7828000.00¦Hereford¦Closed¦Partner|Local|Priority¦Interested in the yearly agreement¦15/01/2025 14:44
724¦Bellwether Foods¦Software¦https://www.bellwether-foods.example.com¦6¦5975000.50¦Preston¦Dormant¦Export|Local¦¦27/12/2024 12:44
728¦Larkfield Freight¦Software¦https://www.larkfield-freight.example.com¦90¦2024000.00¦Exeter¦Dormant¦Partner|Priority|Export¦Prefers a call in the morning¦18/01/2025 11:57
729¦Nethergate Supplies Ltd¦Software¦https://www.nethergate-supplies.example.com¦3¦7446250.75¦Bangor¦Active¦Partner|Export¦Asked for references¦10/02/2025 17:49
732¦Brackenby Freight¦Logistics¦https://www.brackenby-freight.example.com¦140¦7724250.75¦Stirling¦Active¦Partner¦Back from leave next month¦12/04/2024 17:50
733¦Wexcombe Textiles LLP¦Construction¦https://www.wexcombe-textiles.example.com¦6¦2250000.50¦Lincoln¦Active¦Partner|Priority¦¦21/05/2025 13:30
735¦Lowfen Textiles LLP¦Construction¦https://www.lowfen-textiles.example.com¦11¦129000.50¦Ipswich¦Active¦Partner|Local|Export¦¦05/10/2024 17:45
739¦Pebblebrook Gardens¦Construction¦https://www.pebblebrook-gardens.example.com¦20¦7439250.75¦Truro¦Dormant¦Partner|Local¦¦09/12/2025 09:53
743¦Ollerton Foods Limited¦Retail¦https://www.ollerton-foods.example.com¦140¦577000.50¦Bangor¦Active¦Local¦¦17/04/2024 14:40
746¦Kestrelway Textiles LLP¦Logistics¦https://www.kestrelway-textiles.example.com¦140¦823000.00¦Leeds¦Active¦Priority¦Wants a new price list¦18/04/2024 11:30
747¦Windlass Foods¦Software¦¦6¦4850250.75¦Stirling¦Active¦Priority¦¦24/05/2024 08:23
749¦Hartbeck Bakery Limited¦Software¦¦48¦6714000.50¦Norwich¦Dormant¦Priority|Local¦Send the brochure again¦15/10/2025 12:32
750¦Saltmarsh Freight Ltd¦Logistics¦https://www.saltmarsh-freight.example.com¦20¦8550000.50¦Durham¦Dormant¦Local|Export|Partner¦Met at the autumn fair¦16/09/2025 10:23
754¦Stonecrop Printing LLP¦Software¦https://www.stonecrop-printing.example.com¦35¦8975250.75¦Exeter¦Dormant¦Export|Partner¦Speaks to the board in June¦04/06/2025 11:34
757¦Ironwick Systems Ltd¦Logistics¦https://www.ironwick-systems.example.com¦48¦7560250.75¦Preston¦Active¦Local|Partner¦¦10/02/2024 17:24
760¦Quillgate Systems¦Retail¦https://www.quillgate-systems.example.com¦35¦5745250.75¦Hereford¦Closed¦Local¦Asked for references¦24/11/2025 18:46
761¦Thornvale Textiles Ltd¦Logistics¦https://www.thornvale-textiles.example.com¦3¦5399250.75¦Carlisle¦Active¦Export|Priority|Local¦Needs an answer this week¦03/10/2025 10:13
765¦Underhill Joinery LLP¦Retail¦https://www.underhill-joinery.example.com¦140¦5393250.75¦Norwich¦Active¦Export|Priority¦Wants a new price list¦25/12/2025 11:52
767¦Juniper Foods¦Software¦https://www.juniper-foods.example.com¦6¦2684000.00¦Stirling¦Active¦Local|Partner¦Back from leave next month¦22/01/2025 13:52
768¦Millrace Joinery Limited¦Logistics¦https://www.millrace-joinery.example.com¦90¦7309250.75¦Truro¦Active¦Export|Partner¦Likes short messages¦05/11/2024 08:23
772¦Pinfold Gardens¦Construction¦https://www.pinfold-gardens.example.com¦140¦7047000.50¦Lincoln¦Dormant¦Priority¦Met at the autumn fair¦06/07/2024 18:50
776¦Tidewell Printing LLP¦Food¦https://www.tidewell-printing.example.com¦3¦8495250.75¦Durham¦Dormant¦Local|Priority|Partner¦Speaks to the board in June¦01/07/2024 09:53
780¦Maplecross Textiles¦Software¦https://www.maplecross-textiles.example.com¦48¦983250.75¦Leeds¦Active¦Export|Local¦Moved to a bigger office¦24/05/2024 16:48`,
  },
  {
    id: 'en-20',
    group: 'english',
    name: 'Quotes',
    type: 'sale',
    columns: [
      'Quote no.',
      'Subject',
      'Customer',
      'Contact',
      'Total',
      'Discount',
      'Valid until',
      'Owner email',
      'Internal note',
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
      { kind: 'money', format: { decimal: '.', thousands: ',', currency: 'USD' }, field: 'amount' },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy', dateAlternatives: ['dd/MM/yyyy', 'MM/dd/yyyy'] },
        field: null,
        note: 'the end of the offer, not the day the sale closes',
      },
      { kind: 'email', field: 'owner' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Q-2025-111¦Exhibition stand¦Saltmarsh Textiles¦Ivo Silverdene¦14,477.75 USD¦0¦11/12/2025¦nerys@example.com¦
Q-2025-112¦Workshop lighting¦Vantry Systems¦Verity Jessamer¦6,171.50 USD¦5¦04/07/2025¦wendell@example.com¦
Q-2025-115¦Kitchen upgrade¦Maplecross Printing¦Kester Driftmere¦11,664.75 USD¦2.5¦09/10/2025¦honor@example.com¦Speaks to the board in June
Q-2025-118¦Packaging trial¦Kestrelway Freight Limited¦Lavinia Foxcroft-Hale¦4,588.50 USD¦0¦07/03/2025¦caspian@example.com¦Send the brochure again
Q-2025-121¦Pallet racks¦Tidewell Foods Ltd¦Zelda Elderfen¦13,713.00 USD¦10¦05/09/2025¦wendell@example.com¦Needs an answer this week
Q-2025-124¦Extra storage¦Eastmere Freight Limited¦Osric Loxbury¦13,588.50 USD¦7.5¦07/07/2025¦nerys@example.com¦Likes short messages
Q-2025-127¦Forklift lease¦Thornvale Printing¦Rosalind Inkpenny¦8,691.00 USD¦0¦07/03/2025¦nerys@example.com¦Met at the autumn fair
Q-2025-130¦Label printers¦Hartbeck Freight LLP¦Petra Plumtrey¦5,292.00 USD¦0¦03/07/2025¦wendell@example.com¦Wants a new price list
Q-2025-134¦Delivery vans, phase one¦Brackenby Textiles Limited¦Xanthe Pennyfold¦19,328.75 USD¦5¦12/06/2025¦honor@example.com¦Has used us before
Q-2025-136¦Training for twelve¦Ironwick Bakery LLP¦Dalia Oakhanger¦7,757.00 USD¦2.5¦09/01/2025¦caspian@example.com¦Back from leave next month
Q-2025-138¦Uniforms for spring¦Pinfold Gardens Ltd¦Delphine Knapweed¦11,681.50 USD¦0¦06/08/2025¦wendell@example.com¦Moved to a bigger office
Q-2025-141¦Safety inspection¦Ashlock Textiles Limited¦Wendell Junipeck¦8,231.00 USD¦10¦10/09/2025¦nerys@example.com¦Interested in the yearly agreement
Q-2025-144¦Website relaunch¦Underhill Bakery Limited¦Bram Farthingale¦16,713.00 USD¦7.5¦01/12/2025¦nerys@example.com¦Prefers a call in the morning
Q-2025-147¦Meeting room screens¦Oxmoor Freight Ltd¦Caspian Copperthorne¦10,023.75 USD¦0¦06/10/2025¦wendell@example.com¦`,
  },
  {
    id: 'en-21',
    group: 'english',
    name: 'Staff directory',
    type: 'person',
    columns: [
      'Employee no.',
      'Given name',
      'Family name',
      'Department',
      'Job title',
      'Office phone',
      'Mobile number',
      'Email',
      'Date of birth',
      'Start date',
      'LinkedIn',
      'Home address',
      'Post code',
      'City',
      'Country',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'job_title' },
      { kind: 'phone', field: 'phone' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'email', field: 'email' },
      {
        kind: 'text',
        field: 'birthday',
        note: 'one cell in 12 is no date, more than one in twenty',
      },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'url', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'choice', field: 'country' },
    ],
    rows: `E404¦Isolde¦Underbarrow¦Finance¦Receptionist¦0113 496 0361¦07700 900378¦isolde.underbarrow@example.com¦22 Aug 1962¦2024-11-10¦https://linkedin.example.com/in/isolde-underbarrow¦123 Harbour View¦EX19 8EG¦Leeds¦United Kingdom
E408¦Delphine¦Yarrowby¦Warehouse¦Buyer¦0113 496 0161¦07700 900979¦delphine.yarrowby@example.com¦5 Mar 2002¦2023-02-23¦¦103 Meadow Drive¦PR14 6DH¦Truro¦United Kingdom
E410¦Jorun¦Orchardson¦Sales¦Head of finance¦0113 496 0725¦07700 900930¦jorun.orchardson@example.com¦25 Aug 1999¦2017-09-15¦https://linkedin.example.com/in/jorun-orchardson¦119 Canal Walk¦DH12 1FF¦Lincoln¦United Kingdom
E411¦Quill¦Gorsedown¦Production¦Marketing assistant¦0113 496 0951¦07700 900644¦quill.gorsedown@example.com¦21 Dec 1994¦2019-03-01¦https://linkedin.example.com/in/quill-gorsedown¦52 Harbour View¦IP11 5AD¦Hereford¦United Kingdom
E412¦Lavinia¦Ivorstone¦Finance¦Managing director¦0113 496 0998¦07700 900504¦lavinia.ivorstone@example.com¦unknown¦2015-10-15¦https://linkedin.example.com/in/lavinia-ivorstone¦131 Chapel Hill¦CA11 5FD¦Preston¦United Kingdom
E413¦Nolan¦Hazelbeck¦Warehouse¦Purchasing manager¦0113 496 0997¦07700 900303¦nolan.hazelbeck@example.com¦20 Apr 1967¦2017-04-28¦https://linkedin.example.com/in/nolan-hazelbeck¦131 Orchard Way¦PR7 9GG¦Carlisle¦United Kingdom
E414¦Ulric¦Kettlebrook¦Sales¦Designer¦0113 496 0650¦07700 900154¦ulric.kettlebrook@example.com¦2 Mar 1972¦2018-03-09¦https://linkedin.example.com/in/ulric-kettlebrook¦55 Canal Walk¦PR6 3GF¦Exeter¦United Kingdom
E417¦Leopold¦Elderfen¦Production¦IT support¦0113 496 0827¦07700 900926¦leopold.elderfen@example.com¦17 Dec 1993¦2025-07-08¦¦34 Mill Lane¦IP18 9FG¦Ipswich¦United Kingdom
E419¦Zelda¦Nettleby¦Finance¦Project coordinator¦0113 496 0654¦07700 900655¦zelda.nettleby@example.com¦14 Sep 1963¦2013-09-05¦https://linkedin.example.com/in/zelda-nettleby¦39 Beacon Road¦LS19 8EJ¦Durham¦United Kingdom
E423¦Honor¦Coldwater¦Production¦Office manager¦0113 496 0370¦07700 900560¦honor.coldwater@example.com¦2 Apr 2000¦2020-02-06¦https://linkedin.example.com/in/honor-coldwater¦96 Quarry Street¦NR19 9AF¦Bangor¦United Kingdom
E425¦Wendell¦Emberley¦Warehouse¦Site engineer¦0113 496 0374¦07700 900436¦wendell.emberley@example.com¦19 Oct 1973¦2020-02-01¦https://linkedin.example.com/in/wendell-emberley¦57 Beacon Road¦TR3 7BD¦Norwich¦United Kingdom
E428¦Rosalind¦Larkmoor¦Sales¦Warehouse lead¦0113 496 0776¦07700 900673¦rosalind.larkmoor@example.com¦16 Jun 1987¦2010-06-16¦https://linkedin.example.com/in/rosalind-larkmoor¦120 Meadow Drive¦IP10 5AA¦Stirling¦United Kingdom`,
  },
];
