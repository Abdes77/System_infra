import type { TextContent } from './index.tsx';

export const textSamples: readonly TextContent[] = [
  {
    title: { en: 'A bakery that starts at three', ar: 'مخبز يبدأ يومه في الثالثة فجرًا' },
    body: {
      en: `Our dough rests for **a whole night** before it meets the oven. That is why the crust is dark and the bread keeps for days.

## What goes into it

- flour from two mills in the county
- water, salt and a sourdough *from 1998*
- nothing else

Would you like to see it? [Come along one morning](visit), or read about the grain at [the mill](https://mill.example.com/).`,
      ar: `يرتاح عجيننا **ليلة كاملة** قبل أن يدخل الفرن، ولهذا تكون القشرة داكنة ويبقى الخبز طريًا أيامًا.

## ما الذي نضعه فيه

- طحين من مطحنتين في المنطقة
- ماء وملح وخميرة طبيعية *منذ عام 1998*
- لا شيء غير ذلك

هل تودون رؤية ذلك؟ [زورونا ذات صباح](visit)، أو اقرأوا عن القمح لدى [المطحنة](https://mill.example.com/).`,
    },
    picture: {
      image: 'bakery-loaves',
      alt: {
        en: 'Dark round loaves cooling on a wooden rack',
        ar: 'أرغفة مستديرة داكنة تبرد على رف خشبي',
      },
      width: 1600,
      height: 1200,
    },
  },
  {
    title: null,
    body: {
      en: 'We are closed from 24 to 26 December. Orders placed before noon on the 23rd are ready the same day.',
      ar: 'نغلق من 24 إلى 26 ديسمبر. الطلبات التي تصلنا قبل ظهر يوم 23 تكون جاهزة في اليوم نفسه.',
    },
    picture: null,
  },
];
