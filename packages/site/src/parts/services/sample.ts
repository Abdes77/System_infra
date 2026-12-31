import type { ServicesContent } from './index.tsx';

export const servicesSamples: readonly ServicesContent[] = [
  {
    title: { en: 'What we do for your garden', ar: 'ما نقدمه لحديقتك' },
    intro: {
      en: 'We come with our own tools and take the cuttings away with us.',
      ar: 'نأتي بأدواتنا ونأخذ معنا بقايا التقليم.',
    },
    items: [
      {
        name: { en: 'Pruning of fruit trees', ar: 'تقليم الأشجار المثمرة' },
        text: {
          en: 'From January to March, before the buds open. We show you what to do yourself next year.',
          ar: 'من يناير إلى مارس قبل تفتح البراعم، ونريك ما يمكنك فعله بنفسك في العام المقبل.',
        },
        price: { en: '€65 per tree', ar: '65 يورو للشجرة' },
        picture: {
          image: 'garden-apple-tree',
          alt: {
            en: 'A gardener on a ladder prunes an apple tree',
            ar: 'بستاني على سلم يقلم شجرة تفاح',
          },
          width: 1500,
          height: 1000,
        },
        to: 'pruning',
      },
      {
        name: { en: 'Lawns', ar: 'العشب' },
        text: {
          en: 'Mowing every second week from April to October.',
          ar: 'قص العشب كل أسبوعين من أبريل إلى أكتوبر.',
        },
        price: { en: 'from €40 per visit', ar: 'من 40 يورو للزيارة' },
        picture: null,
        to: null,
      },
      {
        name: { en: 'Paths and low walls', ar: 'الممرات والجدران المنخفضة' },
        text: null,
        price: null,
        picture: {
          image: 'garden-path',
          alt: {
            en: 'A path of grey stone between two flower beds',
            ar: 'ممر من الحجر الرمادي بين حوضي زهور',
          },
          width: 1200,
          height: 1200,
        },
        to: 'https://stone.example.com/paths',
      },
    ],
  },
  {
    title: { en: 'Haircuts', ar: 'قص الشعر' },
    intro: null,
    items: [
      {
        name: { en: 'Cut and wash', ar: 'قص وغسل' },
        text: null,
        price: { en: '€38', ar: '38 يورو' },
        picture: null,
        to: null,
      },
    ],
  },
];
