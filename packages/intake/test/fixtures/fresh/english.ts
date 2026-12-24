// Fresh tables with English headers and values, made without sight of the code that will be measured on them.
// Invented data; headers and expectations are written by hand. Never change a table once it has been measured.
import type { FixtureTable } from '../types.ts';

export const ENGLISH_FRESH: FixtureTable[] = [
  {
    id: 'fresh-en-01',
    group: 'english',
    name: 'attendees_export',
    type: 'person',
    columns: [
      'Order #',
      'Attendee First Name',
      'Attendee Surname',
      'Attendee Email',
      'Cell Phone',
      'Employer',
      'Position',
      'Ticket Type',
      'Dietary needs',
      'Checked In',
    ],
    expect: [
      {
        kind: 'number',
        format: { decimal: '.' },
        field: null,
        note: 'the order, which can hold two tickets',
      },
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'choice', field: null, note: 'the type has no such field' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      {
        kind: 'dateTime',
        format: { date: 'MM/dd/yyyy h:mm a' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `104235¦Desmond¦Winterbourn¦desmond.winterbourn.home@example.com¦(202) 555-0152¦Ravenscar Packaging Ltd¦¦Early bird¦¦05/14/2025 8:02 AM
104240¦Tobias¦Raman¦tobias.raman@example.com¦(202) 555-0134¦Larkrise Software Ltd¦Partner¦Early bird¦Halal¦05/15/2025 9:05 AM
104240¦Hamish¦de Groot¦hamish.degroot1@example.com¦(202) 555-0102¦¦Freelance illustrator¦Speaker¦¦
104244¦Odette¦Demirel¦odette.demirel.home@example.com¦(202) 555-0186¦Copperbeck Foods¦Head of Operations¦Speaker¦¦05/15/2025 10:40 AM
104249¦Sunniva¦Haverstock¦sunniva.haverstock@example.com¦(202) 555-0179¦Harrow Lane Joinery¦Buyer¦Volunteer¦¦05/15/2025 11:53 AM
104258¦Gwendolyn¦Quennell¦gwendolyn.quennell@example.com¦(202) 555-0185¦Pennywort Nurseries¦Site supervisor¦Volunteer¦Coeliac¦
104258¦Bethan¦Ibarra¦bethan.ibarra@example.com¦¦Brightwater Cleaning Co.¦Student¦Standard¦¦05/15/2025 10:23 AM
104259¦Leopold¦Vale¦leopold.vale@example.com¦(202) 555-0115¦¦Account Executive¦Standard¦¦
104261¦Imogen¦Beaumarch¦imogen.beaumarch.home@example.com¦(202) 555-0129¦Stanier Roofing Ltd¦Retired¦Speaker¦Vegetarian (eats fish)¦05/14/2025 9:11 AM
104268¦Farah¦MacSorley¦farah.macsorley.home@example.com¦(202) 555-0180¦Gorsefield Farm Shop¦Office manager¦Speaker¦¦05/16/2025 10:38 AM
104268¦Yusuf¦Oyelaran¦yusuf.oyelaran.home@example.com¦(202) 555-0140¦¦CTO¦Volunteer¦¦05/15/2025 10:06 AM
104275¦Marcus¦Applegarth¦marcus.applegarth1@example.com¦¦Oakum Digital¦Head of Operations¦Standard¦¦05/15/2025 8:20 AM
104283¦Ruairi¦Prosser-Lane¦ruairi.prosserlane1@example.com¦(202) 555-0112¦Quillfeather Books¦Freelance illustrator¦Standard¦¦05/14/2025 9:23 AM
104290¦Carmen¦Okafor¦carmen.okafor@example.com¦(202) 555-0101¦¦¦Standard¦¦05/14/2025 9:56 AM
104290¦Callum¦Siddiq¦callum.siddiq@example.com¦(202) 555-0110¦Marlpit Haulage Ltd¦Account Executive¦Speaker¦¦05/15/2025 11:36 AM
104298¦Anneke¦Montoya¦anneke.montoya1@example.com¦(202) 555-0128¦Saltmarsh Interiors¦Office manager¦Standard¦vegan¦05/14/2025 8:10 AM
104300¦Priya¦Lindqvist¦priya.lindqvist@example.com¦(202) 555-0173¦¦Partner¦Standard¦¦05/15/2025 11:29 AM
104304¦Rafael¦Tuckwell¦rafael.tuckwell@example.com¦(202) 555-0113¦Nettlecombe Dairy¦¦Standard¦¦05/16/2025 8:45 AM
104304¦Dorothea¦Cruickshaw¦dorothea.cruickshaw@example.com¦(202) 555-0193¦¦Buyer¦Speaker¦none¦
104305¦Winifred¦Thwaitely¦winifred.thwaitely.home@example.com¦(202) 555-0131¦Tidewell Print¦CTO¦Speaker¦Vegetarian¦05/15/2025 8:56 AM
104311¦Yusuf¦Oyelaran¦yusuf.oyelaran.home@example.com¦(202) 555-0188¦Stanier Roofing Ltd¦Student¦Early bird¦No shellfish, no dairy¦05/14/2025 8:19 AM
104312¦Hamish¦Montoya¦hamish.montoya1@example.com¦¦Tidewell Print¦Site supervisor¦Standard¦¦05/15/2025 11:57 AM
104312¦Marcus¦Beaumarch¦marcus.beaumarch.home@example.com¦(202) 555-0157¦Ravenscar Packaging Ltd¦Retired¦Volunteer¦No nuts please¦05/15/2025 9:36 AM
104314¦Callum¦Okafor¦callum.okafor@example.com¦(202) 555-0103¦Harrow Lane Joinery¦CTO¦Standard¦Vegetarian¦05/16/2025 9:43 AM
104320¦Priya¦Prosser-Lane¦priya.prosserlane@example.com¦(202) 555-0190¦Saltmarsh Interiors¦Head of Operations¦Standard¦¦
104326¦Carmen¦Haverstock¦carmen.haverstock@example.com¦(202) 555-0177¦Oakum Digital¦Site supervisor¦Early bird¦¦`,
  },
  {
    id: 'fresh-en-02',
    group: 'english',
    name: 'Business cards',
    type: 'person',
    columns: ['Name', 'Company', 'Title', 'Office', 'Cell', 'Email', 'Met at', 'Comments'],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title' },
      { kind: 'phone', field: 'phone', note: 'the cells are phone numbers' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'email', field: 'email' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Dr. Imogen Vale¦Larkrise Software Ltd¦Buyer¦¦07700 900944¦i.vale@larkrisesoftware.example.com¦Chamber breakfast¦Ask about the Bristol site
Callum Thwaitely¦Harrow Lane Joinery¦¦0117 496 0488¦07700 900196¦callum@harrowlane.example.com¦Harrogate expo¦said budget is tight this year
Ibarra, Carmen¦Brightwater Cleaning Co.¦Area Manager¦0117 496 0644¦07700 900158¦cibarra@brightwatercleaning.example.com¦Spring open day¦send brochure
Yusuf Demirel¦Quillfeather Books¦Marketing Lead¦0117 496 0622¦¦yusuf.demirel@quillfeatherbooks.example.com¦Intro from Priya¦
Bethan Prosser-Lane¦Oakum Digital¦¦¦07700 900467¦bethan.pl@oakumdigital.example.com¦train to Leeds¦Has a dog called Biscuit
Leo Haverstock¦Gorsefield Farm Shop¦Head of Facilities¦0117 496 0549¦¦leo@gorsefieldfarm.example.com¦Harrogate expo¦Knows our old warehouse
R. MacSorley¦Copperbeck Foods¦Purchasing¦0117 496 0933¦¦r.macsorley@copperbeckfoods.example.com¦Harrogate expo¦Wants a call after Easter
Winifred Tuckwell¦Pennywort Nurseries¦Accounts¦0117 496 0424¦07700 900782¦win.tuckwell@pennywortnurseries.example.com¦Chamber breakfast¦Prefers email
Desmond Oyelaran¦Marlpit Haulage Ltd¦Sales Director¦0117 496 0915¦07700 900695¦desmond.o@marlpithaulage.example.com¦Spring open day¦
Anneke de Groot¦Ravenscar Packaging Ltd¦Owner¦0117 496 0618¦07700 900283¦anneke@ravenscarpackaging.example.com¦Harrogate expo¦Wants a call after Easter
Farah Siddiq¦Stanier Roofing Ltd¦Managing Director¦0117 496 0409¦07700 900217¦¦train to Leeds¦send brochure
Hamish Cruickshaw¦Tidewell Print¦Marketing Lead¦0117 496 0684¦07700 900361¦hamish.c@tidewellprint.example.com¦Intro from Priya¦
Odette Beaumarch¦Saltmarsh Interiors¦Owner¦0117 496 0930¦07700 900554¦odette@saltmarshinteriors.example.com¦Chamber breakfast¦said budget is tight this year
Mrs G Applegarth¦Nettlecombe Dairy¦Buyer¦0117 496 0202¦07700 900518¦g.applegarth@nettlecombedairy.example.com¦train to Leeds¦Ask about the Bristol site`,
  },
  {
    id: 'fresh-en-03',
    group: 'english',
    name: 'customers_2025-06-30',
    type: 'organisation',
    columns: [
      'customer_id',
      'company_name',
      'registration_no',
      'vat_no',
      'billing_address',
      'billing_town',
      'billing_postcode',
      'billing_country',
      'accounts_email',
      'telephone',
      'web_site',
      'payment_terms',
      'credit_limit',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number', note: 'leading zeros: a code, not a number' },
      { kind: 'identifier', field: null, note: 'a tax number beside the registration number' },
      { kind: 'text', field: 'street' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'choice', field: 'country' },
      { kind: 'email', field: 'email', note: 'the only address of the company' },
      { kind: 'phone', field: 'phone' },
      { kind: 'url', field: 'website' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      {
        kind: 'money',
        format: { decimal: '.', thousands: ',', currency: 'GBP' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `C-00407¦Saltmarsh Interiors¦17253882¦GB862860065¦34 Station Approach¦Ludlow¦SY8 4ZQ¦United Kingdom¦ap@saltmarshinteriors.example.com¦01632 960773¦¦On receipt¦£11,500.00
C-00415¦Tidewell Print¦03430452¦GB728940485¦74 High Street¦Hexham¦NE46 9XA¦United Kingdom¦ap@tidewellprint.example.com¦01632 960987¦¦14 days¦£3,000.00
C-00418¦Brightwater Cleaning Co.¦15252285¦GB777961831¦64 Station Approach¦Whitby¦YO21 8ZB¦United Kingdom¦finance@brightwatercleaning.example.com¦01632 960996¦¦On receipt¦£1,000.00
C-00424¦Nettlecombe Dairy¦03709296¦¦95 Quay Road¦Totnes¦TQ9 7YR¦United Kingdom¦accounts@nettlecombedairy.example.com¦¦https://www.nettlecombedairy.example.com/¦30 days EOM¦£9,000.00
C-00432¦Ravenscar Packaging Ltd¦17517734¦GB200596693¦132 Priory Gardens¦Buxton¦SK17 0QD¦United Kingdom¦finance@ravenscarpackaging.example.com¦01632 960329¦¦30 days¦£5,000.00
C-00439¦Gorsefield Farm Shop¦19570542¦GB466133556¦1 Quay Road¦Stroud¦GL5 9WE¦United Kingdom¦accounts@gorsefieldfarm.example.com¦01632 960934¦https://www.gorsefieldfarm.example.com/¦14 days¦£7,000.00
C-00448¦Pennywort Nurseries¦09014537¦GB974693525¦129 Priory Gardens¦Kelso¦TD5 3XJ¦United Kingdom¦accounts@pennywortnurseries.example.com¦01632 960496¦https://www.pennywortnurseries.example.com/¦30 days¦£11,000.00
C-00465¦Copperbeck Foods¦07064063¦¦87 Priory Gardens¦Oban¦PA34 2ZN¦Ireland¦invoices@copperbeckfoods.example.com¦01632 960175¦¦30 days¦£14,000.00
C-00466¦Larkrise Software Ltd¦03607761¦¦38 Mill Lane¦Louth¦LN11 6YT¦United Kingdom¦accounts@larkrisesoftware.example.com¦01632 960776¦https://www.larkrisesoftware.example.com/¦30 days EOM¦£3,000.00
C-00473¦Oakum Digital¦18060347¦GB326079909¦85 Station Approach¦Frome¦BA11 5QX¦United Kingdom¦ap@oakumdigital.example.com¦01632 960461¦https://www.oakumdigital.example.com/¦30 days EOM¦£6,500.00
C-00489¦Marlpit Haulage Ltd¦18109818¦GB807360169¦98 Priory Gardens¦Ripon¦HG4 8ZK¦United Kingdom¦accounts@marlpithaulage.example.com¦01632 960637¦¦On receipt¦£10,000.00
C-00502¦Harrow Lane Joinery¦06499613¦GB323427097¦140 Mill Lane¦Diss¦IP22 7WD¦United Kingdom¦invoices@harrowlane.example.com¦01632 960871¦https://www.harrowlane.example.com/¦30 days¦£12,000.00`,
  },
  {
    id: 'fresh-en-04',
    group: 'english',
    name: 'approved list',
    type: 'organisation',
    columns: ['Name', 'What for', 'Email', 'Phone', 'Town', 'Web', 'Last used', 'Notes'],
    expect: [
      { kind: 'text', field: 'name', note: 'firms, some named after a person' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'email', field: 'email' },
      {
        kind: 'text',
        field: 'phone',
        note: 'two cells say something else, more than one in twenty',
      },
      { kind: 'text', field: 'city' },
      { kind: 'url', field: 'website' },
      {
        kind: 'date',
        format: { date: 'd MMM yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      { kind: 'longText', field: 'note' },
    ],
    rows: `Whitlock & Sons¦marquees and staging¦office@whitlock.example.com¦01632 960363¦Pickering¦www.whitlock.example.com¦¦Very reliable
Tom Ashdown Joinery¦bars, counters, stage steps¦tom@ashdownjoinery.example.com¦01632 960994¦York¦¦24 Dec 2024¦
Fernleaf¦flowers¦hello@fernleaf.example.com¦01632 960834¦York¦www.fernleaf.example.com¦7 Jan 2024¦Closed Mondays
Gilda Rowntree Cakes¦cakes¦orders@gildacakes.example.com¦ask Bethan¦Malton¦www.gildacakes.example.com¦7 Aug 2024¦needs 3 weeks notice
Marsh & Pell¦table linen¦sales@marshpell.example.com¦01632 960528¦Helmsley¦www.marshpell.example.com¦22 Jun 2025¦
Penhallow Sound¦PA, microphones¦¦01632 960148¦Selby¦¦7 Sep 2022¦late in 2023, fine since
The Linen Cupboard¦table linen, napkins¦info@linencupboard.example.com¦01632 960645¦Thirsk¦www.linencupboard.example.com¦2 Aug 2025¦Collect ourselves
J. Fairweather Ltd¦portable toilets¦bookings@fairweather.example.com¦01632 960957¦Easingwold¦www.fairweather.example.com¦¦Two prices:⏎weekday 340⏎weekend 410
Boone Catering¦food up to 200 people¦events@boonecatering.example.com¦01632 960736¦Selby¦www.boonecatering.example.com¦¦Insurance seen
Spark & Kettle¦coffee van¦hiya@sparkkettle.example.com¦use the website¦Thirsk¦www.sparkkettle.example.com¦15 Oct 2025¦
Alma Verity Print¦menus and signs¦alma@verityprint.example.com¦01632 960220¦York¦www.verityprint.example.com¦17 Feb 2022¦Proof first!
Northgate Coaches¦transport¦groups@northgatecoaches.example.com¦01632 960315¦York¦www.northgatecoaches.example.com¦27 Oct 2024¦Ask for the 33 seater
Dunmore Ice¦ice¦info@dunmoreice.example.com¦01632 960786¦Easingwold¦¦6 Apr 2025¦`,
  },
  {
    id: 'fresh-en-05',
    group: 'english',
    name: 'opportunities (all)',
    type: 'sale',
    columns: [
      'Opportunity',
      'Account',
      'Value (GBP)',
      'Stage',
      'Win %',
      'Expected close',
      'Rep',
      'Rep email',
      'Lead source',
      'Next step',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'money', format: { decimal: '.', thousands: ',', currency: 'GBP' }, field: 'amount' },
      { kind: 'choice', field: 'stage' },
      { kind: 'number', format: { decimal: '.' }, field: 'probability' },
      { kind: 'date', format: { date: 'dd/MM/yyyy' }, field: 'close_date' },
      { kind: 'choice', field: null, note: 'names of colleagues, no addresses' },
      { kind: 'email', field: 'owner' },
      { kind: 'choice', field: 'source' },
      { kind: 'text', field: null, note: 'the next task, not a remark' },
    ],
    rows: `Pennywort Nurseries - packing line¦Pennywort Nurseries¦£39,100.00¦Proposal sent¦20¦22/12/2026¦Marcus Okafor¦marcus.okafor@example.com¦Website¦Site visit booked
Gråsten - second site¦Gråsten Group¦£6,800.00¦Won¦100¦11/06/2026¦Marcus Okafor¦marcus.okafor@example.com¦Website¦
Brightwater Cleaning - new till system¦Brightwater Cleaning Co.¦£26,800.00¦Lost¦0¦13/12/2025¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Trade show¦
Larkrise Software - spare parts¦Larkrise Software Ltd¦£16,500.00¦Lost¦0¦18/05/2025¦Priya Raman¦priya.raman@example.com¦Trade show¦waiting for drawings
Quillfeather Books - warehouse shelving¦Quillfeather Books¦£31,500.00¦Won¦100¦28/06/2025¦Marcus Okafor¦marcus.okafor@example.com¦¦
Gorsefield Farm Shop - cold store¦Gorsefield Farm Shop¦£31,550.00¦Qualified¦20¦08/06/2026¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Website¦
Hollowell - website refresh¦Hollowell Partners¦£42,950.00¦Lost¦0¦06/02/2025¦Priya Raman¦priya.raman@example.com¦Referral¦Send revised price
Ravenscar Packaging - staff uniforms¦Ravenscar Packaging Ltd¦£46,750.00¦Qualified¦75¦24/06/2026¦Rafael Montoya¦rafael.montoya@example.com¦Referral¦
Dockside - delivery contract¦Dockside Group¦£25,150.00¦Proposal sent¦25¦12/10/2026¦Rafael Montoya¦rafael.montoya@example.com¦Trade show¦Chase
Alderbrook - training days¦Alderbrook Group¦£15,500.00¦Proposal sent¦40¦04/06/2025¦Priya Raman¦priya.raman@example.com¦Website¦Lunch with their FD
Nettlecombe Dairy - renewal 2026¦Nettlecombe Dairy¦£39,600.00¦Prospect¦80¦27/02/2025¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Trade show¦
Isbjörnen - annual service¦Isbjörnen Group¦£21,400.00¦Qualified¦15¦03/12/2026¦Rafael Montoya¦rafael.montoya@example.com¦Referral¦Call back
Oakum Digital - warehouse shelving¦Oakum Digital¦£17,550.00¦Proposal sent¦20¦¦Rafael Montoya¦rafael.montoya@example.com¦Trade show¦
Copperbeck Foods - new till system¦Copperbeck Foods¦£34,550.00¦Lost¦0¦25/01/2026¦Priya Raman¦priya.raman@example.com¦Trade show¦
Bruksgården - cold store¦Bruksgården Ltd¦£42,050.00¦Won¦100¦01/04/2025¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Referral¦none
Marlpit Haulage - packing line¦Marlpit Haulage Ltd¦£2,400.00¦Lost¦0¦12/09/2025¦Priya Raman¦priya.raman@example.com¦Website¦Lunch with their FD
Klockarens - website refresh¦Klockarens Ltd¦£9,450.00¦Proposal sent¦50¦03/05/2026¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Trade show¦Chase
Harrow Lane Joinery - spare parts¦Harrow Lane Joinery¦£7,550.00¦Lost¦0¦23/12/2026¦Rafael Montoya¦rafael.montoya@example.com¦Trade show¦
Stanier Roofing - renewal 2026¦Stanier Roofing Ltd¦£35,000.00¦Proposal sent¦25¦22/07/2025¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Referral¦Call back
Lantern - training days¦Lantern Ltd¦£40,600.00¦Proposal sent¦80¦22/06/2025¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Phone¦none
Juniper - staff uniforms¦Juniper Ltd¦£17,500.00¦Proposal sent¦40¦08/02/2026¦Rafael Montoya¦rafael.montoya@example.com¦¦waiting for drawings
Foxglove - second site¦Foxglove Partners¦£40,450.00¦Qualified¦60¦08/04/2026¦Marcus Okafor¦marcus.okafor@example.com¦Website¦
Tidewell Print - annual service¦Tidewell Print¦£30,500.00¦Proposal sent¦60¦14/03/2025¦Rafael Montoya¦rafael.montoya@example.com¦¦
Saltmarsh Interiors - delivery contract¦Saltmarsh Interiors¦£7,800.00¦Qualified¦10¦16/01/2025¦Priya Raman¦priya.raman@example.com¦Trade show¦
Cinderford - second site¦Cinderford Partners¦£6,550.00¦Proposal sent¦15¦18/01/2026¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Phone¦Send revised price
Enebacken - new till system¦Enebacken Group¦£3,350.00¦Won¦100¦01/08/2026¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Referral¦Site visit booked
Foxglove - packing line¦Foxglove Partners¦£8,300.00¦Lost¦0¦23/03/2026¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Phone¦waiting for drawings
Dockside - spare parts¦Dockside Group¦£25,000.00¦Lost¦0¦27/11/2025¦Sunniva Lindqvist¦sunniva.lindqvist@example.com¦Trade show¦Send revised price`,
  },
  {
    id: 'fresh-en-06',
    group: 'english',
    name: 'Quote log 2025',
    type: 'sale',
    columns: [
      'Quote No',
      'Sent',
      'Customer',
      'Job',
      'Quoted',
      'Accepted?',
      'Closed on',
      'How they found us',
      'Remarks',
    ],
    expect: [
      { kind: 'identifier', format: { decimal: '.' }, field: null, note: "the source's own id" },
      {
        kind: 'date',
        format: { date: 'MM/dd/yyyy' },
        field: null,
        note: 'the day the quote went out',
      },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'name', note: 'what was quoted' },
      { kind: 'money', format: { decimal: '.', thousands: ',', currency: '$' }, field: 'amount' },
      {
        kind: 'boolean',
        format: { trueValues: ['yes'], falseValues: ['no'] },
        field: null,
        note: 'half of a stage at most',
      },
      { kind: 'date', format: { date: 'MM/dd/yyyy' }, field: 'close_date' },
      { kind: 'text', field: 'source' },
      { kind: 'text', field: 'note' },
    ],
    rows: `2212¦01/11/2025¦Montoya¦Deck repair, back porch¦$4,580.75¦Yes¦02/23/2025¦Home show¦
2213¦01/15/2025¦Oyelaran¦Kitchen repaint¦$5,125.00¦No¦02/18/2025¦Website¦price incl. paint
2215¦02/03/2025¦Mrs. Siddiq¦Gutters + downspouts¦$5,572.00¦Yes¦03/04/2025¦referral¦signed at the kitchen table
2218¦03/28/2025¦St. Brannoc church¦New fence 120 ft¦$8,534.00¦Yes¦04/24/2025¦¦
2221¦04/28/2025¦Applegarth¦Bathroom tile¦$9,635.00¦¦¦Referral¦dog in yard
2223¦05/24/2025¦Larkrise Software¦Garage door frame¦$4,733.00¦Yes¦06/15/2025¦website¦
2226¦05/24/2025¦Haverstock¦Attic insulation¦$1,714.50¦No¦06/25/2025¦Phone call¦thinks it is too much
2229¦06/07/2025¦Haverstock¦Rebuild front steps¦$7,112.75¦Yes¦07/28/2025¦Phone call¦
2230¦07/15/2025¦de Groot¦Shed roof¦$7,663.00¦No¦08/05/2025¦Website¦Went with her nephew
2231¦08/18/2025¦Tuckwell¦Basement drywall¦$8,150.00¦Yes¦09/22/2025¦¦Pay in two parts
2234¦09/24/2025¦Gorsefield Farm Shop¦Storm windows x 9¦$7,579.00¦¦¦Referral¦HOA has to approve color
2235¦09/10/2025¦Quennell¦Pergola¦$12,473.75¦No¦10/09/2025¦referral¦
2237¦10/02/2025¦Mrs. Siddiq¦Fence gate, second try¦$10,375.75¦Yes¦11/12/2025¦website¦`,
  },
  {
    id: 'fresh-en-07',
    group: 'english',
    name: 'Equipment register',
    type: null,
    columns: [
      'Asset Tag',
      'Item',
      'Manufacturer',
      'Model',
      'Serial Number',
      'Purchased',
      'Cost',
      'Location',
      'Held by',
      'Holder email',
      'Warranty ends',
    ],
    expect: [
      { kind: 'identifier', field: null },
      { kind: 'text', field: null },
      { kind: 'text', field: null },
      { kind: 'text', field: null },
      { kind: 'identifier', field: null },
      { kind: 'date', format: { date: 'yyyy/MM/dd' }, field: null },
      { kind: 'number', format: { decimal: '.' }, field: null },
      { kind: 'text', field: null },
      { kind: 'text', field: null },
      { kind: 'email', field: null },
      { kind: 'date', format: { date: 'yyyy/MM/dd' }, field: null },
    ],
    rows: `EQ1109¦Laptop¦Veridian¦VX-14¦X35T84662¦2025/02/28¦760.99¦Warehouse¦Ruairi Lindqvist¦ruairi.lindqvist@example.com¦2025/10/15
EQ1118¦Laptop¦Veridian¦VX-14¦X40T27222¦2022/07/06¦1745.00¦Office¦Carmen Thwaitely¦carmen.thwaitely@example.com¦2028/05/25
EQ1126¦Label printer¦Osprey¦LP 220¦BR34T49026¦2023/08/12¦211.99¦Meeting room¦¦¦2026/02/24
EQ1132¦Pallet scale¦Brannock¦PS1500¦BR67K22787¦2020/08/26¦811.99¦Office¦¦¦2025/04/05
EQ1135¦Projector¦Lumenar¦H7¦BR33W28549¦2023/09/08¦1656.00¦Home¦Sunniva Haverstock¦sunniva.haverstock@example.com¦
EQ1140¦Phone¦Calder¦C5 mini¦SN46K10472¦2023/01/07¦159.00¦Van 2¦Marcus Cruickshaw¦marcus.cruickshaw@example.com¦2025/12/18
EQ1143¦Phone¦Calder¦C5¦SN29K33615¦2021/08/25¦283.99¦Warehouse¦Anneke Prosser-Lane¦anneke.prosserlane@example.com¦
EQ1147¦Desk, sit/stand¦Tilia¦¦SN72T15020¦2024/06/21¦1511.99¦Van 2¦¦¦2028/08/25
EQ1153¦Forklift charger¦Brannock¦FC-48¦X94K61690¦2021/12/08¦613.50¦Meeting room¦Winifred de Groot¦winifred.degroot@example.com¦2024/01/14
EQ1156¦Monitor 27"¦Veridian¦M27¦BR71T26706¦2024/08/17¦1290.99¦Office¦Imogen Beaumarch¦imogen.beaumarch@example.com¦2026/01/21
EQ1162¦Shredder¦¦unknown¦SN27T97330¦2022/09/12¦578.50¦Office¦¦¦
EQ1166¦Label printer¦Osprey¦LP 220¦SN49T35110¦2020/07/15¦109.99¦Home¦Callum Oyelaran¦callum.oyelaran@example.com¦2027/10/11`,
  },
];
