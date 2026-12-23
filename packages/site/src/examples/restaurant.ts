// A Levantine restaurant in Malmö: Arabic first (right to left), then English and Swedish; dark.
// Telephone number from the range the Swedish regulator keeps for fiction; the registration number
// fails its own check digit.
import type { SiteDoc } from '../doc.ts';

export const restaurant: SiteDoc = {
  format: 1,
  name: 'شرفة النارنج',
  languages: ['ar', 'en', 'sv'],
  design: {
    colors: {
      page: '#181511',
      surface: '#26221c',
      text: '#f4f3f0',
      muted: '#c3b9ac',
      line: '#94826b',
      main: '#f2a541',
      onMain: '#000000',
      accent: '#e8785a',
      onAccent: '#000000',
      link: '#f2a541',
      focus: '#f2a541',
    },
    radius: 'large',
    font: 'alexandria',
    density: 'airy',
    header: 'center',
  },
  legal: {
    companyName: 'Narenjverandan Exempel AB',
    address: 'Exempeltorget 3, 211 00 Malmö',
    email: 'salam@narenj.example.com',
    phone: '+46 40 628 04 21',
    registerName: 'Bolagsverket',
    registerNumber: '559999-0002',
    vatNumber: 'SE559999000201',
    supervisor: 'Malmö stad, miljönämnden',
  },
  nav: ['menu', 'visit', 'groups'],
  footer: ['visit', 'legal', 'privacy'],
  pages: [
    {
      key: 'home',
      path: '/',
      title: {
        ar: 'مطبخ شامي على الفحم في قلب مالمو',
        en: 'Levantine cooking over charcoal in the heart of Malmö',
        sv: 'Levantinsk mat över kol mitt i Malmö',
      },
      description: {
        ar: 'مازة طازجة كل صباح، وخبز من فرننا، ومشاوٍ على الفحم. نستقبلكم للغداء والعشاء من الثلاثاء إلى الأحد.',
        en: 'Meze made fresh every morning, bread from our own oven and meat over charcoal. Lunch and dinner, Tuesday to Sunday.',
        sv: 'Meze lagad varje morgon, bröd ur egen ugn och kött över kol. Lunch och middag, tisdag till söndag.',
      },
      noindex: false,
      sections: [],
    },
    {
      key: 'menu',
      path: '/menu',
      title: { ar: 'قائمة الطعام', en: 'Menu', sv: 'Meny' },
      description: {
        ar: 'المازة والمشاوي والأطباق النباتية والحلويات، مع الأسعار ومسببات الحساسية.',
        en: 'Meze, grills, vegetarian dishes and desserts, with prices and allergens.',
        sv: 'Meze, grillat, vegetariska rätter och desserter, med priser och allergener.',
      },
      noindex: false,
      sections: [],
    },
    {
      key: 'visit',
      path: '/visit',
      title: {
        ar: 'العنوان وأوقات العمل',
        en: 'Address and opening hours',
        sv: 'Adress och öppettider',
      },
      description: {
        ar: 'كيف تصلون إلينا، ومتى نفتح، وكيف تحجزون طاولة.',
        en: 'How to find us, when we are open and how to book a table.',
        sv: 'Hur du hittar hit, när vi har öppet och hur du bokar bord.',
      },
      noindex: false,
      sections: [],
    },
    {
      key: 'groups',
      path: '/groups',
      title: {
        ar: 'المجموعات والمناسبات',
        en: 'Groups and celebrations',
        sv: 'Sällskap och fester',
      },
      description: {
        ar: 'غرفة خاصة تتسع لثلاثين ضيفًا وقوائم معدّة للمشاركة.',
        en: 'A private room for thirty guests and menus made for sharing.',
        sv: 'Ett eget rum för trettio gäster och menyer att dela på.',
      },
      noindex: false,
      sections: [],
    },
    {
      key: 'legal',
      path: '/legal',
      title: { ar: 'بيانات الشركة', en: 'Company details', sv: 'Företagsuppgifter' },
      description: {
        ar: 'الجهة المسؤولة عن هذا الموقع: اسم الشركة وعنوانها ورقم تسجيلها.',
        en: 'Who is behind this website: company name, address and registration.',
        sv: 'Vem som står bakom webbplatsen: företagsnamn, adress och registrering.',
      },
      noindex: true,
      sections: [],
    },
    {
      key: 'privacy',
      path: '/privacy',
      title: { ar: 'خصوصية بياناتكم', en: 'Your privacy', sv: 'Din integritet' },
      description: {
        ar: 'ما البيانات التي نحتفظ بها عند الحجز، ولماذا، ولأي مدة.',
        en: 'Which details we keep when you book, why we do so and for how long.',
        sv: 'Vilka uppgifter vi sparar när du bokar, varför vi gör det och hur länge.',
      },
      noindex: true,
      sections: [],
    },
  ],
};
