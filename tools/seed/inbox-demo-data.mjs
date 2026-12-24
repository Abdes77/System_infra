// What the inbox demo tells (inbox-demo.mjs): the leads with their messages, the meeting hours
// and the coming meetings. All of it is made up.

/**
 * `from`: `customer`, a member who answers (`sales`, `admin`), a member whose answer fails to go
 * out (`failed`) or the AI, whose answer waits as a draft (`draft`). `gap`: minutes since the
 * line before.
 */
const line = ([from, text, gap = 3]) => ({ from, text, gap });
const HOUR = 60;
const DAY = 24 * HOUR;

/** Nora's conversation: long, so that a screen has more than one page of messages (60 lines). */
const NORA = [
  ['customer', 'Hello, my kitchen is from the nineties and I would like to have it replaced.'],
  ['customer', 'Do you also take out the old one?', 1],
  [
    'sales',
    'Hello Nora, thank you for writing. Yes, we remove the old kitchen and recycle it.',
    14,
  ],
  ['customer', 'That is good to hear.'],
  ['customer', 'The room is 3.6 by 2.9 metres, with one window and a door to the garden.', 2],
  ['sales', 'Thank you. Do you know already which side the sink should be on?', 6],
  ['customer', 'Under the window, where it is now.'],
  ['customer', 'And I would like a dishwasher next to it. There is none today.'],
  ['sales', 'That works, the water connection is right there.', 5],
  ['customer', 'How long does a kitchen like that take?', 4],
  ['sales', 'About six weeks from the order to the first day, and then five days of work.', 7],
  ['customer', 'Five days is fine. We can cook at my sister’s place.'],
  ['customer', 'I will talk to my husband tonight and come back to you.', 2],
  ['customer', 'Good morning, we both like the idea.', 15 * HOUR],
  ['customer', 'He asks whether the fronts can be real wood.', 1],
  ['sales', 'Good morning! Yes: oak, ash or birch, oiled or painted.', 22],
  ['customer', 'Oak, oiled. That was quick to decide.'],
  ['customer', 'What about the worktop?', 1],
  ['sales', 'With oiled oak most people choose a light stone or a laminate that looks like it.', 9],
  ['customer', 'Is the stone much more expensive?'],
  ['sales', 'For your room it is roughly 900 more than laminate.', 4],
  ['customer', 'Then stone. We only do this once.', 6],
  ['customer', 'Can we keep the floor?', 2],
  ['sales', 'If it runs under the old cabinets, yes. Can you look behind the plinth?', 5],
  ['customer', 'I looked. It does run all the way to the wall.', 35],
  ['sales', 'Perfect, then the floor stays.', 8],
  ['customer', 'One more thing: the oven should be at eye level. My back will thank me.', 3 * HOUR],
  ['sales', 'Of course. We put it in a tall cabinet beside the fridge.', 18],
  ['customer', 'Is there still room for a broom cupboard then?', 4],
  ['sales', 'A narrow one of 30 centimetres, yes.', 6],
  ['customer', 'Wonderful.', 1],
  ['customer', 'Hello again. I measured the window: the sill is 104 centimetres high.', 20 * HOUR],
  ['customer', 'Is that enough for the worktop?', 1],
  ['sales', 'Yes, the worktop is at 92. You even get a small shelf for herbs.', 25],
  ['customer', 'My daughter wants to know if she can choose the handles.', 5],
  ['sales', 'She can! I will bring samples when we come to measure.', 4],
  ['customer', 'She says brass. She is nine.', 2],
  ['sales', 'Brass and oiled oak go very well together. Good taste.', 3],
  ['customer', 'What does the whole thing cost, more or less?', 2 * HOUR],
  [
    'sales',
    'Between 14,500 and 16,000, with the appliances. The exact price comes after measuring.',
    16,
  ],
  ['customer', 'That is within what we planned.', 7],
  ['customer', 'Can we pay in two parts?', 1],
  ['sales', 'Yes: 40 percent with the order and the rest when everything is done.', 6],
  ['customer', 'Good.', 2],
  ['customer', 'Good morning. Does somebody have to be at home when you measure?', 21 * HOUR],
  ['sales', 'Good morning, Nora. Yes, for about an hour.', 31],
  ['customer', 'Mornings are best for me, before eleven.', 9],
  ['sales', 'I have noted it. You will get a proposal for a time today.', 5],
  ['customer', 'Thank you. There is parking in front of the house.', 3],
  ['customer', 'And please ring twice, the bell is not very loud.', 1],
  ['sales', 'Noted: parking in front, ring twice.', 12],
  ['customer', 'My husband asks about the lights under the wall cabinets.', 5 * HOUR],
  ['sales', 'They are included, warm white, with a switch beside the hob.', 11],
  ['customer', 'He is happy now.', 2],
  ['customer', 'Is there anything we should prepare before you come?', 17 * HOUR],
  ['sales', 'Only one thing: please clear the space under the sink, so we can see the pipes.', 13],
  ['customer', 'Will do.', 4],
  ['customer', 'I found the plan of the house from 1996. Shall I bring it out?', 40],
  ['sales', 'Please do, that saves us half an hour. The time for measuring is booked.', 9],
  ['sales', 'See you then, Nora. Write here if anything changes.', 1],
];

/**
 * The leads, the one who wrote last first. `last`: how many minutes ago the last line was
 * written. `read`: somebody opened the conversation without answering (an answer marks it read).
 * `lastFirst`: the last line is made right after the first (`orderOf` of inbox-demo.mjs); only for a
 * conversation that ends with two answers, since an answer marks all that came before it as read.
 * `key`: the sender's id on the test channel, also the start of each message's id.
 */
export const DEMO_LEADS = [
  {
    key: 'demo-amal',
    name: 'أمل حداد',
    email: 'amal.haddad@example.com',
    phone: '+12025550143',
    last: 14,
    lines: [
      ['customer', 'مرحبا، أبحث عن مطبخ صغير لشقة جديدة.'],
      ['customer', 'هل يمكنكم زيارتنا هذا الأسبوع لأخذ القياسات؟', 2],
    ],
  },
  {
    key: 'demo-maja',
    name: 'Maja Lindqvist',
    email: 'maja.lindqvist@example.com',
    phone: '+46701740612',
    last: 52,
    assignee: 'admin',
    lines: [
      ['customer', 'Hej! Vi vill byta tre fönster på övervåningen. Gör ni sådant?', 0],
      ['admin', 'Hej Maja! Ja, det gör vi. Vet du ungefär hur stora de är?', 26],
      ['customer', 'Två är 90 gånger 120 och ett är lite mindre.', 19],
      ['customer', 'Kan ni ge ett pris före helgen?', 1],
    ],
  },
  {
    key: 'demo-camille',
    name: 'Camille Laurent',
    email: 'camille.laurent@example.com',
    phone: '+33639980027',
    last: 2 * HOUR,
    lines: [
      ['customer', 'Bonjour, est-ce que vous posez aussi des plans de travail en bois ?'],
      [
        'draft',
        'Bonjour Camille, oui, nous posons des plans de travail en chêne, en frêne et en bouleau. Quelle est la longueur du vôtre ?',
        1,
      ],
    ],
  },
  {
    key: 'demo-nora',
    name: 'Nora Whitfield',
    email: 'nora.whitfield@example.com',
    phone: '+15125550118',
    last: 5 * HOUR,
    assignee: 'sales',
    lastFirst: true,
    lines: NORA,
  },
  {
    key: 'demo-oliver',
    name: 'Oliver Grant',
    email: 'oliver.grant@example.com',
    phone: '+15125550164',
    last: 9 * HOUR,
    assignee: 'sales',
    lines: [
      ['customer', 'Hi, one of the drawers you fitted last month does not close any more.'],
      ['sales', 'Hi Oliver, sorry to hear that. Is it the top one or one below?', 17],
      ['customer', 'The top one, next to the hob.', 6],
      ['failed', 'Thank you. We send somebody with a new runner this week.', 12],
    ],
  },
  {
    key: 'demo-jonas',
    name: 'Jonas Becker',
    email: 'jonas.becker@example.com',
    phone: '+493023125047',
    last: DAY + 4 * HOUR,
    assignee: 'admin',
    lines: [
      [
        'customer',
        'Guten Tag, wir richten ein Büro für zwölf Personen ein und brauchen eine Teeküche.',
      ],
      ['admin', 'Guten Tag Herr Becker, sehr gern. Gibt es schon einen Wasseranschluss?', 38],
      ['customer', 'Ja, an der hinteren Wand.', 11],
      ['admin', 'Dann schauen wir uns den Raum an. Der Termin steht im Kalender.', 8],
      ['customer', 'Vielen Dank, bis dann.', 5],
      ['admin', 'Bis dann!', 3],
    ],
  },
  {
    key: 'demo-lucia',
    name: 'Lucía Ferrer',
    email: 'lucia.ferrer@example.com',
    last: 2 * DAY + 3 * HOUR,
    read: true,
    lines: [
      ['customer', 'Buenos días, ¿trabajan también fuera de la ciudad?'],
      ['customer', 'Estamos a unos cuarenta kilómetros al norte.', 2],
    ],
  },
  {
    key: 'demo-tomasz',
    name: 'Tomasz Zieliński',
    email: 'tomasz.zielinski@example.com',
    last: 6 * DAY,
    assignee: 'sales',
    status: 'closed',
    lines: [
      ['customer', 'Dzień dobry, czy naprawiają Państwo stare drzwi?'],
      ['sales', 'Dzień dobry, niestety nie. Montujemy tylko nowe drzwi i okna.', 44],
      ['customer', 'Rozumiem, dziękuję za szybką odpowiedź.', 10],
      ['sales', 'Dziękujemy za wiadomość i życzymy powodzenia!', 4],
    ],
  },
].map((lead) => ({ ...lead, lines: lead.lines.map(line) }));

/** How many minutes ago each line of `lead` was written. */
export function minutesBefore(lead) {
  const ago = [];
  let minutes = lead.last;
  for (let i = lead.lines.length - 1; i >= 0; i--) {
    ago[i] = minutes;
    minutes += lead.lines[i].gap;
  }
  return ago;
}

const WORKDAY = [
  { open: '08:00', close: '12:00' },
  { open: '13:00', close: '17:00' },
];
const WEEKEND = [{ open: '10:00', close: '14:00' }];

/** The meeting hours: every day of the week has some, so a free time can be booked on any day. */
export const DEMO_RULES = {
  timeZone: 'Europe/Stockholm',
  weekly: {
    monday: WORKDAY,
    tuesday: WORKDAY,
    wednesday: WORKDAY,
    thursday: WORKDAY,
    friday: WORKDAY,
    saturday: WEEKEND,
    sunday: WEEKEND,
  },
  meetingMinutes: 60,
  slotStepMinutes: 30,
  bufferAfterMinutes: 30,
  minLeadHours: 2,
  maxDaysAhead: 21,
};

/** The coming meetings, each in the first free time at least `afterHours` from now. */
export const DEMO_MEETINGS = [
  {
    by: 'sales',
    afterHours: 40,
    title: 'Measuring the kitchen',
    customer: {
      name: 'Nora Whitfield',
      email: 'nora.whitfield@example.com',
      phone: '+15125550118',
    },
    location: '12 Example Lane',
    notes: 'Parking in front of the house. Ring twice.',
  },
  {
    by: 'admin',
    afterHours: 5 * 24,
    title: 'Teeküche im neuen Büro',
    customer: {
      name: 'Jonas Becker',
      email: 'jonas.becker@example.com',
      phone: '+493023125047',
    },
    location: 'Musterweg 4',
  },
];
