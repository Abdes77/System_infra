import type { CtaContent } from './index.tsx';

export const ctaSamples: readonly CtaContent[] = [
  {
    title: { en: 'Shall we have a look?', ar: 'هل نلقي نظرة؟' },
    text: {
      en: 'The first visit is free and you owe us nothing afterwards.',
      ar: 'الزيارة الأولى مجانية ولا يترتب عليكم بعدها أي شيء.',
    },
    action: { label: { en: 'Book a visit', ar: 'احجزوا زيارة' }, to: 'visit' },
    secondAction: { label: { en: 'Call us', ar: 'اتصلوا بنا' }, to: 'tel:+46 31 390 06 14' },
  },
  {
    title: { en: 'Order a cake', ar: 'اطلبوا كعكة' },
    text: null,
    action: {
      label: { en: 'Write to us', ar: 'اكتبوا إلينا' },
      to: 'mailto:cakes@bakery.example.com',
    },
    secondAction: null,
  },
];
