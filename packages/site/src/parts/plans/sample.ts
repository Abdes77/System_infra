import type { PlansCurrent } from './current.ts';
import type { PlansContent } from './index.tsx';

export const plansSamples: readonly PlansContent[] = [
  {
    title: { en: 'Choose your plan', ar: 'اختر خطتك' },
    text: {
      en: 'Every plan has all your customers, orders and invoices in one place.',
      ar: 'في كل خطة تجد عملاءك وطلباتك وفواتيرك في مكان واحد.',
    },
    items: [
      { plan: 'standard', offer: 'spring-start' },
      { plan: 'plus', offer: null },
    ],
    action: { en: 'Start now', ar: 'ابدأ الآن' },
    note: {
      en: 'You can change the plan later in your workspace.',
      ar: 'يمكنك تغيير الخطة لاحقًا في مساحة عملك.',
    },
  },
  {
    title: { en: 'What it costs', ar: 'كم يكلف' },
    text: null,
    items: [],
    action: { en: 'Go to signup', ar: 'إلى التسجيل' },
    note: null,
  },
];

type Card = PlansCurrent['cards'][0];

const trial: Card = {
  key: 'standard',
  name: 'Example Standard',
  description: {
    en: 'For a company that wants its customers, orders and invoices in one place.',
    ar: 'لشركة تريد عملاءها وطلباتها وفواتيرها في مكان واحد.',
  },
  seats: 3,
  price: { amount: 1250, currency: 'EUR', interval: 'month', tax: 'exclusive' },
  offer: {
    days: 10,
    cardRequired: false,
    title: { en: 'Try it in spring', ar: 'جرّبها في الربيع' },
    description: {
      en: 'Ten days with your own data. You decide afterwards.',
      ar: 'عشرة أيام مع بياناتك أنت، ثم تقرر بعد ذلك.',
    },
    leavesOut: true,
    seats: 5,
    records: 1000,
    someKinds: true,
  },
  after: { kind: 'next_offer', title: { en: 'The small start', ar: 'البداية الصغيرة' } },
  seller: 'Example Platform Ltd',
  link: { plan: 'standard', offer: 'spring-start', seats: 3 },
};
const paid: Card = {
  key: 'plus',
  name: 'Example Plus',
  description: {
    en: 'For several teams that work with the same customers.',
    ar: 'لعدة فرق تعمل مع العملاء أنفسهم.',
  },
  seats: 1,
  price: { amount: 24900, currency: 'SEK', interval: 'year', tax: 'inclusive' },
  offer: null,
  after: null,
  seller: 'Example Platform Ltd',
  link: { plan: 'plus', offer: null, seats: 1 },
};

/** Values of the loader `plans.current`; between them they have every case a card can show. */
export const plansCurrentSamples: readonly PlansCurrent[] = [
  { cards: [trial, paid] },
  {
    cards: [
      {
        ...paid,
        offer: {
          days: 30,
          cardRequired: true,
          title: null,
          description: null,
          leavesOut: false,
          seats: null,
          records: null,
          someKinds: false,
        },
        after: { kind: 'charged', title: null },
        link: { plan: 'plus', offer: 'with-card', seats: 1 },
      },
      {
        ...trial,
        seats: 1,
        offer: {
          days: null,
          cardRequired: false,
          title: { en: 'The small start', ar: 'البداية الصغيرة' },
          description: null,
          leavesOut: true,
          seats: 1,
          records: 200,
          someKinds: false,
        },
        after: null,
        link: { plan: 'standard', offer: 'small', seats: 1 },
      },
      // The price could not be read.
      { ...trial, price: null, after: { kind: 'read_only', title: null }, seller: null },
    ],
  },
  { cards: [] },
];
