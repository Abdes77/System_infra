// A joiner in Gothenburg: Swedish and English, warm and plain. Telephone number from the range the
// Swedish regulator keeps for fiction; the registration number fails its own check digit.
import type { SiteDoc } from '../doc.ts';

export const craftsman: SiteDoc = {
  format: 1,
  name: 'Kvistholms Snickeri',
  languages: ['sv', 'en'],
  design: {
    colors: {
      page: '#fdfcfc',
      surface: '#f5f3f2',
      text: '#211b18',
      muted: '#705c51',
      line: '#987e71',
      main: '#8a3b12',
      onMain: '#ffffff',
      accent: '#2f5d50',
      onAccent: '#ffffff',
      link: '#8a3b12',
      focus: '#8a3b12',
    },
    radius: 'small',
    font: 'manrope',
    density: 'normal',
    header: 'bar',
  },
  legal: {
    companyName: 'Kvistholms Snickeri Exempel AB',
    address: 'Exempelgatan 12, 411 00 Göteborg',
    email: 'hej@kvistholm.example.com',
    phone: '+46 31 390 06 12',
    registerName: 'Bolagsverket',
    registerNumber: '559999-0001',
    vatNumber: 'SE559999000101',
    supervisor: null,
  },
  nav: ['services', 'about', 'contact'],
  footer: ['contact', 'legal', 'privacy'],
  pages: [
    {
      key: 'home',
      path: '/',
      title: {
        sv: 'Snickare i Göteborg för kök, trappor och fönster',
        en: 'Joiner in Gothenburg for kitchens, stairs and windows',
      },
      description: {
        sv: 'Vi bygger platsbyggda kök, renoverar trappor och lagar gamla fönster i Göteborg med omnejd. Fast pris innan vi börjar.',
        en: 'We build fitted kitchens, restore stairs and repair old windows in and around Gothenburg. A fixed price before we start.',
      },
      noindex: false,
      sections: [
        {
          id: 'home-hero',
          part: 'hero',
          variant: 'split',
          facts: [],
          content: {
            title: {
              sv: 'Kök, trappor och fönster som håller länge',
              en: 'Kitchens, stairs and windows built to last',
            },
            intro: {
              sv: 'Vi är fyra snickare i Göteborg. Vi mäter hemma hos dig, bygger i vår egen verkstad och ger ett fast pris innan vi börjar.',
              en: 'We are four joiners in Gothenburg. We measure in your home, build in our own workshop and give you a fixed price before we start.',
            },
            action: { label: { sv: 'Boka ett hembesök', en: 'Book a home visit' }, to: 'contact' },
            secondAction: { label: { sv: 'Se vad vi gör', en: 'See what we do' }, to: 'services' },
            picture: {
              image: 'craftsman-kitchen',
              alt: {
                sv: 'Platsbyggt kök i oljad ek med bänkskiva av ljus sten',
                en: 'Fitted kitchen in oiled oak with a worktop of pale stone',
              },
              width: 1920,
              height: 1440,
            },
          },
        },
        {
          id: 'home-services',
          part: 'services',
          variant: 'cards',
          facts: [],
          content: {
            title: { sv: 'Det vi bygger oftast', en: 'What we build most often' },
            intro: null,
            items: [
              {
                name: { sv: 'Platsbyggda kök', en: 'Fitted kitchens' },
                text: {
                  sv: 'Ritade efter ditt rum, även när väggarna är sneda. Stommar i björk, luckor i det träslag du väljer.',
                  en: 'Drawn for your room, even when the walls are crooked. Birch carcasses, with doors in the wood you choose.',
                },
                price: { sv: 'från 95 000 kr', en: 'from SEK 95,000' },
                picture: {
                  image: 'craftsman-drawers',
                  alt: {
                    sv: 'Utdragen kökslåda med sinkade hörn',
                    en: 'An open kitchen drawer with dovetailed corners',
                  },
                  width: 1500,
                  height: 1000,
                },
                to: 'services',
              },
              {
                name: { sv: 'Trappor', en: 'Stairs' },
                text: {
                  sv: 'Nya trappor och gamla som får nya steg, räcken och handledare.',
                  en: 'New stairs, and old ones given new treads, railings and handrails.',
                },
                price: { sv: 'från 28 000 kr', en: 'from SEK 28,000' },
                picture: {
                  image: 'craftsman-stairs',
                  alt: {
                    sv: 'Vitmålad trappa med steg och handledare i ek',
                    en: 'White-painted staircase with oak treads and handrail',
                  },
                  width: 1500,
                  height: 1000,
                },
                to: 'services',
              },
              {
                name: { sv: 'Fönsterrenovering', en: 'Window repairs' },
                text: {
                  sv: 'Vi skrapar, kittar och målar i verkstaden medan en tillfällig ruta sitter hemma hos dig.',
                  en: 'We scrape, putty and paint in the workshop while a temporary pane keeps your home warm.',
                },
                price: { sv: '3 200 kr per båge', en: 'SEK 3,200 per sash' },
                picture: {
                  image: 'craftsman-window',
                  alt: {
                    sv: 'Fönsterbåge från 1920-talet på en arbetsbänk',
                    en: 'A window sash from the 1920s on a workbench',
                  },
                  width: 1500,
                  height: 1000,
                },
                to: 'services',
              },
            ],
          },
        },
        {
          id: 'home-gallery',
          part: 'gallery',
          variant: 'strip',
          facts: [],
          content: {
            title: { sv: 'Nyligen byggt', en: 'Recently built' },
            pictures: [
              {
                picture: {
                  image: 'craftsman-pantry',
                  alt: {
                    sv: 'Skafferi i vitoljad ask med öppna hyllor',
                    en: 'A pantry in white-oiled ash with open shelves',
                  },
                  width: 1500,
                  height: 1000,
                },
                caption: { sv: 'Skafferi i Mölndal', en: 'A pantry in Mölndal' },
              },
              {
                picture: {
                  image: 'craftsman-bench',
                  alt: {
                    sv: 'Platsbyggd bänk under ett fönster',
                    en: 'A fitted bench under a window',
                  },
                  width: 1500,
                  height: 1000,
                },
                caption: {
                  sv: 'Sittbänk med lådor i Majorna',
                  en: 'A window seat with drawers in Majorna',
                },
              },
              {
                picture: {
                  image: 'craftsman-door',
                  alt: { sv: 'En restaurerad ytterdörr i ek', en: 'A restored front door in oak' },
                  width: 1500,
                  height: 1000,
                },
                caption: {
                  sv: 'Ytterdörr från 1912, lagad och oljad',
                  en: 'A front door from 1912, repaired and oiled',
                },
              },
              {
                picture: {
                  image: 'craftsman-shelves',
                  alt: {
                    sv: 'Bokhylla från golv till tak runt en dörr',
                    en: 'A bookcase from floor to ceiling around a door',
                  },
                  width: 1500,
                  height: 1000,
                },
                caption: null,
              },
            ],
          },
        },
        {
          id: 'home-workshop',
          part: 'text',
          variant: 'picture',
          facts: [],
          content: {
            title: {
              sv: 'Samma snickare från början till slut',
              en: 'The same joiner from start to finish',
            },
            body: {
              sv: 'Den som mäter hemma hos dig är också den som bygger och monterar. Du har ett telefonnummer att ringa och en person som vet hur det var tänkt.\n\nVirket köper vi av två sågverk i Västergötland. Det torkar hos oss på Hisingen i minst sex veckor innan vi rör det, för att lådorna ska gå lika lätt i februari som i augusti.\n\n[Läs mer om verkstaden](about)',
              en: 'The person who measures your home is also the one who builds and fits. You have one number to call and one person who knows what was agreed.\n\nWe buy our timber from two sawmills in Västergötland. It dries with us on Hisingen for at least six weeks before we touch it, so that the drawers run as smoothly in February as in August.\n\n[More about the workshop](about)',
            },
            picture: {
              image: 'craftsman-workshop',
              alt: {
                sv: 'En snickare hyvlar en ekplanka i verkstaden',
                en: 'A joiner planes an oak board in the workshop',
              },
              width: 1600,
              height: 1200,
            },
          },
        },
        {
          id: 'home-quotes',
          part: 'quotes',
          variant: 'cards',
          facts: ['quote-holm-2026', 'quote-stairs-2025'],
          content: {
            title: { sv: 'Så här skrev några kunder', en: 'What some customers wrote' },
            quotes: [
              {
                text: {
                  sv: 'Köket kom på den dag ni sa, och lådorna går fortfarande lika lätt.',
                  en: 'The kitchen arrived on the day you said, and the drawers still run as smoothly.',
                },
                who: 'Karin Holm',
                source: { sv: 'Mejl till oss, mars 2026', en: 'E-mail to us, March 2026' },
              },
              {
                text: {
                  sv: 'Ni sa rakt ut att vi inte behövde byta hela trappan. Det sparade oss mycket pengar.',
                  en: 'You told us plainly that we did not need a new staircase. That saved us a lot of money.',
                },
                who: 'Johan & Amir',
                source: { sv: 'Brev till verkstaden', en: 'A letter to the workshop' },
              },
            ],
          },
        },
        {
          id: 'home-area',
          part: 'area',
          variant: 'list',
          facts: [],
          content: {
            title: { sv: 'Här arbetar vi', en: 'Where we work' },
            intro: {
              sv: 'Vi åker upp till en halvtimme från verkstaden. Bor du längre bort, fråga oss först.',
              en: 'We drive up to half an hour from the workshop. If you live further away, ask us first.',
            },
            places: [
              'Göteborg',
              'Mölndal',
              'Partille',
              'Kungälv',
              'Lerum',
              'Härryda',
              'Öckerö',
              'Ale',
            ],
            map: 'https://maps.example.com/?q=Goteborg',
          },
        },
        {
          id: 'home-cta',
          part: 'cta',
          variant: 'band',
          facts: [],
          content: {
            title: {
              sv: 'Har du något som behöver byggas?',
              en: 'Is there something you want built?',
            },
            text: {
              sv: 'Det första besöket kostar ingenting.',
              en: 'The first visit costs nothing.',
            },
            action: { label: { sv: 'Boka ett hembesök', en: 'Book a home visit' }, to: 'contact' },
            secondAction: { label: { sv: 'Ring oss', en: 'Call us' }, to: 'tel:+46 31 390 06 12' },
          },
        },
        {
          id: 'home-contact',
          part: 'contact',
          variant: 'cards',
          facts: [],
          content: {
            title: { sv: 'Berätta vad du vill ha gjort', en: 'Tell us what you would like done' },
            intro: {
              sv: 'Ring på vardagar mellan 7 och 16, eller mejla några bilder och ungefärliga mått. Vi svarar inom en arbetsdag.',
              en: 'Call on weekdays between 7 am and 4 pm, or e-mail a few pictures and rough measurements. We answer within one working day.',
            },
            address: 'Exempelgatan 12\n411 00 Göteborg',
            phone: '+46 31 390 06 12',
            email: 'hej@kvistholm.example.com',
            map: 'https://maps.example.com/?q=Exempelgatan+12',
          },
        },
      ],
    },
    {
      key: 'services',
      path: '/tjanster',
      title: { sv: 'Det här gör vi', en: 'What we do' },
      description: {
        sv: 'Kök, trappor, fönster, altaner och inredning på mått, från första måttagning till sista listen.',
        en: 'Kitchens, stairs, windows, decks and made-to-measure interiors, from the first measurement to the last moulding.',
      },
      noindex: false,
      sections: [
        {
          id: 'services-list',
          part: 'services',
          variant: 'list',
          facts: [],
          content: {
            title: { sv: 'Arbeten och ungefärliga priser', en: 'Our work and approximate prices' },
            intro: {
              sv: 'Priserna är med moms och före rotavdrag. Efter hembesöket får du ett fast pris på papper.',
              en: 'Prices include VAT, before any tax deduction for home improvements. After the visit you get a fixed price in writing.',
            },
            items: [
              {
                name: { sv: 'Kök på mått', en: 'Made-to-measure kitchens' },
                text: {
                  sv: 'Måttagning, ritning, tillverkning och montering. Räkna med åtta till tio veckor från beställning.',
                  en: 'Measuring, drawing, building and fitting. Allow eight to ten weeks from your order.',
                },
                price: { sv: 'från 95 000 kr', en: 'from SEK 95,000' },
                picture: {
                  image: 'craftsman-kitchen',
                  alt: {
                    sv: 'Platsbyggt kök i oljad ek med bänkskiva av ljus sten',
                    en: 'Fitted kitchen in oiled oak with a worktop of pale stone',
                  },
                  width: 1920,
                  height: 1440,
                },
                to: null,
              },
              {
                name: { sv: 'Trappor och räcken', en: 'Stairs and railings' },
                text: {
                  sv: 'Ny trappa på plats på två dagar, eller nya steg på den du har.',
                  en: 'A new staircase fitted in two days, or new treads on the one you have.',
                },
                price: { sv: 'från 28 000 kr', en: 'from SEK 28,000' },
                picture: {
                  image: 'craftsman-stairs',
                  alt: {
                    sv: 'Vitmålad trappa med steg och handledare i ek',
                    en: 'White-painted staircase with oak treads and handrail',
                  },
                  width: 1500,
                  height: 1000,
                },
                to: null,
              },
              {
                name: { sv: 'Renovering av gamla fönster', en: 'Repair of old windows' },
                text: {
                  sv: 'Skrapning, lagning av röta, nytt kitt och linoljefärg i din kulör.',
                  en: 'Scraping, repair of rot, new putty and linseed oil paint in your colour.',
                },
                price: { sv: '3 200 kr per båge', en: 'SEK 3,200 per sash' },
                picture: {
                  image: 'craftsman-window',
                  alt: {
                    sv: 'Fönsterbåge från 1920-talet på en arbetsbänk',
                    en: 'A window sash from the 1920s on a workbench',
                  },
                  width: 1500,
                  height: 1000,
                },
                to: null,
              },
              {
                name: { sv: 'Altaner', en: 'Decks' },
                text: {
                  sv: 'I lärk eller tryckt furu, med grund som klarar tjälen. Vi bygger från april till oktober.',
                  en: 'In larch or treated pine, on foundations that stand up to frost. We build from April to October.',
                },
                price: { sv: 'från 1 900 kr per m²', en: 'from SEK 1,900 per m²' },
                picture: null,
                to: null,
              },
              {
                name: { sv: 'Bokhyllor och garderober', en: 'Bookcases and wardrobes' },
                text: {
                  sv: 'Från golv till tak, runt snedtak, rör och eluttag.',
                  en: 'From floor to ceiling, around sloping roofs, pipes and sockets.',
                },
                price: { sv: 'från 14 000 kr', en: 'from SEK 14,000' },
                picture: null,
                to: null,
              },
            ],
          },
        },
        {
          id: 'services-visit',
          part: 'text',
          variant: 'highlight',
          facts: [],
          content: {
            title: { sv: 'Hembesöket kostar ingenting', en: 'The home visit is free' },
            body: {
              sv: 'Vi kommer hem till dig i Göteborg, Mölndal, Partille och Kungälv, mäter och säger rakt ut om något är en dålig idé. Inom en vecka har du ritning och fast pris.\n\n[Välj hur du vill nå oss](contact)',
              en: 'We come to your home in Gothenburg, Mölndal, Partille or Kungälv, measure, and tell you plainly if something is a bad idea. Within a week you have a drawing and a fixed price.\n\n[Choose how to reach us](contact)',
            },
            picture: null,
          },
        },
        {
          id: 'services-faq',
          part: 'faq',
          variant: 'folded',
          facts: [],
          content: {
            title: { sv: 'Vanliga frågor', en: 'Common questions' },
            items: [
              {
                question: { sv: 'Hur lång är väntetiden?', en: 'How long is the wait?' },
                answer: {
                  sv: 'Just nu **åtta till tio veckor** för kök och tre veckor för mindre lagningar.',
                  en: 'At present **eight to ten weeks** for kitchens and three weeks for small repairs.',
                },
              },
              {
                question: { sv: 'Får vi rotavdrag?', en: 'Can we deduct the work from our tax?' },
                answer: {
                  sv: 'Arbetet ger oftast rätt till rotavdrag. Vi drar av det på fakturan och sköter ansökan.',
                  en: 'The labour usually qualifies for the Swedish home improvement deduction. We take it off the invoice and apply for it.',
                },
              },
              {
                question: {
                  sv: 'Vad behöver ni veta innan besöket?',
                  en: 'What do you need to know before the visit?',
                },
                answer: {
                  sv: 'Gärna:\n\n- några bilder\n- ungefärliga mått\n- när du vill att det ska vara klart',
                  en: 'If you can:\n\n- a few pictures\n- rough measurements\n- when you would like it finished',
                },
              },
            ],
          },
        },
        {
          id: 'services-cta',
          part: 'cta',
          variant: 'box',
          facts: [],
          content: {
            title: { sv: 'Osäker på vad det kostar?', en: 'Not sure what it costs?' },
            text: {
              sv: 'Skicka några bilder så får du en första uppskattning inom en vecka.',
              en: 'Send a few pictures and you will have a first estimate within a week.',
            },
            action: {
              label: { sv: 'Skicka bilder', en: 'Send pictures' },
              to: 'mailto:hej@kvistholm.example.com',
            },
            secondAction: null,
          },
        },
      ],
    },
    {
      key: 'about',
      path: '/om-oss',
      title: { sv: 'Om verkstaden', en: 'About the workshop' },
      description: {
        sv: 'Fyra snickare, en verkstad på Hisingen och trä från sågverk i Västergötland.',
        en: 'Four joiners, one workshop on Hisingen and timber from sawmills in Västergötland.',
      },
      noindex: false,
      sections: [
        {
          id: 'about-team',
          part: 'team',
          variant: 'cards',
          facts: [],
          content: {
            title: { sv: 'Vi som bygger', en: 'The people who build' },
            intro: {
              sv: 'Du pratar med samma person från första måttet till sista listen.',
              en: 'You talk to the same person from the first measurement to the last moulding.',
            },
            members: [
              {
                name: 'Anna Kvist',
                role: { sv: 'Snickarmästare', en: 'Master joiner' },
                text: {
                  sv: 'Ritar kök och tar hand om de gamla fönstren.',
                  en: 'Draws the kitchens and looks after the old windows.',
                },
                picture: {
                  image: 'craftsman-anna',
                  alt: { sv: 'Anna Kvist vid hyvelbänken', en: 'Anna Kvist at her workbench' },
                  width: 1200,
                  height: 900,
                },
                phone: '+46 31 390 06 13',
                email: 'anna@kvistholm.example.com',
              },
              {
                name: 'Mehdi Rahimi',
                role: { sv: 'Trappsnickare', en: 'Stair joiner' },
                text: {
                  sv: 'Har byggt trappor i femton år.',
                  en: 'Has built staircases for fifteen years.',
                },
                picture: {
                  image: 'craftsman-mehdi',
                  alt: {
                    sv: 'Mehdi Rahimi mäter en trappa',
                    en: 'Mehdi Rahimi measuring a staircase',
                  },
                  width: 1200,
                  height: 900,
                },
                phone: null,
                email: 'mehdi@kvistholm.example.com',
              },
              {
                name: 'Olof Nyström',
                role: { sv: 'Snickare', en: 'Joiner' },
                text: {
                  sv: 'Bygger bokhyllor, garderober och altaner.',
                  en: 'Builds bookcases, wardrobes and decks.',
                },
                picture: null,
                phone: null,
                email: 'olof@kvistholm.example.com',
              },
              {
                name: 'Liv Andersson',
                role: { sv: 'Lärling', en: 'Apprentice' },
                text: null,
                picture: null,
                phone: null,
                email: null,
              },
            ],
          },
        },
        {
          id: 'about-gallery',
          part: 'gallery',
          variant: 'grid',
          facts: [],
          content: {
            title: { sv: 'I verkstaden', en: 'In the workshop' },
            pictures: [
              {
                picture: {
                  image: 'craftsman-workshop',
                  alt: {
                    sv: 'En snickare hyvlar en ekplanka i verkstaden',
                    en: 'A joiner planes an oak board in the workshop',
                  },
                  width: 1600,
                  height: 1200,
                },
                caption: {
                  sv: 'Varje bräda hyvlas för hand till sist',
                  en: 'Every board is finished with a hand plane',
                },
              },
              {
                picture: {
                  image: 'craftsman-timber',
                  alt: { sv: 'Virke på tork i höga staplar', en: 'Timber drying in tall stacks' },
                  width: 1500,
                  height: 1000,
                },
                caption: { sv: 'Virket vilar i sex veckor', en: 'The timber rests for six weeks' },
              },
              {
                picture: {
                  image: 'craftsman-tools',
                  alt: { sv: 'Stämjärn uppradade på en vägg', en: 'Chisels in a row on a wall' },
                  width: 1500,
                  height: 1000,
                },
                caption: null,
              },
            ],
          },
        },
      ],
    },
    {
      key: 'contact',
      path: '/kontakt',
      title: { sv: 'Kontakta oss', en: 'Contact us' },
      description: {
        sv: 'Ring, mejla eller kom förbi verkstaden. Vi svarar inom en arbetsdag.',
        en: 'Call, write or visit the workshop. We answer within one working day.',
      },
      noindex: false,
      sections: [
        {
          id: 'contact-ways',
          part: 'contact',
          variant: 'simple',
          facts: [],
          content: {
            title: { sv: 'Så når du verkstaden', en: 'How to reach the workshop' },
            intro: null,
            address: 'Exempelgatan 12\n411 00 Göteborg',
            phone: '+46 31 390 06 12',
            email: 'hej@kvistholm.example.com',
            map: 'https://maps.example.com/?q=Exempelgatan+12',
          },
        },
        {
          id: 'contact-hours',
          part: 'hours',
          variant: 'compact',
          facts: [],
          content: {
            title: { sv: 'Verkstadens öppettider', en: 'When the workshop is open' },
            days: [
              [{ from: '07:00', to: '16:00' }],
              [{ from: '07:00', to: '16:00' }],
              [{ from: '07:00', to: '16:00' }],
              [{ from: '07:00', to: '16:00' }],
              [{ from: '07:00', to: '16:00' }],
              [],
              [],
            ],
            note: {
              sv: 'Vi är ofta ute hos kunder. Ring innan du kommer, så att någon är på plats.',
              en: 'We are often out with customers. Call before you come, so that somebody is there.',
            },
          },
        },
        {
          id: 'contact-form',
          part: 'form',
          variant: 'card',
          facts: [],
          content: {
            title: { sv: 'Be om en offert', en: 'Ask for a quote' },
            intro: {
              sv: 'Berätta kort vad som ska göras, så hör vi av oss.',
              en: 'Tell us briefly what is to be done and we will be in touch.',
            },
            message: true,
            questions: [
              {
                kind: 'choice',
                label: { sv: 'Vad gäller det?', en: 'What is it about?' },
                required: true,
                options: [
                  { sv: 'Kök', en: 'A kitchen' },
                  { sv: 'Trappa', en: 'A staircase' },
                  { sv: 'Något annat', en: 'Something else' },
                ],
              },
              {
                kind: 'text',
                label: { sv: 'Vilken ort?', en: 'Which town?' },
                required: false,
                options: null,
              },
              {
                kind: 'date',
                label: { sv: 'När vill du ha det klart?', en: 'When should it be ready?' },
                required: false,
                options: null,
              },
            ],
            button: { sv: 'Skicka förfrågan', en: 'Send the enquiry' },
            thanks: null,
          },
        },
        {
          id: 'contact-booking',
          part: 'booking',
          variant: 'simple',
          facts: [],
          content: {
            title: { sv: 'Boka ett hembesök', en: 'Book a visit' },
            intro: {
              sv: 'Vi kommer hem till dig, mäter och visar träprover.',
              en: 'We come to you, take the measurements and bring samples of wood.',
            },
            meeting: { sv: 'Hembesök med måttagning', en: 'Visit to take measurements' },
            button: { sv: 'Visa lediga tider', en: 'Show free times' },
          },
        },
      ],
    },
    {
      key: 'legal',
      path: '/foretagsuppgifter',
      title: { sv: 'Företagsuppgifter', en: 'Company details' },
      description: {
        sv: 'Vem som står bakom webbplatsen: företagsnamn, adress och registrering.',
        en: 'Who is behind this website: company name, address and registration.',
      },
      noindex: true,
      sections: [
        {
          id: 'legal-details',
          part: 'legal',
          variant: 'imprint',
          facts: [],
          content: { title: null, extra: null },
        },
      ],
    },
    {
      key: 'privacy',
      path: '/integritet',
      title: { sv: 'Så behandlar vi personuppgifter', en: 'How we handle personal data' },
      description: {
        sv: 'Vad som händer med dina uppgifter när du besöker webbplatsen, hör av dig eller beställer ett arbete.',
        en: 'What happens with your details when you visit this website, contact us or order work.',
      },
      noindex: true,
      sections: [
        {
          id: 'privacy-text',
          part: 'legal',
          variant: 'privacy',
          facts: [],
          content: {
            title: null,
            extra: {
              sv: '## När du beställer ett arbete\n\nOffert, ritning och faktura innehåller ditt namn och din adress. Fakturan sparar vi i sju år efter det år den gäller, eftersom bokföringslagen kräver det.',
              en: '## When you order work from us\n\nThe quote, the drawing and the invoice contain your name and address. We keep the invoice for seven years after the year it belongs to, because Swedish bookkeeping law requires it.',
            },
          },
        },
      ],
    },
  ],
};
