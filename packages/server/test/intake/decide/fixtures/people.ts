// Made-up address books (Q40.613), written for these tests. Nobody in them is real: addresses only
// under example.com, example.org, example.net and *.example, numbers only from the ranges kept for
// fiction. The truth (who is who, and the key a value stands for) comes from how a book is made,
// never from a function under test.
import { int, pick, random, shuffle } from './random.ts';

export type Language = 'en' | 'nl' | 'fr' | 'ar';
/** A name and the Latin letters its e-mail address is made of. */
export interface Name {
  name: string;
  slug: string;
  language: Language;
  kind: 'person' | 'business';
}

type Pair = readonly [name: string, slug: string];

const PEOPLE: Record<Language, readonly Pair[]> = {
  en: [
    ['Harriet Penwick', 'harriet.penwick'],
    ['Oliver Thornbury', 'oliver.thornbury'],
    ['Mabel Ashcombe', 'mabel.ashcombe'],
    ['Silas Whitlock', 'silas.whitlock'],
    ['Edith Marlowe-Finch', 'edith.marlowe-finch'],
    ['Rufus Kettleby', 'rufus.kettleby'],
    ['Clara Dunmore', 'clara.dunmore'],
    ['Jasper Holloway', 'jasper.holloway'],
    ["Nora O'Fennel", 'nora.ofennel'],
    ['Theodore Brackley', 'theodore.brackley'],
    ['Ivy Longstaff', 'ivy.longstaff'],
    ['Barnaby Quill', 'barnaby.quill'],
    ['Phoebe Larkspur', 'phoebe.larkspur'],
    ['Desmond Yarrow', 'desmond.yarrow'],
    ['Winifred Sable', 'winifred.sable'],
    ['Callum Redfern', 'callum.redfern'],
    ['Beatrice Holm', 'beatrice.holm'],
    ['Leonard Tidewell', 'leonard.tidewell'],
    ['Poppy Greaves', 'poppy.greaves'],
    ['Marcus Elderby', 'marcus.elderby'],
    ['Agnes Farrowdale', 'agnes.farrowdale'],
    ['Tobias Wren', 'tobias.wren'],
    ['Lydia Stonebridge', 'lydia.stonebridge'],
    ['Hugo Pemberley', 'hugo.pemberley'],
    ['Florence Tack', 'florence.tack'],
    ['Miles Overbeck', 'miles.overbeck'],
    ['Rosalind Peake', 'rosalind.peake'],
    ['Gideon Marsh', 'gideon.marsh'],
    ['Tess Applegarth', 'tess.applegarth'],
    ['Duncan Rosswell', 'duncan.rosswell'],
    ['Imogen Hartley-Voss', 'imogen.hartley-voss'],
    ['Walter Brindle', 'walter.brindle'],
    ['Cecily Dray', 'cecily.dray'],
    ['Ambrose Nettle', 'ambrose.nettle'],
    ['Joan Lockridge', 'joan.lockridge'],
    ['Felix Underhill', 'felix.underhill'],
    ['Marianne Cobb', 'marianne.cobb'],
    ['Reuben Halsey', 'reuben.halsey'],
    ['Dorothy Vance-Lyle', 'dorothy.vance-lyle'],
    ['Alfie Summerscale', 'alfie.summerscale'],
  ],
  nl: [
    ['Sanne van der Molen', 'sanne.vandermolen'],
    ['Joost Hagedoorn', 'joost.hagedoorn'],
    ['Femke Rietveld-Smit', 'femke.rietveld-smit'],
    ['Daan Koolwijk', 'daan.koolwijk'],
    ['Maartje ten Broeke', 'maartje.tenbroeke'],
    ['Willem Oosterling', 'willem.oosterling'],
    ['Lotte Zandstra', 'lotte.zandstra'],
    ['Pieter-Jan Vlasblom', 'pieterjan.vlasblom'],
    ['Noor Achterberg', 'noor.achterberg'],
    ['Geert Wijnhoven', 'geert.wijnhoven'],
    ['Zoë Brinkhuis', 'zoe.brinkhuis'],
    ['Ruben de Klerk', 'ruben.deklerk'],
    ['Anouk Steenwinkel', 'anouk.steenwinkel'],
    ['Thijs Boonstra', 'thijs.boonstra'],
    ['Marijke Hofland', 'marijke.hofland'],
    ['Bram van Eikeren', 'bram.vaneikeren'],
    ['Iris Kwakernaak', 'iris.kwakernaak'],
    ['Sjoerd Plantinga', 'sjoerd.plantinga'],
    ['Hanneke Veldkamp', 'hanneke.veldkamp'],
    ['Koen Dijkgraaf', 'koen.dijkgraaf'],
    ['Merel Tuinstra', 'merel.tuinstra'],
    ['Lars Nieuwkerk', 'lars.nieuwkerk'],
    ['Roos van den Akker', 'roos.vandenakker'],
    ['Gijs Molenbeek', 'gijs.molenbeek'],
    ['Eline Postmus', 'eline.postmus'],
    ['Hidde Rozeboom', 'hidde.rozeboom'],
    ['Trijntje Wassenberg', 'trijntje.wassenberg'],
    ['Casper Duinhoven', 'casper.duinhoven'],
    ['Wietske Haverkort', 'wietske.haverkort'],
    ['Niels Overgaauw', 'niels.overgaauw'],
    ['Renée Lindeboom', 'renee.lindeboom'],
    ['Jelle Schipperheijn', 'jelle.schipperheijn'],
    ['Fleur Kruithof', 'fleur.kruithof'],
    ['Teun Barneveld', 'teun.barneveld'],
    ['Mirthe Zonneveld', 'mirthe.zonneveld'],
    ['Aart Klinkhamer', 'aart.klinkhamer'],
    ['Saskia Vreugdenhil', 'saskia.vreugdenhil'],
    ['Floris Hekkert', 'floris.hekkert'],
    ['Ilse Terpstra-Bos', 'ilse.terpstra-bos'],
    ['Wouter Grashof', 'wouter.grashof'],
  ],
  fr: [
    ['Amélie Rochebrune', 'amelie.rochebrune'],
    ['Baptiste Larivoire', 'baptiste.larivoire'],
    ['Chloé Montferrand', 'chloe.montferrand'],
    ['Étienne Valcourt', 'etienne.valcourt'],
    ['Jean-Loup Desrosiers', 'jeanloup.desrosiers'],
    ['Marguerite Aubépin', 'marguerite.aubepin'],
    ['Théo Chastaing', 'theo.chastaing'],
    ['Solène Beaurepaire', 'solene.beaurepaire'],
    ['Lucien Fontvieille', 'lucien.fontvieille'],
    ['Anne-Laure Briand', 'annelaure.briand'],
    ['Gaspard Tournemine', 'gaspard.tournemine'],
    ['Inès Clairval', 'ines.clairval'],
    ['Rémi Sauvageot', 'remi.sauvageot'],
    ['Odile Grandpré', 'odile.grandpre'],
    ['Côme Villedieu', 'come.villedieu'],
    ['Maëlle Durivage', 'maelle.durivage'],
    ['Fabrice Lestrange', 'fabrice.lestrange'],
    ['Noémie Castelnau', 'noemie.castelnau'],
    ['Aurélien Pradier', 'aurelien.pradier'],
    ['Bérénice Malherbe', 'berenice.malherbe'],
    ['Hugues Bellerive', 'hugues.bellerive'],
    ['Clémence Vauquelin', 'clemence.vauquelin'],
    ['Yann Kerbrat', 'yann.kerbrat'],
    ['Ségolène Dumoulin', 'segolene.dumoulin'],
    ['Florian Cazenave', 'florian.cazenave'],
    ['Mathilde Rougemont', 'mathilde.rougemont'],
    ['Pascal Entremont', 'pascal.entremont'],
    ['Louison Garrigue', 'louison.garrigue'],
    ['Édouard Sorbier', 'edouard.sorbier'],
    ['Capucine Delorme', 'capucine.delorme'],
    ['Thibault Marchenoir', 'thibault.marchenoir'],
    ['Élodie Champfleury', 'elodie.champfleury'],
    ['Raphaël Boisjoli', 'raphael.boisjoli'],
    ['Véronique Tissandier', 'veronique.tissandier'],
    ['Loïc Penhoët', 'loic.penhoet'],
    ['Justine Abadie-Roux', 'justine.abadie-roux'],
    ['Armand Vignolles', 'armand.vignolles'],
    ['Coralie Saintonge', 'coralie.saintonge'],
    ['Denis Hautecombe', 'denis.hautecombe'],
    ['Philippine Orval', 'philippine.orval'],
  ],
  ar: [
    ['ليلى الحمداني', 'layla.alhamdani'],
    ['يوسف القرطبي', 'yusuf.alqurtubi'],
    ['مريم السالمي', 'maryam.alsalmi'],
    ['خالد البستاني', 'khalid.albustani'],
    ['نور الدين الزهراوي', 'nureddin.alzahrawi'],
    ['سلمى العطار', 'salma.alattar'],
    ['طارق المنصوري', 'tariq.almansuri'],
    ['هدى الكيلاني', 'huda.alkilani'],
    ['عمر الشريف القاسمي', 'omar.alqasimi'],
    ['زينب الخياط', 'zaynab.alkhayyat'],
    ['كريم الدباغ', 'karim.aldabbagh'],
    ['رانيا الصباغ', 'rania.alsabbagh'],
    ['سامي النجار', 'sami.alnajjar'],
    ['فاطمة الرفاعي', 'fatima.alrifai'],
    ['بلال الحداد', 'bilal.alhaddad'],
    ['أمينة التونسي', 'amina.altunisi'],
    ['حسن المراكشي', 'hasan.almurrakushi'],
    ['دينا الفاخوري', 'dina.alfakhuri'],
    ['إبراهيم السراج', 'ibrahim.alsarraj'],
    ['سعاد الورداني', 'suad.alwardani'],
    ['وليد الجزيري', 'walid.aljaziri'],
    ['نادية الحلبي', 'nadia.alhalabi'],
    ['أنس المقدسي', 'anas.almaqdisi'],
    ['ياسمين الدمشقي', 'yasmin.aldimashqi'],
    ['رشيد البغدادي', 'rashid.albaghdadi'],
    ['سمية القباني', 'sumayya.alqabbani'],
    ['منير الصائغ', 'munir.alsaigh'],
    ['آمنة الطرابلسي', 'aamina.altarabulsi'],
    ['جمال الساعاتي', 'jamal.alsaati'],
    ['هالة الوزان', 'hala.alwazzan'],
    ['فيصل العسيلي', 'faysal.alasili'],
    ['لطيفة البناء', 'latifa.albanna'],
    ['عادل الخطاط', 'adil.alkhattat'],
    ['شيماء الغزالي', 'shaymaa.alghazali'],
    ['مصطفى الرسام', 'mustafa.alrassam'],
    ['ريم الأندلسي', 'reem.alandalusi'],
    ['إلياس الحكيم', 'ilyas.alhakim'],
    ['جميلة النحاس', 'jamila.alnahhas'],
    ['صلاح الفارسي', 'salah.alfarisi'],
    ['حنان المهدي', 'hanan.almahdi'],
  ],
};

const BUSINESSES: Record<Language, readonly Pair[]> = {
  en: [
    ['Penwick & Daughters Roofing', 'penwick-roofing'],
    ['Blue Kettle Bakery', 'blue-kettle'],
    ['Thornbury Plumbing Ltd', 'thornbury-plumbing'],
    ['Little Wren Nursery', 'little-wren'],
    ['Marsh Lane Garage', 'marsh-lane'],
  ],
  nl: [
    ['Bakkerij Hagedoorn', 'bakkerij-hagedoorn'],
    ['Loodgietersbedrijf Koolwijk B.V.', 'koolwijk-loodgieters'],
    ['Fietsenmakerij De Trapper', 'de-trapper'],
    ['Hoveniers Rietveld en Zonen', 'rietveld-hoveniers'],
    ['Kapsalon Knip & Zo', 'knip-en-zo'],
  ],
  fr: [
    ['Boulangerie Rochebrune', 'boulangerie-rochebrune'],
    ['Garage Larivoire et Fils', 'garage-larivoire'],
    ['Menuiserie du Vieux-Pont', 'menuiserie-vieux-pont'],
    ['Fleurs de Clairval', 'fleurs-clairval'],
    ['Électricité Tournemine SARL', 'electricite-tournemine'],
  ],
  ar: [
    ['مخبز البستاني', 'albustani-bakery'],
    ['ورشة النجار للأثاث', 'alnajjar-furniture'],
    ['عطارة السالمي', 'alsalmi-spices'],
    ['مكتبة القرطبي', 'alqurtubi-books'],
    ['مؤسسة الحداد للمقاولات', 'alhaddad-builders'],
  ],
};

export const LANGUAGES: readonly Language[] = ['en', 'nl', 'fr', 'ar'];

/** Every name, the languages by turns, so that any stretch of a book has all four. */
export const NAMES: readonly Name[] = (() => {
  const lists = LANGUAGES.map((language): Name[] => [
    ...PEOPLE[language].map(([name, slug]) => ({ name, slug, language, kind: 'person' as const })),
    ...BUSINESSES[language].map(([name, slug]) => ({
      name,
      slug,
      language,
      kind: 'business' as const,
    })),
  ]);
  const longest = Math.max(...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();
})();

/** The domains of the books: all kept for documentation (RFC 2606). */
const DOMAINS = ['example.com', 'example.org', 'example.net', 'mail.example', 'post.example'];

// ---------- numbers kept for fiction ----------

/** Area codes in use; `+1 <area> 555 0100` to `0199` is kept for fiction in each. */
const AREAS = [
  201, 202, 205, 206, 207, 208, 209, 210, 212, 213, 214, 215, 216, 217, 218, 219, 224, 225, 228,
  229, 231, 234, 239, 240, 248, 251, 252, 253, 254, 256, 260, 262, 267, 269, 270, 281, 301, 302,
  303, 304, 305, 307, 308, 309, 310, 312, 313, 314, 315, 316, 317, 318, 319, 320, 321, 323, 325,
  330, 334, 336,
];

/** One made-up number: its E.164 form, the ways people write it, and it without a country code. */
export interface FictionPhone {
  key: string;
  written: readonly string[];
  national: readonly string[];
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');

/** `+1 <area> 555 01xx`, `line` from 0 to 99. */
export function american(area: number, line: number): FictionPhone {
  const end = `01${pad(line, 2)}`;
  return {
    key: `+1${area}555${end}`,
    written: [
      `+1 ${area} 555 ${end}`,
      `+1 (${area}) 555-${end}`,
      `001 ${area} 555 ${end}`,
      `+1${area}555${end}`,
      ` +1.${area}.555.${end} `,
    ],
    national: [`(${area}) 555-${end}`, `${area} 555 ${end}`],
  };
}

/** `+44 20 7946 0xxx`, `line` from 0 to 999. */
export function british(line: number): FictionPhone {
  const end = `0${pad(line, 3)}`;
  return {
    key: `+44207946${end}`,
    written: [
      `+44 20 7946 ${end}`,
      `0044 20 7946 ${end}`,
      `+44 (0)20 7946 ${end}`,
      `+44207946${end}`,
      `+44 (20) 7946-${end}`,
    ],
    national: [`020 7946 ${end}`, `(020) 7946 ${end}`],
  };
}

/** `+33 6 39 98 xx xx`, `line` from 0 to 9999. */
export function french(line: number): FictionPhone {
  const [a, b] = [pad(line, 4).slice(0, 2), pad(line, 4).slice(2)];
  return {
    key: `+3363998${a}${b}`,
    written: [
      `+33 6 39 98 ${a} ${b}`,
      `0033 6 39 98 ${a} ${b}`,
      `+33 (0)6 39 98 ${a} ${b}`,
      `+33-6-39-98-${a}-${b}`,
      `+33 63998${a}${b}`,
    ],
    national: [`06 39 98 ${a} ${b}`, `06.39.98.${a}.${b}`],
  };
}

/** Every number a book may use, each once. */
function allPhones(): FictionPhone[] {
  return [
    ...AREAS.flatMap((area) => Array.from({ length: 100 }, (_, i) => american(area, i))),
    ...Array.from({ length: 1_000 }, (_, i) => british(i)),
    ...Array.from({ length: 10_000 }, (_, i) => french(i)),
  ];
}

// ---------- the books ----------

/** One line of a book: what is written, whose it is, and the keys it was made from. */
export interface BookLine {
  /** Number of the one it stands for; two lines are the same one only when this is equal. */
  who: number;
  name: string;
  email: string | null;
  phone: string | null;
  /** The address or E.164 number the written value was made from; `null`: nothing comparable. */
  emailKey: string | null;
  phoneKey: string | null;
}
export interface BookRow extends BookLine {
  rowNo: number;
}
export interface BookRecord extends BookLine {
  id: string;
  /** Linked already to another row of the source. */
  taken: boolean;
}
export interface Book {
  rows: BookRow[];
  records: BookRecord[];
  taken: Set<string>;
  /** Row number to record id: the pairs a right matcher must find. */
  certain: Map<number, string>;
}

interface Person {
  who: number;
  name: string;
  email: string;
  phone: FictionPhone | null;
}

/** How a line gives a number: written with its country code, without it, or not at all. */
type PhoneForm = 'full' | 'national' | 'none';

/**
 * A book of `size` rows there and `size` records here. Most people are on both sides; the rest
 * are the cases that go wrong in real books: numbers without a country code, addresses several
 * people share, the same one twice, somebody else's number, records that are taken, people on one
 * side only. A shared key always stands on at least two rows or two records: with one of each no
 * rule can tell the two people apart.
 */
export function book(seed: number, size: number): Book {
  const next = random(seed);
  const phones = shuffle(next, allPhones());
  const rows: BookLine[] = [];
  const records: (BookLine & { taken: boolean })[] = [];
  let made = 0;

  const person = (): Person => {
    const who = made++;
    const { name, slug } = NAMES[who % NAMES.length] as Name;
    // Past 17,000 people the numbers kept for fiction are used up: the others have none.
    return {
      who,
      name,
      email: `${slug}.${who}@${pick(next, DOMAINS)}`,
      phone: phones[who] ?? null,
    };
  };
  const spellEmail = (email: string): string =>
    pick(next, [
      email,
      email.toUpperCase(),
      ` ${email} `,
      `\t${email}`,
      email.replace(
        /(^|[.@-])([a-z])/g,
        (_, edge: string, letter: string) => `${edge}${letter.toUpperCase()}`,
      ),
    ]);
  const line = (
    p: Person,
    email: string | null,
    phone: FictionPhone | null,
    form: PhoneForm,
  ): BookLine => {
    const number = form === 'none' ? null : phone;
    return {
      who: p.who,
      name: p.name,
      email: email === null ? null : spellEmail(email),
      phone: number && pick(next, form === 'full' ? number.written : number.national),
      emailKey: email,
      phoneKey: form === 'full' && number ? number.key : null,
    };
  };
  const there = (l: BookLine) => void rows.push(l);
  const here = (l: BookLine, taken = false) => void records.push({ ...l, taken });
  const phoneForm = () => pick(next, ['full', 'full', 'national', 'none'] as const);

  const onBothSides = () => {
    const p = person();
    const way = next();
    if (way < 0.55) {
      // By the address; the number may be missing or lack its country code on either side.
      there(line(p, p.email, p.phone, phoneForm()));
      here(line(p, p.email, p.phone, phoneForm()));
    } else if (way < 0.75) {
      // By the number only: one side has no address, or an old one.
      const old = next() < 0.5 ? null : `old.${p.email}`;
      there(line(p, p.email, p.phone, 'full'));
      here(line(p, old, p.phone, 'full'));
    } else if (way < 0.9) {
      there(line(p, null, p.phone, 'full'));
      here(line(p, p.email, p.phone, 'full'));
    } else {
      // Only a number, on one side without its country code: nothing certain joins them.
      there(line(p, null, p.phone, 'national'));
      here(line(p, null, p.phone, 'full'));
    }
  };
  const onOneSide = () => {
    const p = person();
    if (rows.length <= records.length) there(line(p, p.email, p.phone, phoneForm()));
    else here(line(p, p.email, p.phone, phoneForm()));
  };
  const linkedAlready = () => {
    const p = person();
    there(line(p, p.email, p.phone, phoneForm()));
    here(line(p, p.email, p.phone, phoneForm()), true);
  };
  const sharedAddress = () => {
    const people = Array.from({ length: int(next, 2, 4) }, person);
    const first = people[0] as Person;
    const shared = `info@${first.email.split('@')[0]?.replaceAll('.', '-')}.example`;
    if (next() < 0.6) {
      // Several rows, and perhaps the record of one of them.
      for (const p of people) there(line(p, shared, p.phone, phoneForm()));
      if (next() < 0.7) here(line(first, shared, first.phone, phoneForm()), next() < 0.2);
    } else {
      // Several records, one of them perhaps taken, and a row of somebody who is not among them.
      const stranger = person();
      for (const [i, p] of people.entries()) {
        here(line(p, shared, p.phone, phoneForm()), i === 0 && next() < 0.5);
      }
      there(line(stranger, shared, stranger.phone, phoneForm()));
    }
  };
  const sharedNumber = () => {
    // One telephone in a house: both have it, and each has an address of their own.
    const [a, b] = [person(), person()];
    for (const p of [a, b]) {
      there(line(p, p.email, a.phone, 'full'));
      here(line(p, p.email, a.phone, 'full'));
    }
  };
  const twiceHere = () => {
    const p = person();
    there(line(p, p.email, p.phone, phoneForm()));
    here(line(p, p.email, p.phone, phoneForm()));
    here(line(p, p.email, p.phone, 'none'));
  };
  const twiceThere = () => {
    const p = person();
    there(line(p, p.email, p.phone, phoneForm()));
    there(line(p, p.email, p.phone, 'none'));
    here(line(p, p.email, p.phone, phoneForm()));
  };
  const wrongNumber = () => {
    // The row has somebody else's number; both have a record, so the two keys contradict.
    const [p, other] = [person(), person()];
    there(line(p, p.email, other.phone, 'full'));
    here(line(p, p.email, p.phone, 'full'));
    here(line(other, other.email, other.phone, 'full'));
  };

  const plan: [share: number, make: () => void][] = [
    [0.66, onBothSides],
    [0.76, onOneSide],
    [0.83, linkedAlready],
    [0.89, sharedAddress],
    [0.92, sharedNumber],
    [0.95, twiceHere],
    [0.98, twiceThere],
    [1, wrongNumber],
  ];
  // The widest case adds five lines to one side; the last places are people on one side only.
  while (rows.length < size - 5 && records.length < size - 5) {
    const draw = next();
    (plan.find(([share]) => draw < share) as (typeof plan)[number])[1]();
  }
  while (rows.length < size || records.length < size) onOneSide();

  const book: Book = {
    rows: shuffle(next, rows).map((l, i) => ({ ...l, rowNo: i + 1 })),
    records: shuffle(next, records).map((l, i) => ({ ...l, id: `record-${pad(i, 6)}` })),
    taken: new Set(),
    certain: new Map(),
  };
  for (const r of book.records) if (r.taken) book.taken.add(r.id);
  book.certain = certainPairs(book);
  return book;
}

/** The lines under each key, from the values the book was made from. */
function byKey<T extends BookLine>(lines: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const l of lines) {
    for (const key of keysOf(l)) out.set(key, [...(out.get(key) ?? []), l]);
  }
  return out;
}

/** An address has an `@` and a number begins with `+`: one map holds both. */
const keysOf = (l: BookLine): string[] => [l.emailKey, l.phoneKey].filter((k) => k !== null);

/**
 * A row and a record are a certain pair when they share a key, the record is free, no key of the
 * row names another record, taken or free, and no other row has a key of that record.
 */
function certainPairs({ rows, records }: Book): Map<number, string> {
  const rowsOf = byKey(rows);
  const recordsOf = byKey(records);
  const out = new Map<number, string>();
  for (const row of rows) {
    const named = new Set(keysOf(row).flatMap((k) => recordsOf.get(k) ?? []));
    const [record] = named;
    if (!record || named.size > 1 || record.taken) continue;
    if (keysOf(record).some((k) => (rowsOf.get(k) ?? []).some((r) => r !== row))) continue;
    out.set(row.rowNo, record.id);
  }
  return out;
}
