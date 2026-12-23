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
  footer: ['legal', 'privacy'],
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
      sections: [],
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
      sections: [],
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
      sections: [],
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
      sections: [],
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
      sections: [],
    },
    {
      key: 'legal',
      path: '/legal',
      title: { en: 'Company details', sv: 'Företagsuppgifter' },
      description: {
        en: 'Who is behind this website: company name, address and registration.',
        sv: 'Vem som står bakom webbplatsen: företagsnamn, adress och registrering.',
      },
      noindex: true,
      sections: [],
    },
    {
      key: 'privacy',
      path: '/privacy',
      title: { en: 'Privacy', sv: 'Integritet' },
      description: {
        en: 'Which details we keep when you write to us, why we do so and for how long.',
        sv: 'Vilka uppgifter vi sparar när du skriver till oss, varför vi gör det och hur länge.',
      },
      noindex: true,
      sections: [],
    },
  ],
};
