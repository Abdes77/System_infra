// A joiner in Gothenburg: Swedish and English, warm and plain. Telephone number from the range the
// Swedish regulator keeps for fiction; the registration number fails its own check digit.
import type { SiteDoc } from '../doc.ts';

export const craftsman: SiteDoc = {
  format: 1,
  name: 'Kvistholms Snickeri',
  languages: ['sv', 'en'],
  design: {
    colors: {
      page: '#fffdf9',
      surface: '#f5efe6',
      text: '#2b211a',
      muted: '#5f5146',
      line: '#857465',
      main: '#8a3b12',
      onMain: '#ffffff',
      accent: '#2f5d50',
      onAccent: '#ffffff',
      link: '#8a3b12',
      focus: '#1f5fbf',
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
      sections: [],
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
      sections: [],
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
      sections: [],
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
      sections: [],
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
      sections: [],
    },
    {
      key: 'privacy',
      path: '/integritet',
      title: { sv: 'Så behandlar vi personuppgifter', en: 'How we handle personal data' },
      description: {
        sv: 'Vilka uppgifter vi sparar när du hör av dig, varför vi gör det och hur länge.',
        en: 'Which details we keep when you write to us, why we do so and for how long.',
      },
      noindex: true,
      sections: [],
    },
  ],
};
