// Where a text names a person, for the rule of `people.ts` (TWS11S06b, docs/design/part-45.md
// section 6). There is no list of names: a name is found by its form (words with a capital, side
// by side) and by what stands beside it (a title, a role, "ask for", a verb of a person). The lists
// here say what is NOT a person: words of a sentence, trades, places, forms of a firm.
//
// Not found: a name in small letters, one word alone beside a number ("Anna, 070-..." reads like
// "Lund, 046-..."), a name in a script without capitals unless a title stands before it.
// Bounds: one pass over the words; every look around a name reads at most 60 characters.

export interface Person {
  readonly start: number;
  readonly end: number;
  /**
   * `sure`: something beside the name says that it is a person. `form`: two or three words with a
   * capital, which a firm the lists do not know can have too. `maybe`: one word, or words in a line
   * of capitals: only what is said of it tells.
   */
  readonly kind: 'sure' | 'form' | 'maybe';
}

const set = (...words: string[]): ReadonlySet<string> => new Set(words.join(' ').split(' '));

/** Words that end a name: of a sentence, of a heading, and those the lists of `people.ts` look for. */
const NO_NAME = set(
  'a an the this that these those our your my his her its their we you i he she it they us me them who which what where when why how if whether or and but nor so as at in on of off to from by for with without against about over under up down out into onto near behind between through during after before since until than then also only just even still not no yes all any every each some many most more less much few both either neither one two three four five six seven eight nine ten',
  'is are was were be been being am has have had having do does did done can could would shall should might must get gets got gives give gave go goes went make makes made take takes took see sees say says said let lets need needs want wants keep keeps find finds come comes run runs ran',
  'serving visiting looking calling call ring email mail e-mail phone telephone tel mobile fax text write visit book booking order ask meet welcome hello hi thanks thank please sorry read learn view click download follow share send reach open opened closed located founded established owned operated managed powered designed created copyright',
  'today tomorrow yesterday now here there always never often online free new daily weekly monthly monday tuesday wednesday thursday friday saturday sunday mondays tuesdays wednesdays thursdays fridays saturdays sundays january february march july september october november december christmas easter',
  'about home menu news blog faq help info information details questions answers hours address location locations directions map price prices pricing reviews review testimonials terms privacy policy cookies login search subscribe newsletter gallery projects portfolio services service products product offers offer offices jobs careers team staff people customers customer clients client patients patient guests guest children child women men kids adults parents mothers fathers families family students student residents members member everyone everybody anyone somebody someone nobody dogs dog cats cat pets animals',
  'och eller men så som att det den de dem denna detta dessa en ett vi ni du jag han hon oss er vår vårt våra din ditt dina min mitt mina hennes deras sin sitt sina i på av till från för med utan mot om över under vid hos nära bakom mellan genom efter före sedan innan än också bara även inte nej ja alla allt varje några någon många mycket mer fler flera både vem vad var när hur varför',
  'är var vara varit blir blev blivit har hade haft gör gjorde gjort kan kunde ska skulle vill ville måste får fick ge ger gav gå går gick ta tar tog se ser säger sa behöver hitta kom kommer finns heter bor',
  'kontakta besök boka beställ fråga möt träffa välkommen välkomna hej tack läs klicka ladda följ skicka mejla maila mejl skriv sök öppet öppettider stängt ägs drivs grundat grundades',
  'idag imorgon nu här där alltid aldrig ofta gratis nya nytt måndag tisdag onsdag torsdag fredag lördag söndag måndagar tisdagar onsdagar torsdagar fredagar lördagar söndagar januari februari mars juni juli augusti september oktober november december jul påsk midsommar julafton',
  'hem hemsida nyheter frågor svar tider adress plats platser karta pris priser omdömen villkor integritet kakor kundtjänst tjänster tjänst produkter produkt erbjudanden erbjudande jobb lediga personal medarbetare kunder kund patienter patient gäster gäst barn kvinnor män vuxna föräldrar familjer elever hundar katter djur telefon mobil telefonnummer växel medlem medlemmar',
  // What `people.ts` looks for, as a word of its own; "Christian" and "Jude" are names too.
  'muslim muslims jewish jew hindu buddhist sikh atheist agnostic catholic protestant lutheran mormon evangelical religious religion islam christianity judaism democrat republican socialist communist union judisk katolik katolsk luthersk religiös troende facket',
  'disease illness cancer diabetes epilepsy asthma dementia depression anxiety autism adhd hiv aids stroke pregnancy pregnant disabled disability wheelchair sjukdom epilepsi astma demens ångest autist graviditet gravid rullstol diabetic deaf gay lesbian convicted arrested',
);

/** A name that has one of these is a firm, a place, a street or a thing: also the word right behind it. */
const NO_PERSON = set(
  // Forms of a firm.
  'ab hb kb inc ltd llc llp plc corp co gmbh ag kg as asa aps oy oyj bv nv sa srl sarl spa pty limited incorporated corporation group groups gruppen holding holdings partners associates brothers bros sons daughters förening föreningen stiftelse stiftelsen association foundation society institute institutet trust charity club klubb klubben federation guild council committee authority agency agencies bureau byrå byrån',
  // Trades and what they sell, in English.
  'accountants accounting advisors advisory apartments appliances architects architecture art arts auto autos automotive bakery bakeries bank banking bar barbers barbershop bathrooms beauty beer bikes boats books bookshop boutique brewery brew builders building bistro brasserie burger burgers cab cabs cafe café cafeteria camping cars care carpenters carpentry carpets catering cars chiropractic chemist cinema cleaners cleaning clinic clinics clothing coffee college computers construction consulting consultants contractors cosmetics cuisine dance dental dentist dentists dentistry design designs diner drainage drains driving drycleaning eats electric electrical electricians electronics energy engineering engineers entertainment equipment estate estates events excavation express eyewear farm farms fashion fence fencing films finance financial fitness flooring floors flowers florist florists food foods funeral furniture games garage garden gardens gifts glass golf grill guesthouse gym hair hairdressers handyman hardware healing health healthcare heating homes hospital hospitals hostel hotel hotels house housing hvac imports inn insurance interiors international investments jewellers jewellery jewelry kennel kitchen kitchens laboratories labs landscaping landscapes laundry law lawyers legal leasing library lighting limo loans locksmith locksmiths logistics lounge lumber machines maintenance management market marketing markets massage masonry media medical medicine metal mill mills mobility mortgage motel motors movers moving museum music nails nursery nursing nutrition optical opticians optometry orthodontics outdoor outfitters painters painting paints paving pediatrics performance pharmacy photo photography physio physiotherapy pizza pizzeria planning plumbers plumbing pool pools practice press print printing productions properties property pub realty recovery recycling removals renovation renovations rental rentals repair repairs research resort restaurant restaurants restoration retail roofers roofing roofs rooms salon salons school schools preschool kindergarten daycare academy lab lodge ranch farmhouse winery distillery boatyard dairy security shipping shoes shop shops siding signs skincare software solar solutions spa sports stables steel storage store stores studio studios supplies supply surgery surveyors sushi systems tailors tattoo tavern tax taxi tech technologies technology therapy tiles tires tours towing toys trading training transport transportation travel trucking tutoring tyres university upholstery vet veterinary vets video vision warehouse water weddings welding wellness windows wine wines woodworks works workshop yoga industries enterprises ventures labs center centre centers centres department office headquarters reception desk hotline helpline emergency support sales billing',
  // The same in Swedish and its neighbours.
  'akuten akut advokat advokater advokatbyrå allservice apotek apoteket arkitekter arkitektkontor bageri bageriet bageriet bemanning bil bilar bilverkstad biograf blommor bokhandel boktryckeri butik butiken bygg byggare byggen byggnads båtar bryggeri cykel cyklar data dator däck dörrar el elektriker elektriska entreprenad ekonomi fastigheter fastighet fisk flytt flyttfirma foto friskvård fritid frisör frisörer fönster förskola församling församlingen förlag försäkring förvaltning golv gräv gym gård gården gårdsbutik handel handels handelsbolag hantverk hem hemservice hotell hotellet hud hudvård hundar husläkare hälsa hälsocentral hälsovård idrott industri industrier inredning invest juridik kafé kaffe kakel kiropraktor klinik kliniken klippning kläder konditori konsult konsulter kontor kontoret kraft krog krogen kultur kyrka kyrkan kök lager lunch lås låssmed läkare läkarmottagning maskin maskiner mat matbutik mek mekaniska media möbler montage mottagning mottagningen måleri målare märkt naprapat optik optiker plåt plåtslageri redovisning rehab reklam rekrytering resor restaurang restaurangen rör rörmokare salong salongen sjukgymnast sjukhus sjukhuset sjukvård skola skolan skor skönhet smide snickare snickeri sport städ städning svets tak takläggare taklagare tandläkare tandläkarna tandvård teknik teater trafik trafikskola transport tryck tryckeri trä trädgård träning tvätt ur utbildning uthyrning vardcentral vård vårdcentral vårdcentralen verkstad verkstaden veterinär vin vvs ventilation åkeri östermalms',
  // Places and streets.
  'street st road rd avenue ave lane ln drive dr way court ct place pl close crescent square terrace boulevard blvd highway hwy parkway circle trail plaza mall arcade park parks bridge bay beach coast island islands isle lake lakes river creek falls rapids springs hill hills hillside heights mountain mountains mount valley forest woods wood fields field meadows city town village county district region borough state states kingdom republic station airport harbour harbor port quay marina pier tower towers building floor suite unit hall palace castle cathedral church chapel parish temple mosque synagogue monastery abbey cemetery hospice north south east west northern southern eastern western central centrum downtown uptown junction corner gate',
  'gatan gata vägen väg gränd gränden torget torg allén allé plan plats platsen stigen backen gård bron strand stranden hamn hamnen ön sjön ån berget dalen staden stad stan by byn kommun län landskap köpcentrum galleria gallerian slott slottet kvarteret kvarter våning våningen norra södra östra västra norr söder öster väster vej gade veien vei gaten straße strasse weg platz rue calle via',
  // Things, brands of goods, days and offers.
  'cross games package packages plus premium pro deluxe classic edition model series version collection season summer winter spring autumn sommar vinter vår höst week weekend day days night time times year years month months morning evening afternoon sale discount voucher gift card cards pay checkout visa mastercard insurance cover plan plans programme program programs project course courses class classes workshop conference maps festival award awards certified certification certificate licence license iso act pride league cup museum',
);
/** Of those the ones a person does too: "Anna Berg works". */
const VERBS = set('works repairs paints designs plans labs films drives');
/** Of those the ones that are a last name too: "Peter Park", "Anna Hall". */
const LAST_NAMES = set(
  'hall hill hills lake park parks wood woods field fields house bank banks bay beach forest church day days night winter summer lane cross gate mill mills west north east street court close place price glass gold rivers river bridge castle temple college home law may strand gård dalen',
);
/** Names that are words of a sentence too: only before another name ("Will Smith", "May Green"). */
const FIRST_NAMES = set('will may maj hans art');
/** At the start of a name: "New York", "San Diego", "Gamla Staden". Behind it they are surnames too. */
const NO_FIRST = set(
  'new old great grand big little small good best better top first last next early late happy healthy fresh fast quick easy smart safe strong clean green blue red black white grey gray brown golden gold silver royal upper lower greater inner outer san santa santo são saint saints sankt sankta los las la el le les fort port cape united american british english swedish danish norwegian finnish german french italian spanish european nordic scandinavian asian african arabic chinese indian thai japanese mexican greek turkish polish australian canadian irish scottish total modern digital global local national public private personal professional original special full half double single high low super mega casa villa ristorante trattoria osteria hotel camp team the',
  'gamla stora lilla nya nytt bästa första sista svenska danska norska finska tyska franska italienska engelska europeiska nordiska röda blå gröna svarta vita gula lokala allmänna kungliga kungl fri fria hela halva',
);
/** Endings of such words in one: "Smedsgatan", "Takservice", "Cykelverkstad", "Lerums". */
const NO_PERSON_END =
  /(?:.gatan|.gata|.vägen|.gränden|.gränd|.torget|.torg|.allén|.platsen|.stigen|.backen|.hamnen|.staden|.stad|.sjukhuset|.sjukhus|.kliniken|.klinik|.kyrkan|.kyrka|.skolan|.skola|.salongen|.salong|.byrån|.byrå|.firman|.firma|.verkstaden|.verkstad|.butiken|.butik|.bageriet|.bageri|.restaurangen|.restaurang|.krogen|.centralen|.central|.center|.centrum|.service|.teknik|.konsult|.bygg|.tjänst|.tjänster|.tjänsten|.vården|.vård|.huset|.läkarna|.mottagningen|.mottagning|.församlingen|.församling|.föreningen|.förening|.straße|.strasse|.gaten|.gade|.vej|.veien|works|soft|tech|ville|burg|shire|tion|sion|ment|ness|ship|ism|ware|ning|heten|ligheten)$/u;
/** One word that is an act or a quality, not a name: "Smoking", "Parking", "Hälsan", "Kyrkan". */
const NO_ONE_WORD =
  /(?:.{2}ing|.ity|.ället|.elsen|.else|.skap|.skapet|.ären|.ologi|.ology|.erna|.orna|.arna|.vården|.hälsan)$/u;

const TITLES = set(
  'med dent dipl-ing dr mr mrs ms miss mx prof professor doctor doktor herr fru fröken frau señor señora sr sra madame monsieur mme rabbi imam reverend rev',
);
const ROLE_WORDS =
  'owner|co-owner|founder|co-founder|ceo|cfo|cto|coo|managing director|director|manager|president|chairman|chairwoman|chair|principal|proprietor|partner|foreman|supervisor|head chef|chef|nurse|dentist|surgeon|midwife|hygienist|therapist|teacher|accountant|lawyer|attorney|electrician|plumber|carpenter|receptionist|assistant|colleague|coordinator|consultant|advisor|adviser|employee|husband|wife|son|daughter|ägare|ägaren|ägarinna|delägare|grundare|grundaren|vd|vd:n|innehavare|innehavaren|chefen|platschef|platschefen|verksamhetschef|ordförande|styrelseordförande|kontaktperson|projektledare|säljare|snickare|rörmokare|elektriker|frisör|sjuksköterska|undersköterska|barnmorska|tandläkare|läkare|lärare|receptionist|kollega|jurist|advokat|konsult|rektor|ekonomichef|medarbetare|anställd|maken|makan|sonen|dottern|indehaver|innehaver|ejer|eier|omistaja|inhaber|inhaberin|geschäftsführer|geschäftsführerin|gründer|propietario|propietaria|fundador|fundadora|dueño|dueña|gérant|gérante|fondateur|fondatrice|propriétaire|titolare|proprietario|zaakvoerder|eigenaar';
const ROLES = new Set(ROLE_WORDS.split('|'));
/** "Anna Berg, our founder", "Anna Berg (owner)", "Anna Berg is the managing director". */
const ROLE_BEHIND = new RegExp(
  `^(?:,|:| -| is| är| was| var)?[ (]{1,2}(?:(?:is|är|our|the|a|an|and|vår|and|och|senior|deputy|assistant|former|new|tidigare|ny) ){0,3}(?:${ROLE_WORDS})(?!\\p{L})`,
  'iu',
);
/** What only a person does or is. */
const PERSON_BEHIND =
  /^,? (?:who|herself|himself|lives|lived|(?:was|is|were) (?:born|married|retired|hired|raised)|born|married|retired|bor|bodde|född|är (?:född|gift|uppvuxen)|gift med|speaks|talar|(?:has|have) (?:worked|\p{L}+ children)|har (?:jobbat|arbetat|\p{L}+ barn)|worked|studied|graduated|joined|started (?:her|his)|founded|grundade|startade|her|his|hennes|hans)(?!\p{L})/iu;
/** "founded by", "my name is", "ask for": right before the name. */
const PERSON_BEFORE =
  /(?:^|[^\p{L}])(?:(?:founded|owned|run|led|managed|started|written|headed) by|(?:grundat|grundades|ägs|drivs|leds|startades|startat|skrivet) av|names? is|named|called|heter|i am|i'm|jag är|ask for|fråga efter|(?:speak|talk|write|mail|e-?mail) (?:to|with)|prata med|tala med|skriv till|mejla(?: till)?|maila(?: till)?|regards,?|hälsningar,?|hälsar|sincerely,?|meet|möt|träffa)[ :]{1,2}$/iu;

/** A firm is called too: "Call Summit on 08-..." reads like "Call Anna on 070-...". */
const CALLED_BEFORE =
  /(?:^|[^\p{L}])(?:sök|call|phone|text|ring(?: till)?|kontakta|cont[a]ct|reach|email)[ :]{1,2}$/iu;
/** "We sell Louis Poulsen and Carl Hansen": marks of goods. */
const SOLD_BEFORE =
  /(?<!\p{L})(?:sells?|stocks?|serv(?:es?|ing)|delivers?|brands?|dealers?|säljer|märken|märkena|återförsäljare|levererar)(?!\p{L})[^.!?\n]*$/iu;

/** Between two parts of a name. */
const PARTICLES = set(
  'van von de da di du del della der den dos das do la le el al bin bint ibn ben abu af av ter ten zu y e',
);
/** "in Lund", "123 45 Lund": where a place stands. */
const PLACE_BEFORE =
  /(?:(?:^|[^\p{L}])(?:in|near|at|i|på|vid|nära|outside|around|serving|utanför|kring) |\d{3} ?\d\d )$/iu;
/** "Norra Hamnen 5, ", "Grand Rapids, MI 49503". */
const PLACE_BEHIND =
  /^(?: [1-9]\d{0,3} ?[A-Za-z]?(?=[,\n]|$| \p{Lu}| \d{3} \d\d \p{Lu})|,? [A-Z]{2} \d{5}(?!\d))/u;
/** What a firm does and a person does not. */
const FIRM_BEHIND =
  /^ (?:(?:is|are|was|has been|är) (?:\p{L}+ ){0,2}(?:open|closed|located|based|certified|öppet|öppen|stängt|certifierad|(?:a|an|en|ett) (?:\p{L}+ ){0,3}(?:firm|business|compan[y]|restaurant|café|shop|store|brand|chain|family business|företag|familjeföretag|restaurang|butik|kedja)(?! (?:owner|co-owner|founder|partner|manager|steward|assistant|leader|coach|consultant|advis[eo]r|lawyer|student|teacher|designer|worker|clerk|man|woman|ägare)(?!\p{L})))|ligger|(?:opened|opens)(?! (?:the|her|his|this|our) (?!doors))|öppnar|serves|sells|säljer|delivers|levererar|har öppet|was established|i |in |på )/iu;

const WORD = /\p{L}(?:[\p{L}\p{M}\p{N}'.&-]|:(?=\p{Ll}))*/gu;
const CAPITAL = /^(?:(?:al|el|ad|ar|as|ash|at|bin|d|l)[-'])?[\p{Lu}\p{Lt}]/u;
const ARABIC_TITLE = /(?<!\p{L})(?:الدكتورة?|السيدة?|الأستاذة?|د\.) ?\p{L}{2,}(?: \p{L}{2,})?/gu;

interface Word {
  readonly start: number;
  readonly end: number;
  /** In small letters, without the point behind it and the `'s`. */
  readonly small: string;
  readonly capital: boolean;
  /** All its letters are capitals, and it has more than one. */
  readonly shouted: boolean;
  /** Written like a mark: a capital in the middle. */
  readonly mark: boolean;
  /** An initial or a title: its point ends no sentence. */
  readonly goesOn: boolean;
}

function wordOf(match: RegExpExecArray): Word {
  const written = match[0].replace(/[.&:'-]+$/, '');
  const bare = written.replace(/'s$/i, '');
  const small = bare.toLowerCase();
  const initial = /^(?:\p{Lu}\.?){1,3}$/u.test(bare) && match[0].endsWith('.');
  return {
    start: match.index,
    end: match.index + (initial ? match[0].length : written.length),
    small,
    capital: CAPITAL.test(bare),
    shouted: bare.length > 1 && bare === bare.toUpperCase() && bare !== small,
    mark: IN_ONE.test(bare),
    goesOn: written.length === match[0].length || initial || TITLES.has(small),
  };
}

/** "PayPal", "MyClinic", not "McDonald" or "DeVito": the mark of a firm. */
const IN_ONE =
  /^(?!(?:Mc|Mac|De|Di|Da|Du|La|Le|Van|Von|Fitz|Ben|O')\p{Lu})\p{Lu}[\p{L}]*\p{Ll}\p{Lu}/u;

const isThing = (small: string): boolean => NO_PERSON.has(small) || NO_PERSON_END.test(small);

/** Does this word alone tell nothing of a person: a word of a sentence, a trade, a place? */
export const isCommonWord = (small: string): boolean =>
  NO_NAME.has(small) || NO_FIRST.has(small) || ROLES.has(small) || isThing(small);

/** What the words side by side from `first` to `last` are, or null when they name no person. */
function judge(text: string, words: readonly Word[], first: number, last: number): Person | null {
  let from = first;
  let to = last;
  let sure = false;
  let isLastName = false;
  const small = (at: number) => words[at]?.small ?? '';
  const touches = (at: number) => text.slice(words[at]?.end, words[at + 1]?.start).trim() === '';
  while (from <= to && (TITLES.has(small(from)) || ROLES.has(small(from)))) {
    sure = true;
    from += 1;
  }
  while (to > from && ROLES.has(small(to))) {
    sure = true;
    to -= 1;
  }
  const [head, tail] = [words[from], words[to]];
  if (from > to || head === undefined || tail === undefined) return null;
  for (let at = from; at <= to; at += 1) {
    if (FIRST_NAMES.has(small(at)) && at === from && at < to) continue;
    if (at === to && at > from && LAST_NAMES.has(small(at))) isLastName = true;
    else if (isThing(small(at)) || words[at]?.mark === true) return null;
  }
  if (NO_FIRST.has(head.small) || head.small.endsWith('.')) return null;
  // "Anna Berg dental", "Anna Berg's salon", "the practice of Dr Berg": the firm.
  if (touches(to) && isThing(small(to + 1)) && !VERBS.has(small(to + 1))) return null;
  // "the late Anna Berg", but "the Blue Lagoon".
  if (small(first - 1) === 'the') return null;
  if (small(first - 1) === 'of' && isThing(small(first - 2))) return null;

  const before = text.slice(Math.max(0, (words[first]?.start ?? 0) - 40), words[first]?.start);
  const behind = text.slice(tail.end, tail.end + 60);
  if (PLACE_BEHIND.test(behind)) return null;
  const person = (kind: Person['kind']) => ({ start: head.start, end: tail.end, kind });
  if (sure) return person('sure');
  if (PLACE_BEFORE.test(before)) return null;
  const particles = words.slice(from, to + 1).filter((word) => PARTICLES.has(word.small)).length;
  const count = to - from + 1 - particles;
  // "Berg & Lund": a firm; "Anna Berg & Erik Lund" are two people.
  if (/[&+] ?$/.test(before) && count === 1) return null;
  if (/^ ?[&+]/.test(behind) && !(count > 1 && /^ ?[&+] ?\p{Lu}\S* \p{Lu}/u.test(behind))) {
    return null;
  }
  const inCapitals = head.shouted && tail.shouted;
  const nearby = [words[first - 1], words[to + 1]].filter(
    (word) =>
      word !== undefined &&
      word.end > word.start + 1 &&
      !text.slice(Math.min(word.end, tail.end), Math.max(word.start, head.start)).includes('\n'),
  );
  const shoutedLine = inCapitals && nearby.every((word) => word?.shouted);
  // "BMW", "VVS", "IT" in a line that is not in capitals.
  if (inCapitals && !shoutedLine && count === 1) return null;
  if (count > 5 || (count === 1 && (NO_ONE_WORD.test(head.small) || FIRST_NAMES.has(head.small))))
    return null;
  const isRole =
    ROLES.has(small(first - 1)) &&
    /^[ :,]{1,2}$/.test(text.slice(words[first - 1]?.end, head.start));
  if (isRole || PERSON_BEFORE.test(before)) return person('sure');
  if (count > 1 && CALLED_BEFORE.test(before)) return person(isLastName ? 'maybe' : 'sure');
  if (count === 1) return person(ROLE_BEHIND.test(behind) ? 'sure' : 'maybe');
  if (ROLE_BEHIND.test(behind) || PERSON_BEHIND.test(behind)) return person('sure');
  if (FIRM_BEHIND.test(behind) || SOLD_BEFORE.test(before)) return null;
  const isLoose =
    isLastName || (count > 3 && particles === 0) || (shoutedLine && nearby.length > 0);
  return person(isLoose ? 'maybe' : 'form');
}

/** The people a text names, in the order of the text; the text is in the writing of `people.ts`. */
export function peopleIn(text: string): Person[] {
  const words: Word[] = [];
  WORD.lastIndex = 0;
  for (let match = WORD.exec(text); match !== null; match = WORD.exec(text))
    words.push(wordOf(match));
  const found: Person[] = [];
  const isPart = (word: Word | undefined): boolean =>
    word?.capital === true &&
    (NO_FIRST.has(word.small) || !NO_NAME.has(word.small)) &&
    !/\p{N}|\p{L}{2}\.\p{L}/u.test(word.small) &&
    !'@/._'.includes(text[word.end] === '.' ? ' ' : (text[word.end] ?? ' ')) &&
    !'@/._'.includes(text[word.start - 1] ?? ' ');
  /** Does the next word stand right behind this one, in the same line and sentence? */
  const isNext = (at: number) => {
    const [word, next] = [words[at], words[at + 1]];
    if (word === undefined || next === undefined || !word.goesOn) return false;
    return /^\.? $/.test(text.slice(word.end, next.start));
  };
  for (let at = 0; at < words.length; at += 1) {
    if (!isPart(words[at])) continue;
    let last = at;
    for (;;) {
      if (!isNext(last)) break;
      if (isPart(words[last + 1])) last += 1;
      else if (
        PARTICLES.has(words[last + 1]?.small ?? '') &&
        isNext(last + 1) &&
        (isPart(words[last + 2]) ||
          (PARTICLES.has(words[last + 2]?.small ?? '') &&
            isNext(last + 2) &&
            isPart(words[last + 3])))
      ) {
        last += isPart(words[last + 2]) ? 2 : 3;
      } else break;
    }
    // A title in small letters: "dr Berg", "fru Lund".
    const titled = TITLES.has(words[at - 1]?.small ?? '') && isNext(at - 1);
    const person = judge(text, words, titled ? at - 1 : at, last);
    if (person !== null) found.push(person);
    at = last;
  }
  ARABIC_TITLE.lastIndex = 0;
  for (let match = ARABIC_TITLE.exec(text); match !== null; match = ARABIC_TITLE.exec(text)) {
    found.push({ start: match.index, end: match.index + match[0].length, kind: 'sure' });
  }
  return found.sort((a, b) => a.start - b.start);
}
