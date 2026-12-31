import type { HoursContent } from './index.tsx';

const day = [{ from: '08:00', to: '17:00' }];

export const hoursSamples: readonly HoursContent[] = [
  {
    title: { en: 'When the café is open', ar: 'أوقات عمل المقهى' },
    days: [
      [],
      [{ from: '07:30', to: '15:00' }],
      [{ from: '07:30', to: '15:00' }],
      [
        { from: '07:30', to: '10:30' },
        { from: '11:30', to: '15:00' },
        { from: '18:00', to: '22:00' },
      ],
      [
        { from: '07:30', to: '15:00' },
        { from: '18:00', to: '24:00' },
      ],
      [{ from: '10:00', to: '24:00' }],
      [],
    ],
    note: {
      en: 'The kitchen closes half an hour before we do. We are closed on public holidays.',
      ar: 'يغلق المطبخ قبل موعد إغلاقنا بنصف ساعة. نغلق في أيام العطل الرسمية.',
    },
  },
  {
    title: { en: 'Opening hours', ar: 'أوقات العمل' },
    days: [day, day, day, day, day, [], []],
    note: null,
  },
];
