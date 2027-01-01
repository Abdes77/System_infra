// Advisers for energy use in buildings, in London: English and Swedish, cool and strict. Telephone
// number from the range the British regulator keeps for fiction; the registration is all zeros.
import type { SiteDoc } from '../doc.ts';

export const consultancy: SiteDoc = {
  format: 1,
  name: 'Quillmoor Advisory',
  languages: ['en', 'sv'],
  design: {
    colors: {
      page: '#fcfcfd',
      surface: '#f2f3f5',
      text: '#181a21',
      muted: '#515a70',
      line: '#717b98',
      main: '#1b3a8f',
      onMain: '#ffffff',
      accent: '#b7e36a',
      onAccent: '#000000',
      link: '#1b3a8f',
      focus: '#1b3a8f',
    },
    radius: 'none',
    font: 'system',
    density: 'airy',
    header: 'bar',
  },
  legal: {
    companyName: 'Quillmoor Advisory Example Ltd',
    address: '1 Example Street, London EC1A 0AA, United Kingdom',
    email: 'office@quillmoor.example.com',
    phone: '+44 20 7946 0127',
    registerName: 'Companies House',
    registerNumber: '00000000',
    vatNumber: 'GB000000000',
    supervisor: null,
  },
  nav: ['services', 'approach', 'team', 'contact'],
  footer: ['legal'],
  pages: [
    {
      key: 'home',
      path: '/',
      title: {
        en: 'Lower energy costs for offices, schools and hospitals',
        sv: 'Lägre energikostnader för kontor, skolor och sjukhus',
      },
      description: {
        en: 'Independent advisers who measure how a building uses energy, show what is worth changing and follow up the result.',
        sv: 'Oberoende rådgivare som mäter hur en byggnad använder energi, visar vad som lönar sig att ändra och följer upp resultatet.',
      },
      noindex: false,
      sections: [
        {
          id: 'home-hero',
          part: 'hero',
          variant: 'plain',
          facts: [],
          content: {
            title: {
              en: 'Find out where your building loses energy',
              sv: 'Ta reda på var din byggnad förlorar energi',
            },
            intro: {
              en: 'We measure for four weeks, show you which changes pay for themselves and check the result a year later. We sell no equipment.',
              sv: 'Vi mäter i fyra veckor, visar vilka åtgärder som betalar sig och kontrollerar resultatet ett år senare. Vi säljer ingen utrustning.',
            },
            action: {
              label: { en: 'Arrange a first call', sv: 'Boka ett första samtal' },
              to: 'contact',
            },
            secondAction: { label: { en: 'How we work', sv: 'Så arbetar vi' }, to: 'approach' },
            picture: null,
          },
        },
        {
          id: 'home-services',
          part: 'services',
          variant: 'list',
          facts: [],
          content: {
            title: { en: 'Four ways we can help', sv: 'Fyra sätt vi kan hjälpa till' },
            intro: {
              en: 'Take one of them or all four. Each has a fixed fee, agreed before we begin.',
              sv: 'Välj ett av dem eller alla fyra. Varje uppdrag har ett fast arvode som vi kommer överens om i förväg.',
            },
            items: [
              {
                name: { en: 'Energy survey', sv: 'Energikartläggning' },
                text: {
                  en: 'Meters on heating, cooling, ventilation and lighting for four weeks, and a report of at most twenty pages.',
                  sv: 'Mätare på värme, kyla, ventilation och belysning i fyra veckor och en rapport på högst tjugo sidor.',
                },
                price: { en: 'from £4,800', sv: 'från 4 800 pund' },
                picture: null,
                to: 'services',
              },
              {
                name: { en: 'Investment plan', sv: 'Investeringsplan' },
                text: {
                  en: 'What to change first, what it costs and when it has paid for itself.',
                  sv: 'Vad som bör ändras först, vad det kostar och när det har betalat sig.',
                },
                price: { en: 'from £3,200', sv: 'från 3 200 pund' },
                picture: null,
                to: 'services',
              },
              {
                name: { en: 'Support when buying', sv: 'Stöd vid inköp' },
                text: {
                  en: 'We write the specification, compare the tenders and are there when the equipment is tested.',
                  sv: 'Vi skriver kravspecifikationen, jämför anbuden och är med när utrustningen provas.',
                },
                price: { en: '£140 per hour', sv: '140 pund per timme' },
                picture: null,
                to: 'services',
              },
              {
                name: { en: 'Yearly follow-up', sv: 'Årlig uppföljning' },
                text: {
                  en: 'New readings beside the old ones, adjusted for the weather.',
                  sv: 'Nya mätvärden bredvid de gamla, justerade för vädret.',
                },
                price: { en: '£1,500 per building', sv: '1 500 pund per byggnad' },
                picture: null,
                to: 'services',
              },
            ],
          },
        },
        {
          id: 'home-independent',
          part: 'text',
          variant: 'highlight',
          facts: [],
          content: {
            title: { en: 'Paid by you, and by nobody else', sv: 'Betalda av dig och ingen annan' },
            body: {
              en: 'We take no commission from suppliers and no share of the savings. If the best advice is to leave the boiler alone for five more years, that is what the report will say.\n\n[Meet the people who write it](team)',
              sv: 'Vi tar ingen provision av leverantörer och ingen andel av besparingen. Om det bästa rådet är att låta pannan vara i fem år till, så är det vad rapporten säger.\n\n[Möt dem som skriver den](team)',
            },
            picture: null,
          },
        },
        {
          id: 'home-contact',
          part: 'contact',
          variant: 'simple',
          facts: [],
          content: {
            title: { en: 'Tell us about your building', sv: 'Berätta om din byggnad' },
            intro: {
              en: 'Half an hour on the telephone is usually enough to say whether a survey is worth the money. The call is free.',
              sv: 'En halvtimme på telefon räcker oftast för att säga om en kartläggning är värd pengarna. Samtalet är gratis.',
            },
            address: '1 Example Street\nLondon EC1A 0AA\nUnited Kingdom',
            phone: '+44 20 7946 0127',
            email: 'office@quillmoor.example.com',
            map: null,
          },
        },
      ],
    },
    {
      key: 'services',
      path: '/services',
      title: { en: 'Services', sv: 'Tjänster' },
      description: {
        en: 'Energy surveys, investment plans, support when buying equipment and yearly follow-up.',
        sv: 'Energikartläggning, investeringsplaner, stöd vid inköp av utrustning och årlig uppföljning.',
      },
      noindex: false,
      sections: [
        {
          id: 'services-faq',
          part: 'faq',
          variant: 'open',
          facts: [],
          content: {
            title: { en: 'Before you ask for a survey', sv: 'Innan du beställer en kartläggning' },
            items: [
              {
                question: {
                  en: 'Do we have to close any part of the building?',
                  sv: 'Måste vi stänga någon del av byggnaden?',
                },
                answer: {
                  en: 'No. The meters are fitted while the building is in use.',
                  sv: 'Nej. Mätarna monteras medan byggnaden används.',
                },
              },
              {
                question: { en: 'What do you need from us?', sv: 'Vad behöver ni av oss?' },
                answer: {
                  en: 'Three things:\n\n- the energy bills of the last two years\n- drawings, if you have them\n- somebody who knows the plant room',
                  sv: 'Tre saker:\n\n- energifakturorna för de senaste två åren\n- ritningar, om ni har dem\n- någon som känner till driftutrymmena',
                },
              },
              {
                question: { en: 'Do you sell equipment?', sv: 'Säljer ni utrustning?' },
                answer: {
                  en: 'No. We are paid by you alone, as [our way of working](approach) describes.',
                  sv: 'Nej. Det är bara du som betalar oss, så som [vårt arbetssätt](approach) beskriver.',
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
            title: { en: 'Which of the four do you need?', sv: 'Vilken av de fyra behöver du?' },
            text: {
              en: 'Half an hour on the telephone is usually enough to tell.',
              sv: 'En halvtimme på telefon brukar räcka för att avgöra det.',
            },
            action: { label: { en: 'Arrange a call', sv: 'Boka ett samtal' }, to: 'contact' },
            secondAction: { label: { en: 'How we work', sv: 'Så arbetar vi' }, to: 'approach' },
          },
        },
      ],
    },
    {
      key: 'approach',
      path: '/approach',
      title: { en: 'How we work', sv: 'Så arbetar vi' },
      description: {
        en: 'Four weeks of measuring, one clear report and a plan with costs, savings and an order of work.',
        sv: 'Fyra veckors mätning, en tydlig rapport och en plan med kostnader, besparingar och arbetsordning.',
      },
      noindex: false,
      sections: [
        {
          id: 'approach-steps',
          part: 'text',
          variant: 'plain',
          facts: [],
          content: {
            title: {
              en: 'From the first visit to the second winter',
              sv: 'Från första besöket till andra vintern',
            },
            body: {
              en: 'Every assignment follows the same four steps. You can stop after any of them and keep what has been done.\n\n## 1. A walk through the building\n\nWe spend a day with the person who runs it. They usually know where the problems are; we write them down and decide where to measure.\n\n## 2. Four weeks of measuring\n\nSmall meters record electricity, heat and air every minute. Nothing is switched off, and nobody has to work differently.\n\n## 3. One report\n\nAt most twenty pages, with the measures in the order we would take them:\n\n- what to change, and why\n- what it costs and what it saves in a year\n- what can wait, and what is not worth doing\n\n## 4. The check a year later\n\nWe measure again and compare, adjusted for the weather. If a saving is smaller than we said, we find out why.',
              sv: 'Varje uppdrag följer samma fyra steg. Du kan sluta efter vilket som helst av dem och behålla det som är gjort.\n\n## 1. En rundvandring i byggnaden\n\nVi tillbringar en dag med den som sköter driften. Den personen vet oftast var problemen finns; vi skriver ner dem och bestämmer var vi ska mäta.\n\n## 2. Fyra veckors mätning\n\nSmå mätare registrerar el, värme och luft varje minut. Ingenting stängs av och ingen behöver arbeta annorlunda.\n\n## 3. En rapport\n\nHögst tjugo sidor, med åtgärderna i den ordning vi själva skulle ta dem:\n\n- vad som bör ändras och varför\n- vad det kostar och vad det sparar på ett år\n- vad som kan vänta och vad som inte är värt att göra\n\n## 4. Kontrollen ett år senare\n\nVi mäter igen och jämför, justerat för vädret. Om en besparing är mindre än vi sade tar vi reda på varför.',
            },
            picture: null,
          },
        },
      ],
    },
    {
      key: 'team',
      path: '/team',
      title: { en: 'The people', sv: 'Människorna' },
      description: {
        en: 'Engineers and economists who have run buildings themselves.',
        sv: 'Ingenjörer och ekonomer som själva har drivit fastigheter.',
      },
      noindex: false,
      sections: [
        {
          id: 'team-people',
          part: 'team',
          variant: 'list',
          facts: [],
          content: {
            title: { en: 'Who writes your report', sv: 'Vem som skriver din rapport' },
            intro: {
              en: 'Four people, each of whom has run a building before advising on one.',
              sv: 'Fyra personer som alla har drivit en fastighet innan de började ge råd om en.',
            },
            members: [
              {
                name: 'Dr Priya Raman',
                role: { en: 'Building physics', sv: 'Byggnadsfysik' },
                text: {
                  en: 'Ran the estate of a hospital for nine years.',
                  sv: 'Ansvarade för ett sjukhus fastigheter i nio år.',
                },
                picture: null,
                phone: '+44 20 7946 0128',
                email: 'priya@quillmoor.example.com',
              },
              {
                name: 'Tom Ashworth',
                role: { en: 'Heating and ventilation', sv: 'Värme och ventilation' },
                text: {
                  en: 'Engineer, and once the caretaker of a school.',
                  sv: 'Ingenjör och tidigare vaktmästare på en skola.',
                },
                picture: null,
                phone: null,
                email: 'tom@quillmoor.example.com',
              },
              {
                name: 'Sofia Berg',
                role: { en: 'Economics', sv: 'Ekonomi' },
                text: {
                  en: 'Works out when a measure has paid for itself.',
                  sv: 'Räknar ut när en åtgärd har betalat sig.',
                },
                picture: null,
                phone: null,
                email: 'sofia@quillmoor.example.com',
              },
              {
                name: 'Daniel Okafor',
                role: { en: 'Measurement', sv: 'Mätteknik' },
                text: {
                  en: 'Fits the meters and reads what they say.',
                  sv: 'Monterar mätarna och tolkar vad de visar.',
                },
                picture: null,
                phone: null,
                email: 'daniel@quillmoor.example.com',
              },
            ],
          },
        },
        {
          id: 'team-quotes',
          part: 'quotes',
          variant: 'cards',
          facts: ['quote-school-2026'],
          content: {
            title: null,
            quotes: [
              {
                text: {
                  en: 'The report told us what not to buy, which was worth more than the rest.',
                  sv: 'Rapporten talade om vad vi inte skulle köpa, och det var värt mer än allt annat.',
                },
                who: null,
                source: {
                  en: 'Facilities manager of a primary school, letter of June 2026',
                  sv: 'Fastighetsansvarig på en grundskola, brev från juni 2026',
                },
              },
            ],
          },
        },
        {
          id: 'team-cta',
          part: 'cta',
          variant: 'plain',
          facts: [],
          content: {
            title: { en: 'Talk to one of us', sv: 'Prata med en av oss' },
            text: null,
            action: { label: { en: 'Contact the office', sv: 'Kontakta kontoret' }, to: 'contact' },
            secondAction: null,
          },
        },
      ],
    },
    {
      key: 'contact',
      path: '/contact',
      title: { en: 'Talk to us', sv: 'Prata med oss' },
      description: {
        en: 'Tell us about your building. The first conversation is free and commits you to nothing.',
        sv: 'Berätta om din byggnad. Det första samtalet är gratis och förbinder dig inte till något.',
      },
      noindex: false,
      sections: [
        {
          id: 'contact-ways',
          part: 'contact',
          variant: 'cards',
          facts: [],
          content: {
            title: { en: 'Call, write or visit', sv: 'Ring, skriv eller hälsa på' },
            intro: null,
            address: '1 Example Street\nLondon EC1A 0AA\nUnited Kingdom',
            phone: '+44 20 7946 0127',
            email: 'office@quillmoor.example.com',
            map: null,
          },
        },
        {
          id: 'contact-form',
          part: 'form',
          variant: 'simple',
          facts: [],
          content: {
            title: { en: 'Or write to us here', sv: 'Eller skriv till oss här' },
            intro: {
              en: 'What kind of building is it, how large, and what makes you think of it now?',
              sv: 'Vad är det för byggnad, hur stor är den och varför tänker du på den just nu?',
            },
            message: true,
            questions: [],
            button: { en: 'Send to the office', sv: 'Skicka till kontoret' },
            thanks: {
              en: 'Thank you. Your message has reached the office, and one of the four of us will read it.',
              sv: 'Tack. Ditt meddelande har kommit fram till kontoret och läses av en av oss fyra.',
            },
          },
        },
        {
          id: 'contact-area',
          part: 'area',
          variant: 'tags',
          facts: [],
          content: {
            title: { en: 'Where we measure', sv: 'Här mäter vi' },
            intro: null,
            places: ['London', 'Kent', 'Surrey', 'Essex', 'Hertfordshire', 'Berkshire'],
            map: null,
          },
        },
      ],
    },
    {
      key: 'legal',
      path: '/legal',
      title: { en: 'Company details and privacy', sv: 'Företagsuppgifter och integritet' },
      description: {
        en: 'Who is behind this website, and what happens with your details when you visit it or contact us.',
        sv: 'Vem som står bakom webbplatsen och vad som händer med dina uppgifter när du besöker den eller kontaktar oss.',
      },
      noindex: true,
      sections: [
        {
          id: 'legal-all',
          part: 'legal',
          variant: 'full',
          facts: [],
          content: { title: null, extra: null },
        },
      ],
    },
  ],
};
