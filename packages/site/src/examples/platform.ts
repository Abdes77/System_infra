// The site of a company that sells a platform like ours, for the part that only its owner may use.
// Invented company. No plan, price or number stands in it: those come from the loader `plans.current`.
import { designFrom } from '../colors.ts';
import type { SiteDoc } from '../doc.ts';

export const platform: SiteDoc = {
  format: 1,
  name: 'Fernhollow Platform',
  languages: ['en', 'sv'],
  design: {
    colors: designFrom({ main: '#2f5d50', accent: null, dark: false }),
    radius: 'small',
    font: 'manrope',
    density: 'normal',
    header: 'bar',
  },
  legal: {
    companyName: 'Fernhollow Platform Example AB',
    address: 'Exempelgatan 5, 411 00 Göteborg',
    email: 'hello@fernhollow.example.com',
    phone: null,
    registerName: 'Bolagsverket',
    registerNumber: '559999-0005',
    vatNumber: 'SE559999000501',
    supervisor: null,
  },
  nav: ['plans'],
  footer: ['legal'],
  pages: [
    {
      key: 'home',
      path: '/',
      title: { en: 'One place for the work of your company', sv: 'En plats för företagets arbete' },
      description: {
        en: 'Customers, orders and invoices in one workspace for the whole company.',
        sv: 'Kunder, order och fakturor i en arbetsyta för hela företaget.',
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
              en: 'Your customers, orders and invoices in one place',
              sv: 'Dina kunder, order och fakturor på ett ställe',
            },
            intro: {
              en: 'Everybody in the company works with the same records.',
              sv: 'Alla i företaget arbetar med samma uppgifter.',
            },
            action: { label: { en: 'See the plans', sv: 'Se planerna' }, to: 'plans' },
            secondAction: null,
            picture: null,
          },
        },
        {
          id: 'home-plans',
          part: 'plans',
          variant: 'list',
          facts: [],
          content: {
            title: { en: 'Where most companies begin', sv: 'Här börjar de flesta' },
            text: null,
            items: [{ plan: 'standard', offer: null }],
            action: { en: 'Create your workspace', sv: 'Skapa din arbetsyta' },
            note: null,
          },
        },
      ],
    },
    {
      key: 'plans',
      path: '/plans',
      title: { en: 'Plans and prices', sv: 'Planer och priser' },
      description: {
        en: 'What each plan costs for a user, and what follows a free period.',
        sv: 'Vad varje plan kostar per användare och vad som följer på en gratisperiod.',
      },
      noindex: false,
      sections: [
        {
          id: 'plans-all',
          part: 'plans',
          variant: 'cards',
          facts: [],
          content: {
            title: { en: 'Choose a plan', sv: 'Välj en plan' },
            text: {
              en: 'Signup shows the same terms again before you confirm anything.',
              sv: 'Vid registreringen visas samma villkor igen innan du bekräftar något.',
            },
            items: [],
            action: { en: 'Start with this plan', sv: 'Börja med den här planen' },
            note: {
              en: 'Write to us if you are not sure which plan fits your company.',
              sv: 'Skriv till oss om du är osäker på vilken plan som passar ditt företag.',
            },
          },
        },
      ],
    },
    {
      key: 'legal',
      path: '/legal',
      title: { en: 'Company details and privacy', sv: 'Företagsuppgifter och integritet' },
      description: {
        en: 'Who is behind this website, and what happens with your details when you visit it.',
        sv: 'Vem som står bakom webbplatsen och vad som händer med dina uppgifter när du besöker den.',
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
