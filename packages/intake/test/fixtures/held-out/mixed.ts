// The held-out mixed tables: whoever builds detection or matching does not read them.
import type { FixtureTable } from '../types.ts';

export const MIXED_HELD_OUT: FixtureTable[] = [
  {
    id: 'mx-14',
    group: 'mixed',
    name: 'CONTACTS (2)',
    type: 'person',
    columns: [
      'NAMN ',
      'COMPANY',
      'Job titel',
      'E-POST',
      'Tfn',
      'CELL',
      'Adress',
      'Post code ',
      'TOWN',
      'Födelsedag',
      'Phone date',
    ],
    expect: [
      { kind: 'text', field: null, note: 'a full name in one column' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'text', field: 'job_title', note: 'misspelt' },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: 'street', note: 'the town and the postcode have their own columns' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'date', format: { date: 'MMM d, yyyy' }, field: 'birthday' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'when somebody rang; the type has no such field',
      },
    ],
    rows: `Alaric Junipeck¦Yarrowfield Joinery LLP¦Site engineer¦alaric.junipeck@example.com¦01632 960108¦07700 900321¦109 Harbour View¦LL13 4AF¦Bangor¦Oct 7, 1999¦2025-01-19
Hester Copperthorne¦Pinfold Gardens¦Head of finance¦hester.copperthorne@example.com¦01632 960444¦07700 900231¦9 Foundry Row¦PR11 7EH¦Preston¦Dec 25, 1979¦2025-11-11
Zelda Pennyfold¦Wexcombe Textiles¦Production planner¦zelda.pennyfold@example.com¦01632 960701¦07700 900177¦44 Foundry Row¦TR1 4BE¦Truro¦Apr 24, 1978¦2025-12-04
Maren Nettleby¦Quillgate Textiles Limited¦Managing director¦maren.nettleby@example.com¦01632 960267¦07700 900347¦27 Foundry Row¦EX2 1DA¦Exeter¦Jul 2, 1952¦2025-09-02
Ivo Amberstone¦Lowfen Bakery Limited¦Buyer¦ivo.amberstone@example.com¦01632 960294¦07700 900660¦8 Tanner Street¦NR4 4JA¦Norwich¦Feb 26, 1965¦2025-03-11
Leopold Yarrowby¦Hartbeck Textiles¦Receptionist¦leopold.yarrowby@example.com¦01632 960422¦07700 900248¦7 Meadow Drive¦LN19 6JB¦Lincoln¦Sep 15, 1982¦2025-09-15
Garrick Brackenridge¦Ashlock Joinery¦IT support¦garrick.brackenridge@example.com¦01632 960609¦07700 900589¦15 Orchard Way¦IP12 9JA¦Ipswich¦Oct 26, 2001¦2025-05-09
Xanthe Driftmere¦Greyfold Printing¦Sales manager¦xanthe.driftmere@example.com¦01632 960910¦07700 900471¦20 Mill Lane¦DH15 2BE¦Durham¦Jun 28, 1998¦2025-10-12
Ulric Underbarrow¦Pebblebrook Systems¦Project coordinator¦ulric.underbarrow@example.com¦01632 960567¦07700 900225¦65 Station Road¦LS12 3EA¦Leeds¦Jan 17, 1977¦2025-07-10
Milo Kettlebrook¦Oxmoor Supplies¦Designer¦milo.kettlebrook@example.com¦01632 960980¦07700 900598¦111 Meadow Drive¦FK18 8BB¦Stirling¦Apr 10, 2001¦2025-12-27
Kerensa Emberley¦Kestrelway Supplies¦Office manager¦kerensa.emberley@example.com¦01632 960848¦07700 900761¦40 Meadow Drive¦HR18 3HF¦Hereford¦Sep 26, 1995¦2025-07-27
Wendell Hollowell¦Swanwater Builders Ltd¦Warehouse lead¦wendell.hollowell@example.com¦01632 960517¦07700 900691¦89 Weaver Close¦CA9 3FG¦Carlisle¦Jul 28, 1980¦2025-06-01`,
  },
  {
    id: 'mx-15',
    group: 'mixed',
    name: 'leads_import',
    type: 'person',
    columns: [
      'First_name',
      'EFTERNAMN',
      'Mail',
      'Mail_2',
      'Mobilnr ',
      'Företag',
      'Status',
      'Lang',
      'Nyhetsbrev',
      'Contacted',
      'Created',
      'Handled by',
      'Remarks',
    ],
    expect: [
      { kind: 'text', field: 'first_name' },
      { kind: 'text', field: 'last_name' },
      { kind: 'email', field: 'email' },
      { kind: 'email', field: null, note: 'a second address; the type has one' },
      { kind: 'phone', field: 'mobile' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'choice', field: 'status' },
      { kind: 'choice', field: 'language', note: 'abbreviated' },
      {
        kind: 'boolean',
        format: { trueValues: ['yes'], falseValues: ['no'] },
        field: 'newsletter',
      },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy' },
        field: null,
        note: 'the type has no such field',
      },
      {
        kind: 'dateTime',
        format: { date: 'MM/dd/yyyy h:mm a' },
        field: null,
        note: 'the field is not writable',
      },
      { kind: 'email', field: null, note: 'the address of a colleague' },
      { kind: 'longText', field: 'note' },
    ],
    rows: `Signe¦Säveklint¦signe.saveklint@example.com¦saveklint@alvkulla-bageri.example.com¦070-174 06 73¦Älvkulla Bageri HB¦Tidigare kund¦Engelska¦no¦07/09/2025¦07/13/2024 8:09 AM¦embla@example.com¦Bad om referenser
Elof¦Hedskär¦elof.hedskar@example.com¦hedskar@stenmyra-bageri.example.com¦070-174 06 76¦Stenmyra Bageri¦Tidigare kund¦Engelska¦no¦13/03/2025¦11/11/2024 5:22 PM¦svea@example.com¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.
Ebba¦Almmyr¦ebba.almmyr@example.com¦almmyr@mardskaret-tryckeri.example.com¦070-174 06 98¦Mårdskäret Tryckeri¦Tidigare kund¦Engelska¦no¦21/06/2025¦12/02/2024 1:39 PM¦ragnar@example.com¦Ring helst på förmiddagen
Harald¦Rönnbrant¦harald.ronnbrant@example.com¦¦070-174 06 45¦Ängskulla Livs AB¦Kund¦Svenska¦no¦08/12/2025¦06/25/2025 4:11 PM¦ragnar@example.com¦Har flyttat till större lokal
Astrid¦Strömkulla¦astrid.stromkulla@example.com¦¦070-174 06 35¦Sjöbranten System AB¦Tidigare kund¦Engelska¦yes¦12/09/2025¦06/22/2025 5:48 PM¦svea@example.com¦Föredrar korta mejl
Östen¦Rågmyra¦osten.ragmyra@example.com¦¦070-174 06 67¦Strandmyra Bygg HB¦Tidigare kund¦Engelska¦yes¦07/09/2025¦09/12/2025 6:29 PM¦svea@example.com¦Ring växeln.⏎Be om inköp.
Ylva¦Furukulla¦ylva.furukulla@example.com¦furukulla@almbranten-bygg.example.com¦070-174 06 16¦Almbranten Bygg AB¦Kund¦Svenska¦yes¦24/02/2025¦03/18/2025 1:23 PM¦svea@example.com¦Behöver svar i veckan
Hjalmar¦Åsmosse¦hjalmar.asmosse@example.com¦¦070-174 06 44¦Rönnkulla Trädgård AB¦Kund¦Engelska¦yes¦24/03/2025¦02/19/2025 10:19 AM¦embla@example.com¦Återkommer efter semestern
Siri¦Dalbrant¦siri.dalbrant@example.com¦dalbrant@dalmossa-textil.example.com¦070-174 06 87¦Dalmossa Textil AB¦Intressent¦Svenska¦no¦23/05/2025¦06/13/2025 8:17 AM¦ragnar@example.com¦Vill ha ny prislista
Folke¦Videkulla¦folke.videkulla@example.com¦videkulla@saveklint-bageri.example.com¦070-174 06 80¦Säveklint Bageri AB¦Kund¦Engelska¦yes¦15/09/2025¦02/07/2025 10:17 AM¦svea@example.com¦Vi börjar med ett prov på den minsta arbetsplatsen. Går det bra tar de nästa tre före sommaren och resten när budgeten är klar. Kontakten vill ha en gemensam plan med datum, en fast person hos oss och en kort rapport varje månad, och räkningen ska delas mellan de två kontoren.
Ivar¦Sjöklint¦ivar.sjoklint@example.com¦sjoklint@ornmossa-snickeri.example.com¦070-174 06 36¦Örnmossa Snickeri¦Kund¦Svenska¦yes¦20/05/2025¦07/07/2025 6:54 PM¦svea@example.com¦Skicka broschyren igen
Love¦Tallmyra¦love.tallmyra@example.com¦tallmyra@asbranten-akeri.example.com¦070-174 06 47¦Åsbranten Åkeri AB¦Tidigare kund¦Engelska¦no¦04/02/2025¦02/05/2024 10:40 AM¦embla@example.com¦Intresserad av årsavtal
Svea¦Vidhage¦svea.vidhage@example.com¦vidhage@furuskaret-snickeri.example.com¦070-174 06 25¦Furuskäret Snickeri AB¦Kund¦Engelska¦yes¦16/04/2025¦09/27/2024 9:34 AM¦ragnar@example.com¦Har flyttat till större lokal
Göran¦Mossklint¦goran.mossklint@example.com¦mossklint@hasselmyr-elteknik.example.com¦070-174 06 96¦Hasselmyr Elteknik HB¦Tidigare kund¦Engelska¦no¦12/01/2025¦08/11/2024 3:10 PM¦svea@example.com¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.
Birk¦Ekskär¦birk.ekskar@example.com¦ekskar@ragkulla-bageri.example.com¦070-174 06 09¦Rågkulla Bageri AB¦Kund¦Svenska¦no¦05/01/2025¦06/05/2025 1:28 PM¦svea@example.com¦
Vidar¦Granhage¦vidar.granhage@example.com¦granhage@granhaga-akeri.example.com¦070-174 06 69¦Granhaga Åkeri AB¦Intressent¦Engelska¦yes¦02/08/2025¦05/10/2024 4:51 PM¦embla@example.com¦Träffades på höstmässan
Torsten¦Lövbrant¦torsten.lovbrant@example.com¦lovbrant@videmossen-textil.example.com¦070-174 06 17¦Videmossen Textil AB¦Intressent¦Svenska¦no¦25/10/2025¦02/19/2024 10:10 AM¦embla@example.com¦
Åke¦Lingonhage¦ake.lingonhage@example.com¦lingonhage@kallmossen-bygg.example.com¦070-174 06 68¦Källmossen Bygg HB¦Intressent¦Svenska¦yes¦08/09/2025¦01/05/2025 11:28 AM¦ragnar@example.com¦Ring växeln.⏎Be om inköp.
Linnéa¦Hasselklint¦linnea.hasselklint@example.com¦hasselklint@bjorkmossa-tryckeri.example.com¦070-174 06 61¦Björkmossa Tryckeri AB¦Kund¦Svenska¦yes¦24/06/2025¦07/16/2024 6:49 PM¦svea@example.com¦Intresserad av årsavtal
Saga¦Ängsbrant¦saga.angsbrant@example.com¦angsbrant@naskulla-bygg.example.com¦070-174 06 88¦Näskulla Bygg AB¦Intressent¦Svenska¦yes¦23/01/2025¦07/20/2025 3:49 PM¦embla@example.com¦Ring helst på förmiddagen
Märta¦Mårdhage¦marta.mardhage@example.com¦mardhage@vasterklint-textil.example.com¦070-174 06 51¦Västerklint Textil AB¦Tidigare kund¦Svenska¦no¦10/07/2025¦11/04/2024 9:02 AM¦embla@example.com¦
Arvid¦Snöklint¦arvid.snoklint@example.com¦snoklint@fjallhaga-snickeri.example.com¦070-174 06 56¦Fjällhaga Snickeri AB¦Tidigare kund¦Svenska¦no¦17/04/2025¦02/01/2025 4:00 PM¦ragnar@example.com¦Vi börjar med ett prov på den minsta arbetsplatsen. Går det bra tar de nästa tre före sommaren och resten när budgeten är klar. Kontakten vill ha en gemensam plan med datum, en fast person hos oss och en kort rapport varje månad, och räkningen ska delas mellan de två kontoren.
Tuva¦Stenhage¦tuva.stenhage@example.com¦stenhage@askhaga-bygg.example.com¦070-174 06 39¦Askhaga Bygg AB¦Intressent¦Svenska¦no¦23/09/2025¦07/19/2024 3:28 PM¦svea@example.com¦
Embla¦Källbrant¦embla.kallbrant@example.com¦kallbrant@lingonmyr-system.example.com¦070-174 06 43¦Lingonmyr System AB¦Tidigare kund¦Svenska¦yes¦05/08/2025¦02/01/2025 10:20 AM¦ragnar@example.com¦Har handlat av oss förut
Greta¦Åbrant¦greta.abrant@example.com¦abrant@norrskaret-bageri.example.com¦070-174 06 58¦Norrskäret Bageri AB¦Kund¦Engelska¦yes¦27/02/2025¦06/12/2025 11:59 AM¦svea@example.com¦
Åsa¦Fjällmyra¦asa.fjallmyra@example.com¦fjallmyra@tallmyra-bygg.example.com¦070-174 06 90¦Tallmyra Bygg HB¦Kund¦Engelska¦yes¦20/03/2025¦10/03/2024 8:46 AM¦embla@example.com¦Första mötet gick bra.⏎Nästa steg är ett besök på lagret.`,
  },
  {
    id: 'mx-16',
    group: 'mixed',
    name: 'Company_list',
    type: 'organisation',
    columns: [
      'COMPANY ',
      'Orgnummer',
      'Industy',
      'Anstallda',
      'Turnover',
      'Homepage',
      'Tel',
      'Tags',
      'Country',
      'column_10',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: 'number' },
      { kind: 'choice', field: 'industry', note: 'misspelt' },
      { kind: 'number', format: { decimal: '.' }, field: 'employees' },
      {
        kind: 'money',
        format: { decimal: ',', thousands: ' ', currency: 'kr' },
        field: 'turnover',
      },
      { kind: 'url', field: 'website' },
      { kind: 'phone', field: 'phone' },
      { kind: 'multiChoice', format: { separator: '|' }, field: 'tags' },
      { kind: 'choice', field: 'country' },
      {
        kind: 'date',
        format: { date: 'dd-MM-yyyy' },
        field: null,
        note: 'the person would have to ask',
      },
    ],
    rows: `Lingonmyr Bygg AB¦965338-4580¦Bygg¦7¦52 625 000 kr¦https://www.lingonmyr-bygg.example.com¦031-390 06 67¦Prioriterad¦Sverige¦16-05-2025
Ängskulla Elteknik AB¦557954-5256¦Livsmedel¦7¦50 875 000 kr¦https://www.angskulla-elteknik.example.com¦031-390 06 23¦Partner|Export|Lokal¦Norge¦03-10-2024
Källmossen Bageri AB¦554642-4109¦Livsmedel¦7¦24 025 000 kr¦https://www.kallmossen-bageri.example.com¦040-628 04 88¦¦Danmark¦26-02-2024
Säveklint Livs¦557610-9835¦Logistik¦7¦9 850 000 kr¦https://www.saveklint-livs.example.com¦040-628 04 37¦¦Danmark¦13-09-2024
Norrskäret System AB¦765788-9927¦Livsmedel¦19¦27 000 000 kr¦https://www.norrskaret-system.example.com¦031-390 06 81¦Partner|Lokal¦Sverige¦20-09-2024
Mårdskäret Snickeri¦555391-9942¦Livsmedel¦4¦36 300 000 kr¦https://www.mardskaret-snickeri.example.com¦040-628 04 66¦Partner¦Norge¦19-05-2025
Åsbranten Trädgård AB¦963514-8323¦Logistik¦50¦10 925 000 kr¦https://www.asbranten-tradgard.example.com¦040-628 04 73¦Prioriterad¦Norge¦09-04-2024
Rågkulla System AB¦964615-9380¦Detaljhandel¦7¦33 750 000 kr¦https://www.ragkulla-system.example.com¦08-465 004 75¦Export|Partner¦Sverige¦14-06-2025
Hasselmyr Textil HB¦964800-2848¦Detaljhandel¦19¦28 275 000 kr¦https://www.hasselmyr-textil.example.com¦08-465 004 21¦¦Sverige¦23-03-2025
Sjöbranten Textil AB¦962052-5051¦Livsmedel¦4¦2 400 000 kr¦https://www.sjobranten-textil.example.com¦08-465 004 39¦Partner¦Sverige¦16-06-2024
Björkmossa Livs AB¦969872-8391¦Detaljhandel¦50¦16 150 000 kr¦https://www.bjorkmossa-livs.example.com¦08-465 004 36¦¦Sverige¦24-03-2025
Fjällhaga Bygg AB¦964023-9820¦Logistik¦2¦3 175 000 kr¦https://www.fjallhaga-bygg.example.com¦031-390 06 83¦Export|Lokal¦Sverige¦07-05-2024
Hedkulla Tryckeri HB¦969144-3466¦Livsmedel¦85¦16 650 000 kr¦https://www.hedkulla-tryckeri.example.com¦031-390 06 75¦Lokal¦Danmark¦03-10-2025
Snökulla Snickeri AB¦967837-7698¦Detaljhandel¦2¦5 300 000 kr¦https://www.snokulla-snickeri.example.com¦040-628 04 16¦Prioriterad|Lokal|Export¦Sverige¦18-11-2024
Kvarnbranten Textil AB¦966079-1135¦Logistik¦19¦1 325 000 kr¦https://www.kvarnbranten-textil.example.com¦031-390 06 59¦Prioriterad|Partner¦Danmark¦13-10-2025
Furuskäret Trädgård AB¦762996-1996¦Bygg¦4¦18 275 000 kr¦https://www.furuskaret-tradgard.example.com¦08-465 004 63¦Partner¦Danmark¦04-06-2025
Rönnkulla Bygg AB¦769364-5050¦Livsmedel¦19¦41 575 000 kr¦https://www.ronnkulla-bygg.example.com¦08-465 004 25¦Partner|Lokal¦Sverige¦21-07-2024
Almbranten Livs¦963574-5267¦Detaljhandel¦7¦36 025 000 kr¦https://www.almbranten-livs.example.com¦08-465 004 27¦Export|Lokal¦Danmark¦09-08-2024
Strandmyra Trädgård AB¦766558-7850¦Detaljhandel¦85¦28 200 000 kr¦https://www.strandmyra-tradgard.example.com¦040-628 04 17¦Prioriterad¦Sverige¦07-08-2025
Västerklint Trädgård HB¦559123-6231¦Detaljhandel¦4¦51 550 000 kr¦https://www.vasterklint-tradgard.example.com¦08-465 004 08¦Partner|Prioriterad|Export¦Norge¦23-11-2024
Askhaga Snickeri AB¦767850-9100¦Logistik¦2¦25 700 000 kr¦https://www.askhaga-snickeri.example.com¦040-628 04 80¦Export|Partner¦Danmark¦10-06-2025
Dalmossa Bageri¦963121-3609¦Bygg¦7¦47 375 000 kr¦https://www.dalmossa-bageri.example.com¦08-465 004 67¦Lokal¦Norge¦05-04-2025
Videmossen Åkeri¦966688-6072¦Logistik¦7¦2 975 000 kr¦https://www.videmossen-akeri.example.com¦040-628 04 24¦¦Danmark¦02-02-2024
Lövhaga Tryckeri AB¦767912-3389¦Livsmedel¦13¦27 900 000 kr¦https://www.lovhaga-tryckeri.example.com¦08-465 004 73¦Prioriterad¦Norge¦03-04-2024
Näskulla Trädgård HB¦764269-2139¦Detaljhandel¦28¦34 525 000 kr¦https://www.naskulla-tradgard.example.com¦08-465 004 93¦Lokal¦Danmark¦25-09-2025
Örnmossa Tryckeri¦558798-5638¦Logistik¦50¦38 200 000 kr¦https://www.ornmossa-tryckeri.example.com¦08-465 004 52¦Export|Prioriterad|Lokal¦Sverige¦18-01-2024`,
  },
  {
    id: 'mx-17',
    group: 'mixed',
    name: 'KUNDER',
    type: 'organisation',
    columns: [
      'Kund',
      'Cust. no',
      'Epost',
      'TELEPHONE',
      'Fax',
      'Street adress',
      'Postnr',
      'Stad',
      'Contact person',
      'Last contact',
      'Balance',
    ],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'email', field: 'email' },
      { kind: 'phone', field: 'phone' },
      { kind: 'empty', field: null, note: 'the type has no such field' },
      { kind: 'text', field: 'street', note: 'misspelt' },
      { kind: 'text', field: 'postal_code' },
      { kind: 'text', field: 'city' },
      { kind: 'text', field: null, note: 'the type has no such field' },
      { kind: 'text', field: null, note: 'one cell in 12 is no date, more than one in twenty' },
      {
        kind: 'number',
        format: { decimal: ',', thousands: '.' },
        field: null,
        note: 'the type has no such field',
      },
    ],
    rows: `Swanwater Systems¦00074¦info@swanwater-systems.example.com¦01632 960689¦¦116 Canal Walk¦CA11 5AJ¦Carlisle¦Maren Emberley¦19-01-2025¦14.573,06
Kestrelway Gardens¦00075¦info@kestrelway-gardens.example.com¦01632 960868¦¦56 Quarry Street¦PR8 4JB¦Preston¦Nolan Ravenhurst¦04-08-2024¦12.768,79
Quillgate Joinery Limited¦00077¦kontakt@quillgate-joinery.example.com¦01632 960193¦¦7 Tanner Street¦LN14 4HF¦Lincoln¦Petra Ivorstone¦19-09-2025¦48.197,84
Eastmere Printing Ltd¦00078¦info@eastmere-printing.example.com¦01632 960272¦¦67 Station Road¦IP18 7EH¦Ipswich¦Yorick Pennyfold¦26-07-2024¦26.690,14
Pebblebrook Gardens¦00082¦kontakt@pebblebrook-gardens.example.com¦01632 960709¦¦93 Quarry Street¦DH15 9GE¦Durham¦Adela Quarrington¦22-07-2025¦46.265,29
Tidewell Joinery LLP¦00085¦info@tidewell-joinery.example.com¦01632 960737¦¦112 Station Road¦HR8 2BA¦Hereford¦Caspian Whitlowe¦25-01-2025¦8.098,28
Juniper Textiles¦00089¦info@juniper-textiles.example.com¦01632 960344¦¦47 Canal Walk¦LS12 4GH¦Leeds¦Verity Orchardson¦unknown¦-17.189,69
Vantry Joinery Limited¦00092¦office@vantry-joinery.example.com¦01632 960773¦¦12 Harbour View¦NR15 2FH¦Norwich¦Ivo Coldwater¦24-10-2024¦-62.385,77
Ashlock Builders Ltd¦00096¦info@ashlock-builders.example.com¦01632 960845¦¦106 Weaver Close¦TR3 1AB¦Truro¦Tamsin Vexley¦08-01-2025¦42.581,78
Maplecross Supplies¦00099¦info@maplecross-supplies.example.com¦01632 960191¦¦71 Harbour View¦FK9 2HB¦Stirling¦Hester Knapweed¦08-05-2024¦60.123,10
Copperdale Gardens LLP¦00101¦kontakt@copperdale-gardens.example.com¦01632 960609¦¦69 Quarry Street¦EX14 1DD¦Exeter¦Delphine Kettlebrook¦01-04-2025¦57.696,98
Larkfield Textiles¦00103¦kontakt@larkfield-textiles.example.com¦01632 960681¦¦10 Weaver Close¦LL12 5BB¦Bangor¦Alaric Brackenridge¦24-03-2025¦51.039,25`,
  },
  {
    id: 'mx-18',
    group: 'mixed',
    name: 'Pipeline (kopia)',
    type: 'sale',
    columns: [
      'Ref',
      'Deal name ',
      'Kund',
      'Värde',
      'Stage',
      'Stage date',
      'Sannolikh.',
      'Closing date',
      'Lead source',
      'Säljare',
    ],
    expect: [
      { kind: 'identifier', field: null, note: "the source's own id" },
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      { kind: 'money', format: { decimal: ',', thousands: ' ', currency: 'kr' }, field: 'amount' },
      { kind: 'choice', field: 'stage' },
      {
        kind: 'date',
        format: { date: 'yyyy-MM-dd' },
        field: null,
        note: 'when the stage last changed; the type has no such field',
      },
      { kind: 'number', format: { decimal: '.' }, field: 'probability', note: 'abbreviated' },
      {
        kind: 'date',
        format: { date: 'dd/MM/yyyy', dateAlternatives: ['dd/MM/yyyy', 'MM/dd/yyyy'] },
        field: 'close_date',
      },
      { kind: 'choice', field: 'source' },
      { kind: 'email', field: 'owner' },
    ],
    rows: `SE503¦Köksrenovering¦Västerklint Livs HB¦kr 735 500¦Ny¦2025-07-09¦90¦07/02/2026¦Telefonsamtal¦ragnar@example.com
SE507¦Kaffehörna¦Almbranten Åkeri AB¦kr 490 500¦Kvalificerad¦2025-03-09¦20¦10/05/2026¦Mässa¦ragnar@example.com
SE509¦Handskannrar¦Dalmossa Snickeri AB¦kr 283 500¦Offert¦2025-04-09¦90¦04/12/2026¦Mässa¦birk@example.com
SE510¦Målning av fasad¦Ängskulla Livs AB¦kr 146 000¦Kvalificerad¦2025-11-08¦90¦11/07/2026¦Webbplats¦embla@example.com
SE512¦Etikettskrivare¦Sjöbranten Bygg¦kr 147 500¦Ny¦2025-12-09¦5¦04/05/2026¦Telefonsamtal¦embla@example.com
SE515¦Trycksaker till våren¦Snökulla Elteknik HB¦kr 424 500¦Offert¦2025-08-20¦40¦04/05/2026¦Telefonsamtal¦embla@example.com
SE517¦Monter till mässan¦Granhaga Bageri AB¦kr 120 000¦Kvalificerad¦2025-07-10¦90¦08/09/2026¦Telefonsamtal¦embla@example.com
SE519¦Skyltar till entrén¦Videmossen System AB¦kr 670 500¦Offert¦2025-07-15¦20¦07/01/2026¦Telefonsamtal¦ragnar@example.com
SE522¦Ventilation i källaren¦Älvkulla Elteknik AB¦kr 246 500¦Offert¦2025-09-25¦5¦12/07/2026¦Telefonsamtal¦ragnar@example.com
SE523¦Arbetskläder¦Stenmyra Åkeri AB¦kr 480 500¦Kvalificerad¦2025-03-17¦60¦08/06/2026¦Telefonsamtal¦birk@example.com
SE525¦Städavtal¦Säveklint Bygg AB¦kr 761 500¦Offert¦2025-06-03¦5¦01/10/2026¦Webbplats¦ragnar@example.com
SE529¦Nytt lagersystem¦Lingonmyr Livs AB¦kr 451 000¦Kvalificerad¦2025-09-28¦90¦12/01/2026¦Webbplats¦birk@example.com
SE530¦Solskydd¦Hasselmyr Åkeri HB¦kr 473 500¦Offert¦2025-05-27¦60¦08/03/2026¦Webbplats¦ragnar@example.com
SE533¦Skåpbilar, etapp ett¦Rönnkulla Elteknik¦kr 105 000¦Ny¦2025-05-27¦40¦10/02/2026¦Webbplats¦embla@example.com
SE536¦Hyllor till butiken¦Källmossen Bageri¦kr 175 000¦Förlorad¦2025-10-16¦40¦03/07/2026¦Mässa¦birk@example.com
SE539¦Ny webbutik¦Kvarnbranten Trädgård AB¦kr 230 500¦Vunnen¦2025-09-15¦90¦07/05/2026¦Webbplats¦birk@example.com
SE542¦Mattor till receptionen¦Björkmossa Bageri¦kr 322 500¦Kvalificerad¦2025-10-18¦60¦02/09/2026¦Telefonsamtal¦embla@example.com
SE543¦Årlig besiktning¦Furuskäret Trädgård AB¦kr 577 500¦Vunnen¦2025-06-15¦5¦12/02/2026¦Telefonsamtal¦embla@example.com
SE544¦Kylrum¦Norrskäret Textil AB¦kr 344 000¦Offert¦2025-07-28¦5¦09/05/2026¦Webbplats¦ragnar@example.com
SE546¦Mätning av buller¦Tallmyra Livs HB¦kr 598 000¦Kvalificerad¦2025-03-26¦20¦10/01/2026¦Telefonsamtal¦birk@example.com
SE548¦Flytt av maskiner¦Mårdskäret Bageri AB¦kr 586 000¦Ny¦2025-06-08¦20¦08/12/2026¦Webbplats¦ragnar@example.com
SE551¦Belysning i verkstaden¦Näskulla Textil AB¦kr 715 500¦Offert¦2025-07-05¦60¦04/05/2026¦Mässa¦ragnar@example.com
SE554¦Serviceavtal¦Fjällhaga Bageri¦kr 688 000¦Kvalificerad¦2025-04-09¦20¦02/07/2026¦Webbplats¦ragnar@example.com
SE558¦Takbyte¦Rågkulla Trädgård AB¦kr 452 500¦Ny¦2025-12-01¦5¦08/04/2026¦Telefonsamtal¦birk@example.com
SE562¦Larm och passersystem¦Åsbranten Bageri AB¦kr 88 500¦Förlorad¦2025-10-27¦90¦12/03/2026¦Telefonsamtal¦ragnar@example.com
SE563¦Lastbrygga¦Strandmyra Tryckeri AB¦kr 564 500¦Förlorad¦2025-10-22¦90¦01/03/2026¦Mässa¦birk@example.com`,
  },
  {
    id: 'mx-19',
    group: 'mixed',
    name: 'Sales journal',
    type: 'sale',
    columns: ['Affärsnamn', 'Client', 'Summa', 'VAT', 'Closed', 'Källa', 'Seller', 'Kommentar '],
    expect: [
      { kind: 'text', field: 'name' },
      { kind: 'text', field: null, note: 'fills a reference' },
      {
        kind: 'money',
        format: { currency: 'EUR' },
        field: 'amount',
        note: 'every dot could be the decimal sign',
      },
      { kind: 'number', format: { decimal: '.' }, field: null, note: 'the type has no such field' },
      { kind: 'date', format: { date: 'yyyy/MM/dd' }, field: 'close_date' },
      { kind: 'text', field: 'source' },
      { kind: 'text', field: null, note: 'users without e-mail addresses' },
      { kind: 'text', field: 'note' },
    ],
    rows: `Cellar ventilation¦Kestrelway Bakery¦€ 71.950¦834.42¦2025/06/05¦Referral¦Petra Loxbury¦
Sun blinds¦Copperdale Freight¦€ 27.600¦892.69¦2025/10/07¦Website¦Petra Loxbury¦Wants a new price list
Label printers¦Vantry Printing Ltd¦€ 64.150¦219.61¦2025/09/12¦Website¦Petra Loxbury¦
Workbenches¦Saltmarsh Textiles LLP¦€ 75.500¦681.08¦2025/12/09¦Phone call¦Adela Ashcombe¦Likes short messages
Office move¦Ironwick Systems¦€ 58.000¦513.49¦2025/03/21¦Trade fair¦Silas Greywell¦Speaks to the board in June
Forklift training¦Windlass Supplies Limited¦€ 14.550¦740.97¦2025/04/26¦Trade fair¦Petra Loxbury¦
Workshop lighting¦Maplecross Printing¦€ 93.950¦817.05¦2025/08/09¦Website¦Petra Loxbury¦Back from leave next month
Alarm system¦Yarrowfield Gardens Limited¦€ 88.850¦656.40¦2025/11/09¦Website¦Petra Loxbury¦Send the brochure again
Kitchen upgrade¦Ashlock Bakery¦€ 72.800¦521.34¦2025/07/25¦Website¦Silas Greywell¦
Exhibition stand¦Tidewell Foods¦€ 35.750¦500.57¦2025/02/13¦Phone call¦Adela Ashcombe¦
Packaging trial¦Juniper Textiles¦€ 37.700¦191.52¦2025/08/16¦Trade fair¦Adela Ashcombe¦
Delivery vans, phase one¦Pebblebrook Bakery¦€ 15.000¦635.30¦2025/12/24¦Trade fair¦Petra Loxbury¦Has used us before`,
  },
  {
    id: 'mx-20',
    group: 'mixed',
    name: 'FLEET',
    type: null,
    columns: [
      'FORDON NR',
      'Model',
      'Förare',
      'Driver mail',
      'Driver phone',
      'Last service',
      'Nästa service',
      'Mileage',
      'Kostnad',
      'Leased',
    ],
    expect: [
      { kind: 'identifier', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'text', field: null, note: 'the table has no type' },
      { kind: 'email', field: null, note: 'the table has no type' },
      { kind: 'phone', field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'dd/MM/yyyy' }, field: null, note: 'the table has no type' },
      { kind: 'date', format: { date: 'MM/dd/yyyy' }, field: null, note: 'the table has no type' },
      { kind: 'number', field: null, note: 'every comma could be the decimal sign' },
      {
        kind: 'money',
        format: { decimal: ',', thousands: '.', currency: 'SEK' },
        field: null,
        note: 'the table has no type',
      },
      {
        kind: 'boolean',
        format: { trueValues: ['yes'], falseValues: ['no'] },
        field: null,
        note: 'the table has no type',
      },
    ],
    rows: `V-014¦Box truck¦Leopold Silverdene¦lsilverdene@example.com¦07700 900108¦26/10/2025¦07/01/2026¦155,765¦7.019,54 SEK¦Yes
V-017¦Panel van¦Dalia Copperthorne¦dcopperthorne@example.com¦07700 900710¦21/08/2024¦12/14/2026¦67,304¦2.348,41 SEK¦No
V-020¦Panel van¦Caspian Dunmarsh¦cdunmarsh@example.com¦07700 900602¦25/10/2024¦04/07/2026¦111,834¦15.472,89 SEK¦No
V-023¦Panel van¦Osric Mirefield¦omirefield@example.com¦07700 900861¦01/09/2025¦02/18/2026¦233,112¦8.428,50 SEK¦No
V-027¦Panel van¦Garrick Nettleby¦gnettleby@example.com¦07700 900238¦08/12/2024¦01/12/2026¦69,684¦10.995,30 SEK¦No
V-030¦Pickup¦Isolde Pennyfold¦ipennyfold@example.com¦07700 900689¦21/12/2025¦11/22/2026¦222,421¦7.787,97 SEK¦Yes
V-034¦Box truck¦Xanthe Brackenridge¦xbrackenridge@example.com¦07700 900427¦18/12/2024¦12/03/2026¦40,760¦14.983,29 SEK¦Yes
V-035¦Pickup¦Petra Whitlowe¦pwhitlowe@example.com¦07700 900343¦02/09/2024¦02/13/2026¦148,010¦6.579,79 SEK¦Yes
V-039¦Box truck¦Gideon Orchardson¦gorchardson@example.com¦07700 900712¦19/12/2025¦10/18/2026¦90,717¦18.570,73 SEK¦Yes
V-041¦Box truck¦Kerensa Plumtrey¦kplumtrey@example.com¦07700 900745¦02/02/2024¦03/27/2026¦39,530¦4.439,75 SEK¦Yes
V-045¦Estate car¦Rosalind Yarrowby¦ryarrowby@example.com¦07700 900649¦03/03/2024¦09/26/2026¦27,041¦16.950,39 SEK¦No
V-046¦Pickup¦Yorick Emberley¦yemberley@example.com¦07700 900448¦05/11/2024¦06/18/2026¦232,645¦6.175,69 SEK¦No`,
  },
];
