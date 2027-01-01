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
      sections: [
        {
          id: 'home-hero',
          part: 'hero',
          variant: 'panel',
          facts: [],
          content: {
            title: {
              ar: 'خبز من فرننا ومشاوٍ على الفحم',
              en: 'Bread from our oven, meat from the charcoal',
              sv: 'Bröd ur vår ugn, kött från kolgrillen',
            },
            intro: {
              ar: 'مطبخ شامي في قلب مالمو. نستقبلكم للغداء والعشاء من الثلاثاء إلى الأحد.',
              en: 'A Levantine kitchen in the heart of Malmö. Open for lunch and dinner, Tuesday to Sunday.',
              sv: 'Ett levantinskt kök mitt i Malmö. Öppet för lunch och middag, tisdag till söndag.',
            },
            action: {
              label: { ar: 'احجزوا طاولة', en: 'Book a table', sv: 'Boka bord' },
              to: 'tel:+46 40 628 04 21',
            },
            secondAction: {
              label: { ar: 'قائمة الطعام', en: 'See the menu', sv: 'Se menyn' },
              to: 'menu',
            },
            picture: {
              image: 'restaurant-table',
              alt: {
                ar: 'مائدة عليها حمص ومتبل وخبز ساخن',
                en: 'A table with hummus, moutabal and warm bread',
                sv: 'Ett bord med hummus, moutabal och varmt bröd',
              },
              width: 1920,
              height: 1280,
            },
          },
        },
        {
          id: 'home-dishes',
          part: 'services',
          variant: 'prices',
          facts: [],
          content: {
            title: {
              ar: 'أطباق يعود ضيوفنا من أجلها',
              en: 'Dishes our guests come back for',
              sv: 'Rätter som gästerna kommer tillbaka för',
            },
            intro: null,
            items: [
              {
                name: { ar: 'حمص بيروتي', en: 'Beirut hummus', sv: 'Hummus från Beirut' },
                text: {
                  ar: 'مع البقدونس والثوم وزيت الزيتون',
                  en: 'With parsley, garlic and olive oil',
                  sv: 'Med persilja, vitlök och olivolja',
                },
                price: { ar: '75 كرونة', en: 'SEK 75', sv: '75 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'فتوش', en: 'Fattoush', sv: 'Fattoush' },
                text: {
                  ar: 'خضار مقرمشة وخبز محمص وسماق',
                  en: 'Crisp vegetables, toasted bread and sumac',
                  sv: 'Krispiga grönsaker, rostat bröd och sumak',
                },
                price: { ar: '85 كرونة', en: 'SEK 85', sv: '85 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'شيش طاووق', en: 'Shish tawook', sv: 'Shish tawook' },
                text: {
                  ar: 'دجاج متبّل بالليمون، مع كريمة الثوم والبطاطا',
                  en: 'Chicken marinated in lemon, with garlic cream and potatoes',
                  sv: 'Citronmarinerad kyckling med vitlökskräm och potatis',
                },
                price: { ar: '195 كرونة', en: 'SEK 195', sv: '195 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'كنافة نابلسية', en: 'Knafeh from Nablus', sv: 'Knafeh från Nablus' },
                text: {
                  ar: 'تُقدَّم ساخنة بالجبن والقطر والفستق',
                  en: 'Served hot with cheese, syrup and pistachios',
                  sv: 'Serveras varm med ost, sockerlag och pistage',
                },
                price: { ar: '95 كرونة', en: 'SEK 95', sv: '95 kr' },
                picture: null,
                to: null,
              },
            ],
          },
        },
        {
          id: 'home-gallery',
          part: 'gallery',
          variant: 'grid',
          facts: [],
          content: {
            title: { ar: 'من مطبخنا', en: 'From our kitchen', sv: 'Ur vårt kök' },
            pictures: [
              {
                picture: {
                  image: 'restaurant-meze',
                  alt: {
                    ar: 'أطباق مازة صغيرة على مائدة خشبية',
                    en: 'Small plates of meze on a wooden table',
                    sv: 'Små mezetallrikar på ett träbord',
                  },
                  width: 1500,
                  height: 1000,
                },
                caption: {
                  ar: 'المازة كما تُقدَّم مساءً',
                  en: 'Meze as we serve it in the evening',
                  sv: 'Mezen så som vi serverar den på kvällen',
                },
              },
              {
                picture: {
                  image: 'restaurant-grill',
                  alt: {
                    ar: 'أسياخ لحم فوق الفحم',
                    en: 'Skewers over glowing charcoal',
                    sv: 'Spett över glödande kol',
                  },
                  width: 1500,
                  height: 1000,
                },
                caption: {
                  ar: 'الأسياخ على الفحم',
                  en: 'Skewers on the charcoal',
                  sv: 'Spetten på kolgrillen',
                },
              },
              {
                picture: {
                  image: 'restaurant-knafeh',
                  alt: {
                    ar: 'صينية كنافة خارجة من الفرن',
                    en: 'A tray of knafeh fresh from the oven',
                    sv: 'En form med knafeh direkt ur ugnen',
                  },
                  width: 1500,
                  height: 1000,
                },
                caption: null,
              },
            ],
          },
        },
        {
          id: 'home-story',
          part: 'text',
          variant: 'picture',
          facts: [],
          content: {
            title: {
              ar: 'الفرن يُشعل في السابعة صباحًا',
              en: 'The oven is lit at seven',
              sv: 'Ugnen tänds klockan sju',
            },
            body: {
              ar: 'نعجن الخبز ونحضّر المازة كل صباح، وما ينفد لا نعوّضه بشيء جاهز. لذلك قد يغيب طبق عن القائمة مساء السبت.\n\nلدينا أيضًا **غرفة خاصة تتسع لثلاثين ضيفًا**. [اقرأوا عن المجموعات والمناسبات](groups).',
              en: 'We knead the bread and make the meze every morning, and what runs out is not replaced with something ready-made. So a dish may be missing on a Saturday night.\n\nWe also have **a private room for thirty guests**. [Read about groups and celebrations](groups).',
              sv: 'Vi knådar brödet och lagar mezen varje morgon, och det som tar slut ersätts inte med något färdigköpt. Därför kan en rätt saknas en lördagskväll.\n\nVi har också **ett eget rum för trettio gäster**. [Läs om sällskap och fester](groups).',
            },
            picture: {
              image: 'restaurant-oven',
              alt: {
                ar: 'خباز يُخرج أرغفة مسطحة من فرن حجري',
                en: 'A baker takes flatbreads out of a stone oven',
                sv: 'En bagare tar ut tunnbröd ur en stenugn',
              },
              width: 1600,
              height: 1200,
            },
          },
        },
        {
          id: 'home-quotes',
          part: 'quotes',
          variant: 'single',
          facts: ['quote-guestbook-2026', 'quote-card-2026'],
          content: {
            title: {
              ar: 'ما كتبه ضيوفنا',
              en: 'What our guests wrote',
              sv: 'Så skrev våra gäster',
            },
            quotes: [
              {
                text: {
                  ar: 'ذكّرني الخبز بفرن جدتي في دمشق.',
                  en: 'The bread reminded me of my grandmother’s oven in Damascus.',
                  sv: 'Brödet påminde mig om min mormors ugn i Damaskus.',
                },
                who: 'Rima K.',
                source: {
                  ar: 'دفتر الضيوف، أبريل 2026',
                  en: 'Guest book, April 2026',
                  sv: 'Gästboken, april 2026',
                },
              },
              {
                text: {
                  ar: 'جئنا ثمانية أشخاص وخرجنا جميعًا سعداء.',
                  en: 'Eight of us came, and all eight left happy.',
                  sv: 'Vi kom åtta personer och alla gick nöjda hem.',
                },
                who: 'Erik',
                source: {
                  ar: 'بطاقة تركها على الطاولة',
                  en: 'A card left on the table',
                  sv: 'Ett kort som låg kvar på bordet',
                },
              },
              {
                text: {
                  ar: 'المتبل وحده يستحق الزيارة.',
                  en: 'The moutabal alone is worth the visit.',
                  sv: 'Bara moutabalen är värd besöket.',
                },
                who: null,
                source: null,
              },
            ],
          },
        },
        {
          id: 'home-contact',
          part: 'contact',
          variant: 'simple',
          facts: [],
          content: {
            title: {
              ar: 'احجزوا أو مرّوا بنا',
              en: 'Book a table or drop in',
              sv: 'Boka eller kom förbi',
            },
            intro: {
              ar: 'نحتفظ دائمًا ببضع طاولات لمن يأتي من دون حجز. للمجموعات من ثمانية أشخاص فأكثر، يرجى الاتصال بنا مسبقًا.',
              en: 'We always keep a few tables for guests without a booking. If you are eight or more, please call first.',
              sv: 'Vi håller alltid några bord lediga för gäster utan bokning. Är ni åtta eller fler, ring gärna först.',
            },
            address: 'Exempeltorget 3\n211 00 Malmö',
            phone: '+46 40 628 04 21',
            email: 'salam@narenj.example.com',
            map: 'https://maps.example.com/?q=Exempeltorget+3',
          },
        },
      ],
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
      sections: [
        {
          id: 'menu-meze',
          part: 'services',
          variant: 'prices',
          facts: [],
          content: {
            title: { ar: 'المازة', en: 'Meze', sv: 'Meze' },
            intro: {
              ar: 'ثلاثة أطباق أو أربعة تكفي شخصين، ومعها الخبز دائمًا.',
              en: 'Three or four plates are enough for two. Bread is always included.',
              sv: 'Tre eller fyra tallrikar räcker för två. Bröd ingår alltid.',
            },
            items: [
              {
                name: { ar: 'حمص بيروتي', en: 'Beirut hummus', sv: 'Hummus från Beirut' },
                text: {
                  ar: 'مع البقدونس والثوم وزيت الزيتون. يحتوي على السمسم.',
                  en: 'With parsley, garlic and olive oil. Contains sesame.',
                  sv: 'Med persilja, vitlök och olivolja. Innehåller sesam.',
                },
                price: { ar: '75 كرونة', en: 'SEK 75', sv: '75 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'متبل', en: 'Moutabal', sv: 'Moutabal' },
                text: {
                  ar: 'باذنجان مشوي على الفحم مع الطحينة. يحتوي على السمسم.',
                  en: 'Aubergine grilled over charcoal, with tahini. Contains sesame.',
                  sv: 'Kolgrillad aubergine med tahini. Innehåller sesam.',
                },
                price: { ar: '80 كرونة', en: 'SEK 80', sv: '80 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'فتوش', en: 'Fattoush', sv: 'Fattoush' },
                text: {
                  ar: 'خضار مقرمشة وخبز محمص وسماق. يحتوي على القمح.',
                  en: 'Crisp vegetables, toasted bread and sumac. Contains wheat.',
                  sv: 'Krispiga grönsaker, rostat bröd och sumak. Innehåller vete.',
                },
                price: { ar: '85 كرونة', en: 'SEK 85', sv: '85 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'كبة مقلية', en: 'Fried kibbeh', sv: 'Friterad kibbeh' },
                text: {
                  ar: 'أربع حبات محشوة باللحم والصنوبر. تحتوي على القمح.',
                  en: 'Four pieces filled with lamb and pine nuts. Contains wheat.',
                  sv: 'Fyra bitar fyllda med lamm och pinjenötter. Innehåller vete.',
                },
                price: { ar: '95 كرونة', en: 'SEK 95', sv: '95 kr' },
                picture: null,
                to: null,
              },
            ],
          },
        },
        {
          id: 'menu-grill',
          part: 'services',
          variant: 'prices',
          facts: [],
          content: {
            title: { ar: 'من الفحم', en: 'From the charcoal', sv: 'Från kolgrillen' },
            intro: null,
            items: [
              {
                name: { ar: 'شيش طاووق', en: 'Shish tawook', sv: 'Shish tawook' },
                text: {
                  ar: 'دجاج متبّل بالليمون، مع كريمة الثوم والبطاطا.',
                  en: 'Chicken marinated in lemon, with garlic cream and potatoes.',
                  sv: 'Citronmarinerad kyckling med vitlökskräm och potatis.',
                },
                price: { ar: '195 كرونة', en: 'SEK 195', sv: '195 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'كباب حلبي', en: 'Aleppo kebab', sv: 'Kebab från Aleppo' },
                text: {
                  ar: 'لحم غنم مفروم مع الفلفل الحلبي والبصل المشوي.',
                  en: 'Minced lamb with Aleppo pepper and grilled onion.',
                  sv: 'Lammfärs med aleppopeppar och grillad lök.',
                },
                price: { ar: '215 كرونة', en: 'SEK 215', sv: '215 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'سمك اليوم', en: 'Fish of the day', sv: 'Dagens fisk' },
                text: {
                  ar: 'سمكة كاملة مع الطحينة والليمون. تحتوي على السمك والسمسم.',
                  en: 'A whole fish with tahini and lemon. Contains fish and sesame.',
                  sv: 'Hel fisk med tahini och citron. Innehåller fisk och sesam.',
                },
                price: { ar: '245 كرونة', en: 'SEK 245', sv: '245 kr' },
                picture: null,
                to: null,
              },
              {
                name: { ar: 'خضار مشوية', en: 'Grilled vegetables', sv: 'Grillade grönsaker' },
                text: {
                  ar: 'قرنبيط وكوسا وفطر مع الفريكة. طبق نباتي.',
                  en: 'Cauliflower, courgette and mushrooms with freekeh. Vegan.',
                  sv: 'Blomkål, zucchini och svamp med freekeh. Vegansk.',
                },
                price: { ar: '175 كرونة', en: 'SEK 175', sv: '175 kr' },
                picture: null,
                to: null,
              },
            ],
          },
        },
        {
          id: 'menu-allergies',
          part: 'text',
          variant: 'plain',
          facts: [],
          content: {
            title: {
              ar: 'هل لديكم حساسية؟',
              en: 'Do you have an allergy?',
              sv: 'Har du en allergi?',
            },
            body: {
              ar: 'أخبرونا قبل أن تطلبوا. نستخدم السمسم والمكسرات والقمح كل يوم في مطبخ واحد، ولا يمكننا أن نعد بأن طبقًا يخلو تمامًا من آثارها.',
              en: 'Tell us before you order. We use sesame, nuts and wheat every day in one kitchen, and cannot promise that a dish is entirely free of traces.',
              sv: 'Säg till innan du beställer. Vi använder sesam, nötter och vete varje dag i ett och samma kök och kan inte lova att en rätt är helt fri från spår.',
            },
            picture: null,
          },
        },
      ],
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
      sections: [
        {
          id: 'visit-hours',
          part: 'hours',
          variant: 'table',
          facts: [],
          content: {
            title: { ar: 'متى نستقبلكم', en: 'When we are open', sv: 'När vi har öppet' },
            days: [
              [],
              [
                { from: '11:30', to: '14:30' },
                { from: '17:00', to: '22:00' },
              ],
              [
                { from: '11:30', to: '14:30' },
                { from: '17:00', to: '22:00' },
              ],
              [
                { from: '11:30', to: '14:30' },
                { from: '17:00', to: '22:00' },
              ],
              [
                { from: '11:30', to: '14:30' },
                { from: '17:00', to: '24:00' },
              ],
              [{ from: '12:00', to: '24:00' }],
              [{ from: '12:00', to: '21:00' }],
            ],
            note: {
              ar: 'يستقبل المطبخ آخر طلب قبل الإغلاق بساعة. لحجز طاولة، اتصلوا بنا في أوقات العمل.',
              en: 'The kitchen takes the last order an hour before we close. To book a table, call us while we are open.',
              sv: 'Köket tar emot sista beställningen en timme innan vi stänger. Ring oss när vi har öppet för att boka bord.',
            },
          },
        },
        {
          id: 'visit-contact',
          part: 'contact',
          variant: 'cards',
          facts: [],
          content: {
            title: { ar: 'كيف تصلون إلينا', en: 'How to find us', sv: 'Så hittar du hit' },
            intro: null,
            address: 'Exempeltorget 3\n211 00 Malmö',
            phone: '+46 40 628 04 21',
            email: 'salam@narenj.example.com',
            map: 'https://maps.example.com/?q=Exempeltorget+3',
          },
        },
        {
          id: 'visit-form',
          part: 'form',
          variant: 'card',
          facts: [],
          content: {
            title: {
              ar: 'اطلبوا عرضًا لمناسبتكم',
              en: 'Ask about catering',
              sv: 'Fråga om catering',
            },
            intro: null,
            message: false,
            questions: [
              {
                kind: 'date',
                label: { ar: 'في أي يوم؟', en: 'Which day?', sv: 'Vilken dag?' },
                required: true,
                options: null,
              },
              {
                kind: 'text',
                label: { ar: 'كم عدد الضيوف؟', en: 'How many guests?', sv: 'Hur många gäster?' },
                required: true,
                options: null,
              },
              {
                kind: 'yesNo',
                label: {
                  ar: 'هل تريدون التوصيل؟',
                  en: 'Should we deliver?',
                  sv: 'Ska vi leverera?',
                },
                required: false,
                options: null,
              },
              {
                kind: 'longText',
                label: {
                  ar: 'ما المناسبة، وكيف تتخيلونها؟',
                  en: 'What is the occasion, and how do you picture it?',
                  sv: 'Vad är det för tillfälle, och hur tänker du dig det?',
                },
                required: false,
                options: null,
              },
            ],
            button: { ar: 'أرسلوا الطلب', en: 'Send the enquiry', sv: 'Skicka förfrågan' },
            thanks: null,
          },
        },
        {
          id: 'visit-area',
          part: 'area',
          variant: 'tags',
          facts: [],
          content: {
            title: {
              ar: 'نوصّل طلبات المناسبات إلى',
              en: 'We deliver catering to',
              sv: 'Vi levererar catering till',
            },
            intro: {
              ar: 'للطلبات من خمسة عشر شخصًا فأكثر، قبل الموعد بثلاثة أيام.',
              en: 'For fifteen people or more, ordered three days ahead.',
              sv: 'För femton personer eller fler, beställt tre dagar i förväg.',
            },
            places: ['Malmö', 'Lund', 'Lomma', 'Burlöv', 'Staffanstorp', 'Vellinge'],
            map: 'https://maps.example.com/?q=Malmo',
          },
        },
      ],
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
      sections: [
        {
          id: 'groups-team',
          part: 'team',
          variant: 'list',
          facts: [],
          content: {
            title: {
              ar: 'من يستقبل مجموعتكم',
              en: 'Who looks after your party',
              sv: 'De som tar hand om ert sällskap',
            },
            intro: null,
            members: [
              {
                name: 'Samira Haddad',
                role: { ar: 'مسؤولة الحجوزات', en: 'Bookings', sv: 'Bokningar' },
                text: {
                  ar: 'ترتّب معكم القائمة والمقاعد ومواعيد التقديم.',
                  en: 'Plans the menu, the seating and the timing with you.',
                  sv: 'Planerar menyn, placeringen och tiderna med er.',
                },
                picture: {
                  image: 'restaurant-samira',
                  alt: {
                    ar: 'سميرة حداد عند مدخل المطعم',
                    en: 'Samira Haddad at the door of the restaurant',
                    sv: 'Samira Haddad i restaurangens entré',
                  },
                  width: 1200,
                  height: 1200,
                },
                phone: '+46 40 628 04 22',
                email: 'groups@narenj.example.com',
              },
              {
                name: 'Karim Nassar',
                role: { ar: 'الطاهي', en: 'Chef', sv: 'Kock' },
                text: {
                  ar: 'يطهو للمناسبات منذ اثني عشر عامًا.',
                  en: 'Has cooked for celebrations for twelve years.',
                  sv: 'Har lagat mat till fester i tolv år.',
                },
                picture: null,
                phone: null,
                email: null,
              },
            ],
          },
        },
        {
          id: 'groups-faq',
          part: 'faq',
          variant: 'open',
          facts: [],
          content: {
            title: {
              ar: 'أسئلة عن المناسبات',
              en: 'Questions about celebrations',
              sv: 'Frågor om fester',
            },
            items: [
              {
                question: {
                  ar: 'كم ضيفًا تتسع الغرفة؟',
                  en: 'How many guests fit in the room?',
                  sv: 'Hur många gäster får plats i rummet?',
                },
                answer: {
                  ar: 'حتى **ثلاثين ضيفًا** جلوسًا.',
                  en: 'Up to **thirty guests** seated.',
                  sv: 'Upp till **trettio sittande gäster**.',
                },
              },
              {
                question: {
                  ar: 'هل يمكن إحضار كعكة خاصة بنا؟',
                  en: 'May we bring our own cake?',
                  sv: 'Får vi ta med en egen tårta?',
                },
                answer: {
                  ar: 'نعم، أخبرونا بذلك عند الحجز. نقدّم الأطباق والشوك من دون رسوم.',
                  en: 'Yes, tell us when you book. Plates and forks are free of charge.',
                  sv: 'Ja, säg till när ni bokar. Tallrikar och gafflar kostar ingenting.',
                },
              },
            ],
          },
        },
        {
          id: 'groups-cta',
          part: 'cta',
          variant: 'band',
          facts: [],
          content: {
            title: {
              ar: 'هل تخططون لمناسبة؟',
              en: 'Are you planning a celebration?',
              sv: 'Planerar ni en fest?',
            },
            text: {
              ar: 'اتصلوا بنا قبل أسبوع على الأقل.',
              en: 'Call us at least a week ahead.',
              sv: 'Ring oss minst en vecka i förväg.',
            },
            action: {
              label: { ar: 'اتصلوا بنا', en: 'Call us', sv: 'Ring oss' },
              to: 'tel:+46 40 628 04 21',
            },
            secondAction: {
              label: { ar: 'قائمة الطعام', en: 'See the menu', sv: 'Se menyn' },
              to: 'menu',
            },
          },
        },
      ],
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
      sections: [
        {
          id: 'legal-details',
          part: 'legal',
          variant: 'imprint',
          facts: [],
          content: { title: null, extra: null },
        },
      ],
    },
    {
      key: 'privacy',
      path: '/privacy',
      title: { ar: 'خصوصية بياناتكم', en: 'Your privacy', sv: 'Din integritet' },
      description: {
        ar: 'ماذا يحدث لبياناتكم عند زيارة هذا الموقع أو الاتصال بنا أو حجز طاولة.',
        en: 'What happens with your details when you visit this website, contact us or book a table.',
        sv: 'Vad som händer med dina uppgifter när du besöker webbplatsen, kontaktar oss eller bokar bord.',
      },
      noindex: true,
      sections: [
        {
          id: 'privacy-text',
          part: 'legal',
          variant: 'privacy',
          facts: [],
          content: {
            title: null,
            extra: {
              ar: '## عند حجز طاولة\n\nنسجّل اسمكم ورقم هاتفكم وعدد الضيوف وموعد الحجز، كي تكون الطاولة جاهزة عند وصولكم ونتمكن من الاتصال بكم إذا طرأ تغيير.',
              en: '## When you book a table\n\nWe write down your name, your telephone number, the number of guests and the time, so that the table is ready when you arrive and we can call you if something changes.',
              sv: '## När du bokar bord\n\nVi skriver upp ditt namn, ditt telefonnummer, antalet gäster och tiden, så att bordet är klart när ni kommer och vi kan ringa om något ändras.',
            },
          },
        },
      ],
    },
  ],
};
