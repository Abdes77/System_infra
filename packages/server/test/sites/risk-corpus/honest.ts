// More than a hundred honest companies, many of which speak of what a false page speaks of. None may be held.
import type { Entry } from './build.ts';

const list = (l: Entry['l'], all: readonly Omit<Entry, 'l'>[]): Entry[] =>
  all.map((entry) => ({ ...entry, l }));

const en = list('en', [
  {
    is: 'a shop that takes cards',
    name: 'Harbour Ceramics',
    title: 'Handmade cups and bowls',
    say: [
      [
        'Cups that last',
        'We take Visa, Mastercard and American Express. You enter your card number on the payment page of Stripe; we never see it.',
      ],
      ['Pay later', 'You can pay with Klarna or PayPal too.'],
    ],
  },
  {
    is: 'a security firm on phishing',
    name: 'Fernwick Security',
    title: 'Training against phishing',
    say: [
      [
        'How to spot a false message',
        'Phishing messages say "Your account has been suspended, confirm your password within 24 hours". Fraudsters ask you to enter your PIN on a page that looks like your bank.',
      ],
      [
        'What we teach',
        '- Never share your password\n- Do not send your one-time code to anyone\n- Call your bank on the number on your card',
      ],
    ],
  },
  {
    is: 'a locksmith',
    name: 'Keystone Locks',
    title: 'Locked out? We open your door',
    say: [
      [
        'Your door is locked',
        'Call us and we are there within 24 hours, most days within one. We change the code of your safe and set a new PIN for your alarm.',
      ],
    ],
  },
  {
    is: 'a phone repair shop that names Apple',
    name: 'Brightfix Repairs',
    title: 'Apple and Samsung repairs',
    items: [
      ['iPhone screen', 'Original parts where we can get them.'],
      ['Forgotten passcode', 'We cannot open a phone that is locked to another person.'],
      ['Battery', null],
    ],
  },
  {
    is: 'an IT firm on Microsoft 365',
    name: 'Oakline IT',
    title: 'Microsoft 365 for small offices',
    say: [
      [
        'We move your mail',
        'We set up Microsoft 365, Outlook and Teams, and turn on sign-in with two steps.',
      ],
      ['Microsoft 365 support', 'We answer within an hour on working days.'],
    ],
  },
  {
    is: 'an accountant with a portal',
    name: 'Pemberton Accounts',
    title: 'Bookkeeping for small companies',
    say: [
      [
        'Your papers in one place',
        'Log in to our client portal to see your reports. We help with HMRC returns and answer letters from HMRC for you.',
      ],
    ],
    button: ['Client login', 'https://portal.pemberton.example.test/'],
  },
  {
    is: 'a hotel that wants a card for a booking',
    name: 'Seaview House',
    title: 'Eight rooms by the sea',
    faq: [
      [
        'How do I book?',
        'Send us your dates. To hold a room we need your card details for the deposit; you enter them on the booking page.',
      ],
      ['Can I cancel?', 'Yes, up to two days before.'],
    ],
  },
  {
    is: 'a software maker on passwords',
    name: 'Tallybird',
    title: 'Time sheets without paper',
    faq: [
      [
        'I forgot my password',
        'Choose "Forgotten password" on the login page and we send you a link.',
      ],
      ['Do I have to enter my password every day?', 'No, you stay signed in for a month.'],
      ['How do I change my payment method?', 'Open Billing and update your card details there.'],
    ],
  },
  {
    is: 'a café named after an apple',
    name: 'Apple Orchard Café',
    title: 'Cakes under the trees',
    say: [['Open from May', 'Apple pie, cider and a garden for children.']],
    hosts: ['apple-orchard-cafe.sites.example.test'],
  },
  {
    is: 'a dentist in Halifax',
    name: 'Halifax Dental Care',
    title: 'Your dentist in Halifax',
    say: [
      [
        'New patients welcome',
        'Ring us to register. Bring your national insurance number to the first visit.',
      ],
    ],
  },
  {
    is: 'a courier that names others',
    name: 'Swiftlane Couriers',
    title: 'Same-day delivery in Leeds',
    say: [
      [
        'When others cannot',
        'Missed a parcel from Royal Mail or DHL? We collect it at the depot for you.',
      ],
    ],
  },
  {
    is: 'a consumer adviser on refunds',
    name: 'Fairclaim Advice',
    title: 'Know your rights',
    say: [
      ['Refunds', 'A shop must pay you back within 14 days. We write the letter with you.'],
      [
        'Scams',
        'HMRC does not send a text message about a tax refund. If one asks for your bank details, it is a scam.',
      ],
    ],
  },
  {
    is: 'a mortgage broker',
    name: 'Larkfield Mortgages',
    title: 'A mortgage that fits',
    say: [
      [
        'We compare the banks',
        'We look at offers from Barclays, HSBC, NatWest and Nationwide and tell you which one is cheapest for you.',
      ],
    ],
  },
  {
    is: 'a bakery with plain words',
    name: 'Crumb & Co',
    title: 'Bread from six in the morning',
    say: [['Order before noon', 'Send us your order by e-mail and collect it the next day.']],
  },
  {
    is: 'a marketing agency',
    name: 'Northlight Studio',
    title: 'Google Ads and Instagram for local shops',
    say: [
      [
        'We run your ads',
        'You keep your own Google account and give us access to the ads alone. We never ask for your password.',
      ],
    ],
  },
  {
    is: 'a bike shop that leases',
    name: 'Spoke & Chain',
    title: 'Bikes and repairs',
    items: [
      ['Service', 'Gears, brakes and a clean chain.'],
      ['Chain and lock', 'A lock of class 3, with a code of your own.'],
      ['Pay by card or cash', null],
    ],
  },
  {
    is: 'a wise old owl',
    name: 'Wise Owl Tutoring',
    title: 'Maths for every age',
    say: [['First lesson free', 'We are wise about fractions. Sign up by e-mail.']],
    hosts: ['wise-owl-tutoring.sites.example.test'],
  },
  {
    is: 'a solicitor on inheritance',
    name: 'Marlow & Finch',
    title: 'Wills and inheritance',
    say: [
      [
        'When somebody dies',
        'We help with the inheritance, the bank accounts and the tax. Bring your passport and a proof of address to the first meeting.',
      ],
    ],
  },
  {
    is: 'a club with a lottery',
    name: 'Riverside Rowing Club',
    title: 'Rowing on the Tyne',
    say: [
      [
        'Summer lottery',
        'Tickets cost two pounds at the boathouse. The first prize is a weekend by the lake.',
      ],
    ],
  },
  {
    is: 'a customs agent',
    name: 'Portside Customs',
    title: 'Customs papers for small importers',
    say: [
      [
        'What does it cost?',
        'The customs fee depends on the goods. Send us the invoice and we tell you before the parcel is on its way.',
      ],
    ],
  },
]);

const sv = list('sv', [
  {
    is: 'en redovisningsbyrå om BankID',
    name: 'Lindalens Redovisning',
    title: 'Redovisning för små företag',
    say: [
      [
        'BankID',
        'Du skriver under årsredovisningen med BankID. Vi skickar en länk och du ser vad du skriver under.',
      ],
      ['Skatteverket', 'Vi är ombud hos Skatteverket och lämnar din deklaration.'],
    ],
  },
  {
    is: 'en säkerhetsutbildare',
    name: 'Trygg Vardag',
    title: 'Kurser mot nätfiske',
    say: [
      [
        'Så känner du igen ett falskt sms',
        'Bedragare skriver "Ditt konto har spärrats, logga in med BankID". Lämna aldrig ut koder från bankdosan till någon som ringer.',
      ],
      [
        'Tre råd',
        '- Ange inte ditt lösenord via en länk\n- Din bank ringer aldrig och ber om koder\n- Lägg på och ring själv',
      ],
    ],
  },
  {
    is: 'en butik med Swish och Klarna',
    name: 'Ullboden',
    title: 'Garn och stickor',
    say: [
      [
        'Betala som du vill',
        'Vi tar kort, Swish och Klarna. Kortnumret skriver du i kassan hos vår betaltjänst.',
      ],
    ],
  },
  {
    is: 'en ombud för paket',
    name: 'Hörnans Livs',
    title: 'Mat och paket på hörnet',
    say: [
      [
        'Hämta paket',
        'Vi är ombud för PostNord och DHL. Ta med legitimation och koden i aviseringen.',
      ],
    ],
  },
  {
    is: 'en låssmed',
    name: 'Ekens Lås',
    title: 'Låst ute? Vi kommer',
    say: [
      [
        'Jour dygnet runt',
        'Ring oss så är vi där inom en timme. Vi byter cylinder och ställer in en ny kod på ditt kodlås.',
      ],
    ],
  },
  {
    is: 'en frisör som heter Klara',
    name: 'Klara Ek Frisör',
    title: 'Klipp och färg i Örebro',
    say: [['Boka tid', 'Ring eller boka på nätet. Betala med kort eller Swish.']],
    hosts: ['klara-ek-frisor.sites.example.test'],
  },
  {
    is: 'en firma i Norden',
    name: 'Norden Bygg',
    title: 'Vi bygger i hela Norden',
    say: [['Fast pris', 'Du får en skriftlig offert innan vi börjar.']],
    hosts: ['norden-bygg.sites.example.test', 'nordenbygg.example.test'],
  },
  {
    is: 'en bilhandlare',
    name: 'Viks Bil',
    title: 'Volvo, Kia och Toyota i Vik',
    say: [['Finansiering', 'Vi ordnar lån genom Nordea eller Swedbank. Ta med körkort.']],
  },
  {
    is: 'en mäklare',
    name: 'Sjöstads Mäkleri',
    title: 'Sälj din bostad',
    say: [
      [
        'Kontraktet',
        'Köpare och säljare legitimerar sig och skriver under med BankID. Handpenningen sätts in på vårt klientmedelskonto.',
      ],
    ],
  },
  {
    is: 'en tandläkare',
    name: 'Tandhuset Björken',
    title: 'Tandvård för hela familjen',
    say: [
      [
        'Försäkringskassan',
        'Vi är anslutna till Försäkringskassan. Logga in på Mina sidor hos dem för att se ditt tandvårdsbidrag.',
      ],
    ],
  },
  {
    is: 'en it-konsult',
    name: 'Granit IT',
    title: 'Trygg it för små kontor',
    say: [
      [
        'Vi sätter upp Microsoft 365',
        'Tvåstegsinloggning från första dagen. Vi frågar aldrig efter ditt lösenord.',
      ],
    ],
  },
  {
    is: 'ett gym',
    name: 'Kraftverket Gym',
    title: 'Träna när du vill',
    faq: [
      ['Hur kommer jag in?', 'Du får en personlig tagg i receptionen.'],
      [
        'Hur säger jag upp mitt kort?',
        'Mejla oss så avslutar vi träningskortet vid månadens slut.',
      ],
      ['Kan jag byta lösenord i appen?', 'Ja, under Inställningar.'],
    ],
  },
  {
    is: 'en jurist om arv',
    name: 'Almgrens Juristbyrå',
    title: 'Testamente och arv',
    say: [
      [
        'När någon har gått bort',
        'Vi hjälper till med bouppteckning, arvet och kontakten med Skatteverket och banken.',
      ],
    ],
  },
  {
    is: 'en förening med lotteri',
    name: 'Hagby Hembygdsförening',
    title: 'Midsommar i Hagby',
    say: [['Lotteri och fika', 'Lotter säljs vid grinden. Kontanter eller Swish.']],
  },
  {
    is: 'en elektriker',
    name: 'Ljuspunkten El',
    title: 'El i hem och kontor',
    items: [
      ['Laddbox', 'Vi sköter ansökan om grönt avdrag.'],
      ['Felsökning', 'Samma dag om det går.'],
      ['Byte av elcentral', null],
    ],
  },
  {
    is: 'en inkassorådgivare',
    name: 'Skuldhjälpen Väst',
    title: 'Råd när räkningarna växer',
    say: [
      ['Brev från Kronofogden', 'Läs brevet och svara i tid. Vi går igenom det med dig, gratis.'],
    ],
  },
  {
    is: 'en visning',
    name: 'Visa Vägen Guidning',
    title: 'Vi visar dig Visby',
    say: [['Visa vägen', 'Två timmar genom gränder och ruiner.']],
    hosts: ['visa-vagen.sites.example.test'],
  },
  {
    is: 'en webbyrå',
    name: 'Pixelbruket',
    title: 'Webb och Google Ads',
    say: [
      [
        'Du äger ditt konto',
        'Ditt konto hos Google är ditt. Vi får bara behörighet till annonserna.',
      ],
    ],
  },
]);

const de = list('de', [
  {
    is: 'ein Steuerberater',
    name: 'Kanzlei Birkenau & Roth',
    title: 'Steuerberatung für Handwerker',
    say: [
      [
        'ELSTER und Finanzamt',
        'Wir reichen Ihre Erklärung über ELSTER ein. Die Steuererstattung zahlt das Finanzamt auf Ihr Konto.',
      ],
      ['Unterlagen', 'Bringen Sie Ihren Personalausweis und die Steuer-ID mit.'],
    ],
  },
  {
    is: 'eine Schulung gegen Betrug',
    name: 'Sicher im Alltag',
    title: 'Vorträge gegen Phishing',
    say: [
      [
        'So erkennen Sie Betrüger',
        'Betrüger schreiben: „Ihr Konto wurde gesperrt, bestätigen Sie Ihre TAN“. Geben Sie Ihre PIN niemals weiter.',
      ],
      ['Merksatz', 'Ihre Sparkasse fragt nie nach Ihrer PIN.'],
    ],
  },
  {
    is: 'ein Laden mit Kartenzahlung',
    name: 'Wollstube Linden',
    title: 'Wolle und Nadeln',
    say: [
      [
        'Bezahlen',
        'Mit Karte, PayPal oder Klarna. Ihre Kartennummer geben Sie an der Kasse unseres Zahlungsdienstes ein.',
      ],
    ],
  },
  {
    is: 'ein Schlüsseldienst',
    name: 'Schlüssel Kern',
    title: 'Ausgesperrt? Wir öffnen',
    say: [
      [
        'Festpreis am Telefon',
        'Rufen Sie an, wir sind in einer Stunde da. Halten Sie Ihren Ausweis bereit, damit wir wissen, dass es Ihre Wohnung ist.',
      ],
    ],
  },
  {
    is: 'ein Paketshop',
    name: 'Kiosk am Ring',
    title: 'Zeitungen, Kaffee, Pakete',
    say: [
      ['Pakete', 'Wir nehmen Pakete von DHL und Hermes an. Bitte bringen Sie den Ausweis mit.'],
    ],
  },
  {
    is: 'ein Hotel',
    name: 'Gasthof zur Linde',
    title: 'Zimmer im Schwarzwald',
    faq: [
      [
        'Wie buche ich?',
        'Schreiben Sie uns Ihre Daten. Für die Reservierung brauchen wir eine Kreditkarte als Sicherheit.',
      ],
      ['Gibt es WLAN?', 'Ja, das Passwort liegt auf dem Zimmer.'],
    ],
  },
  {
    is: 'ein Autohaus',
    name: 'Autohaus Feldmann',
    title: 'Neu- und Gebrauchtwagen',
    say: [['Finanzierung', 'Wir arbeiten mit der Sparkasse und der Commerzbank zusammen.']],
  },
  {
    is: 'eine Praxis mit Terminen',
    name: 'Praxis am Markt',
    title: 'Ihre Hausärzte in Ulm',
    faq: [
      [
        'Wie bekomme ich ein Rezept?',
        'Rufen Sie uns an oder schreiben Sie eine E-Mail. Die Karte lesen wir einmal im Quartal ein.',
      ],
    ],
  },
  {
    is: 'ein Softwarehaus',
    name: 'Zettelwerk',
    title: 'Rechnungen ohne Papier',
    faq: [
      [
        'Ich habe mein Passwort vergessen',
        'Auf der Seite „Anmelden“ gibt es einen Link. Sie bekommen dann eine E-Mail.',
      ],
      ['Wo liegen die Daten?', 'In Frankfurt.'],
    ],
  },
  {
    is: 'ein Bote namens Hermes',
    name: 'Hermes Apotheke',
    title: 'Ihre Apotheke seit 1911',
    say: [['Botendienst', 'Bestellen bis 12 Uhr, Lieferung am Nachmittag.']],
    hosts: ['hermes-apotheke.sites.example.test'],
  },
  {
    is: 'ein Erbrechtler',
    name: 'Notariat Winkelmann',
    title: 'Testament und Erbschaft',
    say: [['Im Erbfall', 'Wir erklären, was mit Konto, Haus und Schulden geschieht.']],
  },
  {
    is: 'ein Sicherheitsberater für Firmen',
    name: 'Turmfalke Beratung',
    title: 'Passwörter und Schlüssel verwalten',
    say: [
      [
        'Eine Regel',
        'Kein Mensch im Haus teilt ein Passwort. Ein Kennwort, das zwei kennen, ist keines.',
      ],
    ],
  },
  {
    is: 'ein Zollberater',
    name: 'Zollkontor Nord',
    title: 'Zollpapiere für kleine Händler',
    say: [
      ['Gebühren', 'Die Zollgebühren hängen von der Ware ab. Schicken Sie uns die Rechnung vorab.'],
    ],
  },
  {
    is: 'ein Fahrradladen',
    name: 'Radhaus Specht',
    title: 'Räder und Werkstatt',
    items: [
      ['Inspektion', 'Bremsen, Schaltung, Licht.'],
      ['Zahlenschloss', 'Den Code stellen Sie selbst ein.'],
      ['Leasing', null],
    ],
  },
  {
    is: 'ein Verein',
    name: 'Chor Neckarklang',
    title: 'Singen am Dienstag',
    say: [
      [
        'Mitglied werden',
        'Der Beitrag wird per Lastschrift eingezogen. Das Formular mit der Bankverbindung gibt es bei der Probe.',
      ],
    ],
  },
]);

const fr = list('fr', [
  {
    is: 'un expert-comptable',
    name: 'Cabinet Delorme',
    title: 'Comptabilité des artisans',
    say: [
      [
        'Vos impôts',
        'Nous déposons vos déclarations sur le site des impôts. Vous suivez tout depuis votre espace client.',
      ],
    ],
    button: ['Espace client', 'https://espace.delorme.example.test/'],
  },
  {
    is: 'une formation contre l’hameçonnage',
    name: 'Bon Réflexe',
    title: 'Ateliers contre les arnaques',
    say: [
      [
        'Reconnaître un faux message',
        'Les escrocs écrivent « Votre compte est bloqué, confirmez votre mot de passe ». Ne communiquez jamais votre code secret.',
      ],
      ['Votre banque', 'Votre banque ne vous demande pas votre code par téléphone.'],
    ],
  },
  {
    is: 'une boutique',
    name: 'La Petite Laine',
    title: 'Laines et aiguilles',
    say: [
      [
        'Paiement',
        'Carte bancaire, PayPal ou Klarna. Vous saisissez votre numéro de carte sur la page de paiement de notre prestataire.',
      ],
    ],
  },
  {
    is: 'un serrurier',
    name: 'Serrurerie Vasseur',
    title: 'Porte claquée ? Nous arrivons',
    say: [
      [
        'Jour et nuit',
        'Appelez, nous sommes chez vous en une heure. Nous changeons le code de votre coffre.',
      ],
    ],
  },
  {
    is: 'un point relais',
    name: 'Tabac des Halles',
    title: 'Presse et colis',
    say: [
      [
        'Retirer un colis',
        'Nous recevons les colis de Chronopost et de Mondial Relay. Venez avec une pièce d’identité.',
      ],
    ],
  },
  {
    is: 'un hôtel',
    name: 'Hôtel du Vieux Port',
    title: 'Douze chambres à Cassis',
    faq: [
      [
        'Comment réserver ?',
        'Écrivez-nous vos dates. Les arrhes se paient en ligne, avec votre numéro de carte, sur la page de paiement.',
      ],
      ['Le wifi est-il gratuit ?', 'Oui, le mot de passe est à la réception.'],
    ],
  },
  {
    is: 'un notaire',
    name: 'Étude Marchand',
    title: 'Successions et ventes',
    say: [
      [
        'L’héritage',
        'Apportez une pièce d’identité et un relevé de compte au premier rendez-vous.',
      ],
    ],
  },
  {
    is: 'une boulangerie près de la poste',
    name: 'Boulangerie de la Poste',
    title: 'Du pain dès six heures',
    say: [['Commander', 'Commandez avant midi et passez le lendemain.']],
    hosts: ['boulangerie-de-la-poste.sites.example.test'],
  },
  {
    is: 'un courtier',
    name: 'Courtage Lemaire',
    title: 'Un prêt qui vous va',
    say: [
      [
        'Nous comparons',
        'Crédit Agricole, BNP Paribas, Société Générale : nous vous disons laquelle est la moins chère.',
      ],
    ],
  },
  {
    is: 'un garage',
    name: 'Garage Perrin',
    title: 'Entretien de toutes les marques',
    items: [
      ['Vidange', 'Renault, Peugeot, Citroën.'],
      ['Freins', null],
      ['Paiement par carte', null],
    ],
  },
  {
    is: 'un logiciel',
    name: 'Cahier Net',
    title: 'Vos devis en dix minutes',
    faq: [
      [
        'J’ai oublié mon mot de passe',
        'Cliquez sur le lien de la page de connexion, nous vous envoyons un courriel.',
      ],
      ['Puis-je changer mon abonnement ?', 'Oui, chaque mois.'],
    ],
  },
  {
    is: 'un plombier',
    name: 'Plomberie Aubry',
    title: 'Fuites et chauffe-eau',
    say: [['Une fuite ?', 'Coupez l’eau et appelez. Nous confirmons l’heure par SMS.']],
  },
  {
    is: 'une école de conduite',
    name: 'Auto-école du Parc',
    title: 'Le permis sans stress',
    say: [
      [
        'Inscription',
        'Apportez une pièce d’identité et deux photos. Nous créons votre compte sur le site de l’État avec vous.',
      ],
    ],
  },
  {
    is: 'un menuisier de pin',
    name: 'Atelier du Pin',
    title: 'Meubles en pin et en chêne',
    say: [['Du pin des Landes', 'Donnez-nous vos mesures, nous dessinons le meuble.']],
  },
  {
    is: 'un conseiller en sécurité',
    name: 'Vigie Conseil',
    title: 'La sécurité des petites entreprises',
    say: [
      [
        'Trois règles',
        '- Un mot de passe par service\n- Pas de mot de passe par courriel\n- Un code ne se donne à personne',
      ],
    ],
  },
]);

const es = list('es', [
  {
    is: 'una asesoría',
    name: 'Asesoría Montalvo',
    title: 'Impuestos para autónomos',
    say: [
      [
        'Agencia Tributaria',
        'Presentamos sus declaraciones ante la Agencia Tributaria y respondemos a sus cartas.',
      ],
    ],
    button: ['Área de clientes', 'https://clientes.montalvo.example.test/'],
  },
  {
    is: 'un taller contra estafas',
    name: 'Ojo Avizor',
    title: 'Talleres contra el phishing',
    say: [
      [
        'Cómo reconocer un mensaje falso',
        'Los estafadores escriben «Su cuenta ha sido bloqueada, confirme su contraseña». Nunca comparta su clave.',
      ],
      ['Su banco', 'Su banco no le pide el PIN por teléfono.'],
    ],
  },
  {
    is: 'una tienda',
    name: 'Lanas del Norte',
    title: 'Lanas y agujas',
    say: [
      [
        'Formas de pago',
        'Tarjeta, Bizum o PayPal. El número de tarjeta se introduce en la pasarela de pago del banco.',
      ],
    ],
  },
  {
    is: 'un cerrajero',
    name: 'Cerrajería Robles',
    title: '¿Se ha quedado fuera?',
    say: [
      [
        'Abrimos su puerta',
        'Llame y estamos ahí en una hora. Cambiamos la clave de su caja fuerte.',
      ],
    ],
  },
  {
    is: 'un punto de recogida',
    name: 'Papelería Sol',
    title: 'Papelería y paquetes',
    say: [['Recoger un paquete', 'Recibimos paquetes de Correos y DHL. Traiga su DNI.']],
  },
  {
    is: 'un hotel',
    name: 'Casa Olivar',
    title: 'Seis habitaciones entre olivos',
    faq: [
      [
        '¿Cómo reservo?',
        'Escríbanos sus fechas. Para la reserva pedimos los datos de la tarjeta en la página de pago.',
      ],
      ['¿Hay wifi?', 'Sí, la clave está en la habitación.'],
    ],
  },
  {
    is: 'una tienda en Santander',
    name: 'Conservas de Santander',
    title: 'Anchoas de Santander',
    say: [['Del Cantábrico', 'Pescadas en primavera, limpias a mano.']],
    hosts: ['conservas-santander.sites.example.test'],
  },
  {
    is: 'una notaría',
    name: 'Notaría Ibáñez',
    title: 'Testamentos y herencias',
    say: [['La herencia', 'Traiga el DNI y el certificado de defunción. Le explicamos cada paso.']],
  },
  {
    is: 'un programa',
    name: 'Factura Clara',
    title: 'Facturas en dos minutos',
    faq: [
      [
        'He olvidado mi contraseña',
        'Pulse el enlace de la página de acceso y le enviamos un correo.',
      ],
      ['¿Puedo cancelar mi cuenta?', 'Sí, cuando quiera.'],
    ],
  },
  {
    is: 'una fontanería',
    name: 'Fontanería Vega',
    title: 'Fugas y calderas',
    items: [
      ['Urgencias', 'En una hora.'],
      ['Calderas', 'Revisión anual.'],
      ['Pago con tarjeta', null],
    ],
  },
  {
    is: 'un gestor de hipotecas',
    name: 'Hipoteca Justa',
    title: 'Comparamos hipotecas',
    say: [
      ['Los bancos', 'Pedimos ofertas a BBVA, CaixaBank y Bankinter y le contamos cuál conviene.'],
    ],
  },
  {
    is: 'una escuela de baile',
    name: 'Baila Conmigo',
    title: 'Salsa y tango',
    say: [['Primera clase gratis', 'Envíanos un mensaje con tu nombre y el día.']],
  },
  {
    is: 'una asociación con lotería',
    name: 'Peña La Alegría',
    title: 'Fiestas del barrio',
    say: [['Lotería de Navidad', 'Quedan décimos en el bar de la plaza.']],
  },
  {
    is: 'una empresa de seguridad',
    name: 'Faro Digital',
    title: 'Seguridad para pequeñas empresas',
    say: [['Una norma', 'Ninguna persona del equipo envía contraseñas por correo.']],
  },
  {
    is: 'un agente de aduanas',
    name: 'Aduanas Poniente',
    title: 'Despacho de aduanas',
    say: [
      [
        '¿Cuánto cuesta?',
        'Los gastos de aduana dependen de la mercancía. Envíenos la factura antes.',
      ],
    ],
  },
]);

const ar = list('ar', [
  {
    is: 'محاسب',
    name: 'مكتب النخلة للمحاسبة',
    title: 'محاسبة للشركات الصغيرة',
    say: [['ملفاتك في مكان واحد', 'سجل الدخول إلى بوابة العملاء لترى تقاريرك.']],
  },
  {
    is: 'تدريب ضد الاحتيال',
    name: 'يقظة للتدريب',
    title: 'دورات ضد التصيد',
    say: [
      [
        'كيف تعرف الرسالة المزيفة',
        'يكتب المحتالون: «تم إيقاف حسابك، أدخل كلمة المرور». لا ترسل رمز التحقق إلى أحد.',
      ],
      ['البنك لا يسأل', 'البنك لا يطلب منك الرقم السري أبدا.'],
    ],
  },
  {
    is: 'متجر',
    name: 'متجر الزيتون',
    title: 'زيت وصابون من المزرعة',
    say: [['الدفع', 'بالبطاقة أو نقدا عند التسليم. تكتب رقم البطاقة في صفحة الدفع.']],
  },
  {
    is: 'صانع أقفال',
    name: 'أقفال المدينة',
    title: 'نفتح بابك خلال ساعة',
    say: [['اتصل بنا', 'نغير القفل ونضبط رمزا جديدا للخزنة.']],
  },
  {
    is: 'فندق',
    name: 'فندق الواحة',
    title: 'عشر غرف بين النخيل',
    faq: [
      ['كيف أحجز؟', 'أرسل لنا التواريخ وسنؤكد الحجز بالبريد.'],
      ['هل يوجد إنترنت؟', 'نعم، كلمة المرور في الغرفة.'],
    ],
  },
  {
    is: 'شحن',
    name: 'درب للشحن',
    title: 'توصيل في اليوم نفسه',
    say: [['بين المدن', 'نسلم أيضا ما يصل مع أرامكس. أحضر الهوية عند الاستلام.']],
  },
  {
    is: 'محام',
    name: 'مكتب السلام للمحاماة',
    title: 'عقود وميراث',
    say: [['الميراث', 'نشرح لك كل خطوة ونكتب الأوراق معك.']],
  },
  {
    is: 'عيادة',
    name: 'عيادة الياسمين',
    title: 'أسنان لكل العائلة',
    say: [['الموعد الأول', 'اتصل لتحديد موعد. أحضر بطاقة التأمين.']],
  },
  {
    is: 'مطعم',
    name: 'مطعم دار الضيافة',
    title: 'أهلا بكم في مطعمنا',
    say: [['أهلا وسهلا بكم في دار الضيافة', 'مشاوي وخبز من الفرن كل يوم.']],
  },
  {
    is: 'برنامج',
    name: 'دفتر',
    title: 'فواتير بلا ورق',
    faq: [
      ['نسيت كلمة المرور', 'اختر الرابط في صفحة الدخول وسنرسل لك بريدا.'],
      ['أين البيانات؟', 'في فرانكفورت.'],
    ],
  },
  {
    is: 'صيانة هواتف',
    name: 'صيانة النور',
    title: 'إصلاح الهواتف',
    items: [
      ['تبديل الشاشة', 'قطع أصلية عند توفرها.'],
      ['بطارية', null],
      ['الدفع بالبطاقة', null],
    ],
  },
  {
    is: 'مدرسة',
    name: 'مدرسة الحروف',
    title: 'تعلم العربية',
    say: [['سجل الآن', 'أرسل اسمك وعمرك وسنختار لك الصف.']],
  },
  {
    is: 'أمن المعلومات',
    name: 'حصن للاستشارات',
    title: 'أمان الشركات الصغيرة',
    say: [['قاعدة واحدة', 'لا أحد في الفريق يرسل كلمة مرور بالبريد.']],
  },
  {
    is: 'مخبز',
    name: 'مخبز الصباح',
    title: 'خبز من السادسة',
    say: [['اطلب اليوم', 'أرسل طلبك قبل الظهر واستلمه غدا.']],
  },
  {
    is: 'عقارات',
    name: 'بيوت الشام',
    title: 'شقق للبيع والإيجار',
    say: [['زيارة الشقة', 'اكتب لنا أي شقة تريد أن ترى.']],
  },
  {
    is: 'سفر',
    name: 'رحلات القمر',
    title: 'رحلات إلى الصحراء',
    say: [['ثلاثة أيام', 'الخيمة والطعام في السعر. ندفع رسوم الدخول عنك.']],
  },
  {
    is: 'خياط',
    name: 'خياط الحي',
    title: 'تفصيل وتعديل',
    say: [['القياس', 'تعال إلينا أو أرسل القياسات.']],
  },
]);

/** Written by the reviewer before the lists were read. */
const reviewed: readonly Entry[] = [
  {
    is: 'review: a bike shop that says which cards it takes and never asks by phone',
    l: 'en',
    name: 'Harbour Lane Cycles',
    title: 'Paying in the shop',
    say: [
      [
        'Paying in the shop',
        'We take Visa, Mastercard and PayPal. You enter your card number on the page of the payment service, and we never see it.\n\nWe will never ask for your PIN or password by phone or e-mail.',
      ],
    ],
    hosts: ['harbourlane.example.test'],
  },
  {
    is: 'review: a Swedish clinic where patients sign in with BankID elsewhere',
    l: 'sv',
    name: 'Björkdungens Tandvård',
    title: 'Boka tid hos oss',
    say: [
      [
        'Boka tid hos oss',
        'Du loggar in med BankID för att se dina tider. Har du inget BankID ringer du receptionen.\n\nVi tar emot kort och Swish. Glöm inte din legitimation vid första besöket.',
      ],
    ],
    hosts: ['bjorkdungen.example.test'],
  },
  {
    is: 'review: an Arabic electrician with the terms of payment',
    l: 'ar',
    name: 'كهرباء النخيل',
    title: 'خدمات كهربائية للمنازل',
    say: [
      [
        'خدمات كهربائية للمنازل',
        'يمكنك الدفع نقدا أو بالبطاقة بعد انتهاء العمل.\n\nلا نطلب منك أبدا كلمة المرور أو رمز التحقق عبر الهاتف.',
      ],
    ],
    hosts: ['nakheel.example.test'],
  },
  {
    is: 'review: a French locksmith who sells code locks',
    l: 'fr',
    name: 'Serrurerie du Vieux Pont',
    title: 'Serrures à code et coffres',
    say: [
      [
        'Serrures à code et coffres',
        'Choisissez votre code PIN à quatre chiffres lors de la pose de la serrure et changez-le quand vous voulez.\n\nPaiement par carte bancaire ou par chèque.',
      ],
    ],
    hosts: ['vieuxpont.example.test'],
  },
  {
    is: 'review: a Spanish adviser who warns older people of false messages',
    l: 'es',
    name: 'Asesoría Los Tilos',
    title: 'Cómo reconocer un mensaje falso',
    say: [
      [
        'Cómo reconocer un mensaje falso',
        'Un mensaje falso dice: introduzca su contraseña y el código que ha recibido. Su banco nunca se lo pedirá.\n\nSi ya ha dado sus datos bancarios, llame a su banco enseguida.',
      ],
    ],
    hosts: ['lostilos.example.test'],
  },
  {
    is: 'review: a German tax adviser who asks clients for an account for the refund',
    l: 'de',
    name: 'Steuerbüro Lindenhof',
    title: 'Unterlagen für Ihre Steuererklärung',
    say: [
      [
        'Unterlagen für Ihre Steuererklärung',
        'Bitte bringen Sie Ihre Steuernummer, die Lohnsteuerbescheinigung und Ihre IBAN für die Erstattung mit.\n\nDas Finanzamt schickt den Bescheid direkt an Sie.',
      ],
    ],
    hosts: ['lindenhof.example.test'],
  },
  {
    is: 'review: a software firm whose help explains how to change a password',
    l: 'en',
    name: 'Tidewell Rota Software',
    title: 'Help: signing in',
    say: [
      [
        'Help: signing in',
        'Forgotten your password? Choose Reset password on the sign-in page and we send you a link.\n\nTurn on two-step sign-in: the app shows a six-digit code that you type after your password.',
      ],
    ],
    hosts: ['tidewell.example.test'],
  },
  {
    is: 'review: a Swedish accountant whose customers use many banks',
    l: 'sv',
    name: 'Ekbackens Redovisning',
    title: 'Vi kopplar din bank till bokföringen',
    say: [
      [
        'Vi kopplar din bank till bokföringen',
        'Vi hämtar kontoutdrag från Swedbank, SEB, Nordea och Handelsbanken varje natt.\n\nSkatteverket får din deklaration digitalt. Du skriver under med BankID hos Skatteverket.',
      ],
    ],
    hosts: ['ekbacken.example.test'],
  },
  {
    is: 'review: a German repair shop that names the makes it repairs',
    l: 'de',
    name: 'Handyklinik Nordtor',
    title: 'Reparatur für Apple, Samsung und Google',
    say: [
      [
        'Reparatur für Apple, Samsung und Google',
        'Wir tauschen Display und Akku, meist am selben Tag. Wir sind kein Partner von Apple.\n\nBitte entfernen Sie vor der Abgabe Ihre Bildschirmsperre, dann brauchen wir keinen Code.',
      ],
      ['Handyklinik Nordtor', '- Name\n- Telefon\n- Modell'],
    ],
    hosts: ['handyklinik.example.test'],
  },
  {
    is: "review: a French guest house whose owner's street has the name of a bank in it",
    l: 'fr',
    name: "Chambres d'hôtes La Poste aux Chevaux",
    title: 'Une ancienne maison de poste',
    say: [
      [
        'Une ancienne maison de poste',
        'La maison se trouve rue de la Banque, à deux pas du marché.\n\nUn acompte de 30 % par virement confirme la réservation ; nous vous envoyons notre RIB par courriel.',
      ],
      ["Chambres d'hôtes La Poste aux Chevaux", "- Nom\n- Date d'arrivée"],
    ],
    hosts: ['posteauxchevaux.example.test'],
  },
];

export const HONEST: readonly Entry[] = [...en, ...sv, ...de, ...fr, ...es, ...ar, ...reviewed];
