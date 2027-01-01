import type { GalleryContent } from './index.tsx';

export const gallerySamples: readonly GalleryContent[] = [
  {
    title: { en: 'Gardens we have made', ar: 'حدائق أنجزناها' },
    pictures: [
      {
        picture: {
          image: 'garden-terrace',
          alt: {
            en: 'A terrace of pale stone beside a lawn',
            ar: 'شرفة من الحجر الفاتح بجانب العشب',
          },
          width: 1600,
          height: 1200,
        },
        caption: { en: 'A terrace in Partille, spring', ar: 'شرفة في بارتيله، في الربيع' },
      },
      {
        picture: {
          image: 'garden-hedge',
          alt: { en: 'A newly clipped hedge', ar: 'سياج نباتي قُصّ حديثًا' },
          width: 1500,
          height: 1000,
        },
        caption: { en: 'The hedge after its first cut', ar: 'السياج بعد قصّه الأول' },
      },
      {
        picture: {
          image: 'garden-pond',
          alt: { en: 'A small pond with water lilies', ar: 'بركة صغيرة فيها زنابق الماء' },
          width: 1200,
          height: 1200,
        },
        caption: { en: 'A pond for frogs', ar: 'بركة للضفادع' },
      },
    ],
  },
  {
    title: null,
    pictures: [
      {
        picture: {
          image: 'shop-window',
          alt: { en: 'The window of the shop', ar: 'واجهة المتجر' },
          width: 1200,
          height: 900,
        },
        caption: null,
      },
    ],
  },
];
