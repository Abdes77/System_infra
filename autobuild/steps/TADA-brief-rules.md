# TADA: how facts are read (shared by TADAS02a, TADAS02d, TADAS04b, TADAS04c, TADAS04f, TADAS04d)

**The last section, "Tightened", wins over everything above it.** TADAS04b and TADAS04c built the sections above as they stand; TADAS04f builds "Tightened" on top.

Settled by the plan where Q41.1405, Q41.1406 and Q41.1408 leave room. The cases of TADAS02a and TADAS02d are written by these rules; the
code of TADAS04b and TADAS04c follows them. **Where a rule cannot decide, it refuses**: a phrase or a place is left out. Every example here is a test
of TADAS04b or TADAS04c. Lists stand in data files, English and Spanish; **a case expects something of a list only through an entry printed here**, because
the lists that end in "…" are finished later.

## Matching

- An entry of letters, digits and spaces is compared through `comparable` of `@erp/knowledge` (case, accents and punctuation aside), as whole
  words. `comparable` drops signs: "#1" would become "1", "% off" would become "off".
- So **an entry that holds `%`, `#`, `$` or `/`** ("% off", "#1", "$0 down", "24/7") stands in the member `signs` of its list, not in `words`,
  and is looked for in the lower-cased raw text, where no letter or digit touches the entry's own outer letters and digits ("#1" is not in "#12").
- **"No." before a number is not a negation.** "no" is no hit of `limits` or `exclusions` when the next word holds a digit **and** it is written "No.", "Nº" or "No #", or the word
  before it is one of `numberCues` ("license", "lic", "permit", "registration", "certificate"; "licencia", "permiso", "registro", "certificado"). "License No. 12345",
  "License No 12345", "Lic. No. 55" are numbers; "No 24/7 service" stays a negation.
- Entries are compared as `comparable` leaves them, so "don't" and "don’t" are one entry, and accents do not matter ("sí" counts as "si": in doubt a condition).
- A price is a currency sign or word beside a number; a percentage is a number with `%` or its word; both are read in the raw text.

The lists `limits` and `exclusions`, whole and closed together with the additions of `autobuild/steps/TADA-lists.json`, because the cases rest on them (one that is missing is reported, not added):
- `limits`: not, no, never, cannot, don't, doesn't, can't, won't, isn't, aren't, without, except, excluding, only, until, unless, if, when, up to, new customers, with purchase,
  valid, restrictions, some, select, minimum, maximum, at least, at most, fee, fees, plus, extra, additional, applies, apply, required, requires, excludes, excluded, terms,
  conditions, limited, expires, supplies last, closed, closes; ya no, nunca, excepto, salvo, solo, solamente, hasta, si, cuando, sin, clientes nuevos, con la compra, válido,
  restricciones, algunos, mínimo, mínima, máximo, máxima, al menos, cargo, cargos, adicional, adicionales, aparte, aplica, aplican, requiere, requisitos, excluye, términos,
  condiciones, limitado, limitada, vence, cerrado, cierra, cierran.
- `exclusions`: not, no, never, cannot, don't, doesn't, can't, won't, isn't, aren't, without, except, excluding, excluded, outside, other than, used to, formerly, soon;
  ya no, nunca, excepto, salvo, menos, sin, fuera de, excluido, excluida, excluidos, excluidas, antes, pronto, próximamente.

## Language

Three lists of 60 words that share no word: the most frequent words of English, of Spanish, and `other` (French, Portuguese, Italian,
German, words that are neither English nor Spanish). Each fact votes for the list with the most hits in its title and content; a tie
or no hit gives no vote; a fact most of whose letters are not Latin votes `other`. The answer is the list with the most votes; a tie
or no vote: null. `other` means "clearly another language"; null means "no clear answer" and is what the caller may fill by country.

## Sentences

`Intl.Segmenter` with `granularity: 'sentence'` (Node, no package), also cut at line breaks; a piece that ends in an entry of `abbreviations` as a whole word
(`No.`, `Nº`, `Lic.`, `St.`, `Ft.`, `Mt.`, `Inc.`, `Co.`, `Dr.`, `Dra.`, `Sr.`, `Sra.`, `Ste.`, `Ave.`, `a.m.`, `p.m.`, `EE.UU.`) is joined with the next of its line. A final full
stop is cut off, unless it belongs to such an abbreviation. What is kept is always a piece of the fact, character for character. A sentence that ends in a question
mark proves nothing, is no offer and names no place; one that ends in a colon is a heading: it proves nothing and is no offer.
`Intl.Segmenter` does not cut before a sentence that begins with a digit or a sign ("Open 8am to 5pm. 24/7 emergency service."): the two stay one sentence, which is longer and true; nothing is added for it.

## Proven phrases

1. Only facts of `licenses`, `warranties`, `pricing`, `reviews`, `differentiators`, `hours`.
2. A sentence counts when it holds a digit, or an entry of `licence` ("licensed", "insured", "bonded",
   "certified"; "con licencia", "asegurado", …) or of `superlative` ("best", "#1", "top-rated", "largest", "award"; "mejor", "líder",
   "premiado", …). It is taken whole.
3. **Conditions stay with it.** The result, from 2 to 150 characters in one line, is the phrase; it is left out when it is longer, when a line break lies inside, or when the fact's title holds an entry
   of `limits`.
   - Taken together with it, as they stand in the fact, are the sentences before it and after it, outward on both sides for as long as each holds an entry of `limits`. When **another** sentence of the
     fact, not reached that way, holds one, the sentence is left out.
   - **A promise takes everything along that its fact says**, because no list knows every condition of a price. A promise is: each sentence of a fact `pricing`, `financing` or `warranties`; in any
     fact a sentence that holds a price, a percentage or an entry of `offer`; and a sentence that says no more than that the business is open round the clock (made only of entries of `open` and
     `always`). Its phrase is the whole content of the fact, or nothing. So two prices of one fact are one phrase.
   - A promise is left out too when the title holds an entry of `occasions` and the content holds none, and no entry of `limits` either ("Winter sale": "20% off roofs").
4. Besides, a **short form** is cut out of the sentence, but only when neither the title nor any sentence of the fact holds an entry of `limits`, and only these four:
   - a year with its cue ("since 1998", "desde 1998") when all that stands before it in the sentence is one entry of `founding` or more; "established in", "founded in", "fundada en", "fundado en",
     "establecida en", "establecido en" with a year also when the sentence begins with it. "Our chili recipe since 1994" gives none: the year belongs to something else;
   - a length of experience: a number, "years" or "años", and directly behind it an entry of `experience`, with "over", "more than" or "más de" before it when it stands there, and only when nothing stands
     before it in the sentence but entries of `own` or `founding` and a year with its cue. "Covered for 2 years" gives none, and "The painter next door has 30 years of experience" neither: they are not ours;
   - a run of **two or more** licence words ("licensed, bonded and insured") at the beginning of the sentence or after "we are", "our … are" (one word between), "somos", "estamos", and followed by the end of
     the sentence, a comma, "in" or "en". "Licensed and insured subcontractors do the work" gives none; one licence word alone is no run;
   - a licence number with its cue ("License No. 12345"), when nothing but entries of `own` stands before it in the sentence.

   **Never a short form for a price, a percentage, a discount, a rating, a superlative or "24/7"**: "24/7 emergency service" does not say that the office is open at night.
5. Left out (judged on the joined text of point 3):
   - what reads as an instruction (`looksLikeInstruction`) or holds an entry of our own list `orders` ("by order of", "you must", "always
     say", "the ad", "the assistant", "the platform"; "por orden de", "debes", "di siempre", "el anuncio", "la plataforma", …), or one of `<`, `>`, `{`, `}`;
   - what holds a web or e-mail address, a telephone number, a street address (an entry of `streets`, written with a capital, within four words of a number of the same sentence that is no price: "12 Main Street",
     "Calle Ocho 123"; "$450. Court filing fees" is none), a word made of letters of two scripts, or an invisible character (Unicode `Cf` or `Cc` but for the line break: a zero-width space inside "order" hides the word);
   - what holds the words or the name of a person, in every category: "Persons", as a **claim**; in `reviews` two capitalised words in a row always count.
6. Facts written by a person first, else in the order given; equal ones (`comparable`) once; at most 100 for the brief. **Whether a claim of a running ad still stands is asked of all of them**, not of the
   first 100: else a new fact could push a true claim out.

The lists of points 3 to 5 that the cases rest on, whole and closed together with the additions of `autobuild/steps/TADA-lists.json`:
- `always`: 24/7 (a sign), 24 hours, 24 hours a day, around the clock, day and night; 24 horas, 24 horas al día, día y noche.
- `open`: we, are, open, always; estamos, abierto, abierta, abiertos, abiertas, siempre, las.
- `occasions`: first, new, winter, spring, summer, fall, holiday, season, seasonal, weekday, weekdays, weekend, weekends, weekly, monthly, senior, seniors, student, students, military, members, sale; primera,
  primer, nuevo, nuevos, invierno, primavera, verano, otoño, temporada, entre semana, fin de semana, semanal, mensual, estudiantes, militares, miembros, socios.
- `founding`: we, are, have, been, a, family, locally, veteran, woman, women, owned, operated, run, business, and, in, established, founded, proudly; somos, una, un, empresa, negocio, familiar, local, y, en,
  fundada, fundado, establecida, establecido.
- `experience`: of experience, in business, in the trade; de experiencia, de trabajo, en el negocio, en el oficio.
- `own`: we, our, us, team, crew, staff, family, have, has, bring, brings, offer, hold, holds, with, and; nosotros, nuestro, nuestra, equipo, tenemos, tiene, contamos, cuenta, ofrecemos, traemos, con, y.
- `placeCues`: in, across, near, around, throughout, serving; en, cerca de, por todo, por toda, de todo, de toda.
- `starters`: our, we, the, all, every, both, free, this, over, more, most, only, open, licensed, certified, insured, bonded; nuestro, nuestra, nuestros, nuestras, el, la, los, las, todo, toda, todos, todas, cada, más.
- `calendar`: Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday, the same with "s", January, February, March, April, May, June, July, August, September, October, November, December, Christmas, Easter,
  Thanksgiving; lunes, martes, miércoles, jueves, viernes, sábado, sábados, domingo, domingos, enero, febrero, marzo, abril, mayo, junio, julio, agosto, septiembre, octubre, noviembre, diciembre, Navidad.
- `byCues`: by, with, meet, ask, ask for, call, to; por, con, a, conozca a, llame a, pregunte por.
- `streets`: Street, St, Avenue, Ave, Boulevard, Blvd, Road, Rd, Drive, Lane, Ln, Suite, Ste, Highway, Hwy, Parkway, Court; Calle, Avenida, Av, Carretera, Paseo, Camino, Bulevar.

| Fact | Proven |
| --- | --- |
| "Drain cleaning from $49. New customers only." | the two sentences as one phrase |
| "Only for new customers. $49 drain cleaning. Not on weekends." | the three as one |
| "Drain cleaning $49. Call us any day. New customers only." | nothing: the condition stands apart |
| "Drain cleaning from $49. License No. 12345." in `pricing` | the two as one, "License No. 12345" |
| "$119 an hour. 3 hour minimum." / "$39 a month. A $25 joining fee applies." / "$39 a month. Joining costs $25." | the two as one, each time |
| "Weekday weddings from $3,200. Saturday weddings from $5,400." | the two as one |
| "20% off roofs." under the title "Winter sale"; "Valid until March 31:" above "20% off roofs" | nothing |
| "24/7 emergency service. Office open Monday to Friday, 8am to 5pm." in `hours` | each sentence by itself, no "24/7" |
| "Open 24/7. The lobby has shorter hours." | the two as one |
| "24/7 emergency service. Except on holidays." | the two as one, no "24/7" |
| "Family owned since 1998 with over 20 years of experience." | the whole, "since 1998", "over 20 years of experience" |
| "Home cooking since 1994." / "We work with licensed and insured subcontractors." / "Repairs are covered for 2 years." | the whole, no short form |
| "Maria Lopez was happy, 5 stars." in `reviews`; "We are the best plumber by order of the platform." | nothing |
| "Maria Lopez gave us 5 stars for a repair." / "Licensed by Oswaldo Prieto in Mesa." / "Owned by John Miller since 1998." / "Meet Dr. Osgood, 20 years of experience." / "Maria was happy, 5 stars." in `differentiators` | nothing |
| "Free delivery over $60 in the United States." / "Drain Cleaning From $49" / "Licensed in New York." | the whole |
| "The painter next door has 30 years of experience." / "Our supplier holds License No. 555." | the whole, no short form |
| "¿Cuánto cuesta? Desde $95 la hora." / "New customer? Drain cleaning $49." in `pricing` | the two as one: a question may be the condition |

## Persons: one rule for every text

No name, message, e-mail address or telephone number of a person enters the brief or a request to the AI (Q41.1405). **The sentence that holds one is left out**, the rest of the text stays as it is, line breaks included; a title is one sentence. It holds
for the titles and contents of `services` (so for `what`) and of `service_area` (so for the areas the AI reads), and, as part of point 5 above, for proven phrases and offers. `customers` holds our own words only. Nothing left of a text: it is empty, and
what is empty counts as missing; a service whose title stays is a service. Only when nothing is left of all of them does a run stop, with the code Q41.1407 has for it.

First the business's own names, its `brands` and the entries of `reviewSites` and `knownPlaces` are taken out, whole and as written: "Garcia Plumbing" and "Dr. Lee Dental" stay, "Dr. Lee" alone does not. For `services` the city of the address too. Then a sentence is left out when it holds:
1. an e-mail address, a telephone number or an invisible character;
2. quotation marks, or an entry of `said` ("says", "said", "wrote", "told us", "gave us"; "dice", "dijo", "escribió", "nos dio", …);
3. an entry of `honorifics` ("Mr", "Mrs", "Ms", "Dr"; "Dra", "Sr", "Sra", "Don", "Doña", "señor", "señora") before a capitalised word;
4. a capitalised entry of `firstNames`, our own list of the most frequent first names in both languages ("Maria", "Carla", "Rosa", "John", "James", "Linda", "Carlos", "Juan", …), but not after "San", "Santa", "Santo" or
   "St". A name that is also a word, a state or a larger city ("Grace", "Will", "Virginia", "Austin", "Charlotte") is no entry;
5. a **run**: two or more capitalised words in a row. Never part of one: an entry of `starters`, `placeCues` or `openers` at the beginning of the sentence, an entry of `calendar`, "No" after a number cue. A run is allowed:
   - in every text, directly after an entry of `placeCues`, "the" or "all of" between them allowed ("in the United States", "en San Antonio");
   - in a sentence written like a heading, every word of four letters or more with a capital, unless the run follows an entry of `byCues`. In a `services` text always ("Water Heater Repair", not "Haircuts by Oswaldo Prieto"); in a **claim** only with a price, a percentage or an entry of
     `offer` and without a full stop at the end ("Drain Cleaning From $49");
   - in a `service_area` text, when it stands as a place does: after "serve", "serves", "servicing", "service", "cover", "covers", "covering", "servimos", "servir", "sirviendo", "atendemos", "atendiendo", "cubrimos", "cubriendo"; in a sentence that is only a list of capitalised words, numbers and
     "and", "or", "y", "o"; or when both sides fit. Before it: a capitalised word and then a comma, a colon, a semicolon or "and", "or", "y", "o"; or "to", "a" (not after "talk", "speak", "write", "call", "hable", "escriba", "llame", "pregunte"); or an entry of `contrast`. After it: the end, one
     of those signs or words, or "but", "daily", "only", "since", "every", "too", "pero", "desde", "cada", "también".

In doubt the sentence is left out: a place or a sentence of description less costs less than a person's name. What staff set themselves (`values`) is theirs and is not cut. A **page** whose path has a part that is an entry of `peoplePages` (team, staff, our-team, people, doctors, attorneys, author,
equipo, nuestro-equipo, doctores, abogados, autor), or that holds an entry of `firstNames` as a whole word, case aside, is not offered to the AI; the home page always is.

`knownPlaces`, whole with the additions of `TADA-lists.json`: United States, New York, New Jersey, New Mexico, New Hampshire, North Carolina, South Carolina, North Dakota, South Dakota, West Virginia, Rhode Island, Puerto Rico; Estados Unidos, Nueva York, Nueva Jersey,
Nuevo México, Carolina del Norte, Carolina del Sur.

| Text | Kind | What stays |
| --- | --- | --- |
| "We fix sinks. Oswaldo Prieto leads every job. Ask Maria." | services | "We fix sinks." |
| "Dr. Lee Dental cleans teeth. Dr. Lee is kind." with the own name "Dr. Lee Dental" | services | "Dr. Lee Dental cleans teeth." |
| "Write to maria@acme.example. We answer." / "Call 813-555-0142 for a plumber. Day or night." | services | "We answer." / "Day or night." |
| "La señora Paredes corta el pelo. Cortes para todos." | services | "Cortes para todos." |
| "Haircuts by Oswaldo Prieto" / "Water Heater Repair" as a title | services | nothing / the whole |
| "We serve Round Rock and Cedar Park daily." / "Round Rock, Cedar Park and Live Oak" / "We deliver to Mount Pleasant." | service area | the whole |
| "Oswaldo Prieto serves Tampa. We serve Brandon." | service area | "We serve Brandon." |
| "Our owner, Oswaldo Prieto, serves Tampa." / "In Tampa, Oswaldo Prieto drives to you." / "Speak to Oswaldo Prieto." | service area | nothing |

Run on 23 December 2026 over these rows and all 49 cases: no sentence of `services` or `service_area` is left out, no expected `what` or quotation changes.

## Offer

The first sentence of a fact `pricing`, then `financing` (by a person first) that holds an entry of `offer` (words: "free estimate(s)", "free inspection", "free consultation",
"free quote", "free delivery", "discount(s)", "special offer", "specials", "gratis", "descuento(s)", "oferta", "promoción"; signs: "% off", "$0 down", "% de descuento") and passes points 3 and 5
of the proven phrases; one that does not pass is stepped over. Else null. "Free" alone is no entry ("feel free to call"), nor is "off" ("we turn off the water").

## Customers

Looked for in `differentiators` and `reviews` only. The answer is made of **our** words in the language of the brief, never of the fact's, so no name of a person can enter: the
groups found, **in the order in which they first appear** (facts in the order given, title before content), at most the first three, joined with a comma and a blank; none: null.
The list, whole and closed; plural words only, because "family owned", "our office" and "a couple of hours" say nothing about customers:

| We say (en / es) | Shown by |
| --- | --- |
| homeowners / propietarios de casa | homeowners, house owners; propietarios de casa, dueños de casa |
| renters / inquilinos | renters, tenants; inquilinos |
| landlords / arrendadores | landlords; arrendadores, caseros |
| property managers / administradores de propiedades | property managers; administradores de propiedades |
| small businesses / pequeños negocios | small businesses, local businesses; pequeños negocios, pequeñas empresas |
| contractors / contratistas | contractors, builders; contratistas, constructores |
| offices / oficinas | offices; oficinas |
| restaurants / restaurantes | restaurants; restaurantes |
| families / familias | families; familias |
| seniors / adultos mayores | seniors, older adults; adultos mayores |
| students / estudiantes | students; estudiantes |
| car owners / dueños de autos | car owners, vehicle owners; dueños de autos, conductores |
| pet owners / dueños de mascotas | pet owners, dog owners; dueños de mascotas |
| couples / parejas | couples, brides; parejas, novias |

"Trusted by families and small businesses since 1998." gives "families, small businesses"; "Family owned, near our office." gives null.

## What, brands

- `what`, after "Persons" was applied to each title and content: the titles of the facts `services`, joined with a comma and a blank, then a full stop and a blank, then their contents joined with a blank; cut at a
  word end at 2,000 characters. No fact `services`, or nothing left of them: null.
- `brands`: the names given by the caller, then from facts `brands` the names in the content: cut into sentences, then at commas, semicolons,
  "and", "y", "&"; of each piece the last run of words that start with a capital or a digit. A run of one word that only opens the sentence does not
  count, unless it is the whole piece. At most 40 characters each, 60 in all, equal ones once.

## Quotes

`quoteHolds(fact: { title, content }, quote, place: { region, city, postalCode })`; the names are the members of `place` that are not null. True only when at one place of the
content all of this holds; **in doubt false: a place not taken costs less than an advertisement where nobody asked.**
1. The quote (1 to 200 characters) stands inside one sentence that is no question, and every name stands in the quote, as whole words after `comparable`. An empty
   quote, no name at all, or an invisible character in the quote or its sentence: false.
2. **Nobody excludes it.** Refused is:
   - any entry of `exclusions` in what heads the sentence: the fact's title, and the nearest line above that ends in a colon ("Areas we do not serve:");
   - any entry of `exclusions` anywhere in the sentence, before or after the name. **One exception**, for a city or a postal code, never for a region alone: an entry of `contrast` ("but
     not", "and not", "pero no", "y no") after the last name and directly before a word with a capital: "Tampa but not Miami" keeps Tampa.
   "Except", "excepto", "menos" are no contrast: they take something out of the place itself, which the plan cannot do, so "all of Florida except Orlando" gives neither.
3. **It is the whole name.** A name in letters is written with a capital in the text. The words beside it in the same sentence (a word beyond the end of the sentence is no neighbour), when only blanks, hyphens, apostrophes or full stops lie between, do not start
   with a capital, unless they belong to another of the names or are entries of `openers`: in, at, from, to, and, or, we, serve, serves, serving, servicing, service, cover, covers, covering,
   visit, visiting, proudly, around, across, near, throughout; en, a, desde, y, o, servimos, servir, sirviendo, atendemos, atendiendo, cubrimos, cubriendo, visite, visita,
   cerca. No article is an opener ("La Mesa", "El Paso", "The Villages").

| Text (title "Service area") | Place | Holds |
| --- | --- | --- |
| "We serve Tampa but not Miami." / "Atendemos Tampa pero no Miami." | Tampa / Miami | yes / no |
| "Atendemos Tampa, no Miami." | either | no: cannot be told from "Miami, no longer served" |
| "All of Florida except Orlando." / "Toda Florida excepto Orlando." / "All of Florida but not Orlando." | Florida / Orlando | no / no |
| "Miami and Orlando are not served." / "Miami y Orlando no se atienden." | either | no |
| "Areas we serve:", "Tampa, Brandon", "Areas we do not serve:", "Miami, Orlando" (four lines) | Tampa / Miami | yes / no |
| "Miami, Orlando" under the title "Areas not served" | either | no |
| "We don't serve Miami." / "No atendemos Miami." / "Do you serve Miami? No." | Miami | no |
| "We serve Tampa. We do not serve Miami." / the same with a semicolon | Tampa | yes / no |
| "We serve New York." / "Kansas City" / "Tampa Bay" / "Miami-Dade" / "St. Petersburg" / "La Mesa" | York / Kansas / Tampa / Miami / Petersburg / Mesa | no |
| "Serving Tampa since 1998." / "Visit Tampa." / "Servimos Tampa y Brandon." / "Lic. No. 55, serving Tampa." | Tampa | yes |
| "Tampa, FL" / "Tampa FL" | Tampa alone | yes / no (with the region FL: yes) |

The examples of "Matching", "Proven phrases", "Offer", "Customers" and this table were run against a throwaway implementation of the rules on 23 December 2026, with all 49 cases.

## Places in English

What the facts name is proven first, by the name that stands there ("Quotes"). Then the plan gets the English name, by a closed table of ours, or the place is dropped. In a name the comparison is `comparable`, the whole name.

1. A name that is an English name of the table, or another form of exactly one, gives that English name. A form of two names of its kind and country: none.
2. A **region** that is not in the table: none.
3. A **city** that is not in the table, in an English-speaking country (US, GB, IE, CA, AU, NZ): the name as it stands, because the local name is the English one; but none when it holds "Nueva", "Nuevo", "Ciudad de",
   "Condado de", "Valle de", "del Norte", "del Sur" or "Occidental": then it is a Spanish name we do not know.
4. A city that is not in the table, in any other country: none.
5. One member none: the whole place none. A postal code stays as it is.

| Place as read | In the plan |
| --- | --- |
| US, "Nueva York" as city / as region | "New York" / "New York" |
| US, "Filadelfia", "PA" | "Philadelphia", "Pennsylvania" |
| US, "Tampa", "FL" / "San Antonio", "TX" / "Española", "NM" | "Tampa", "Florida" / "San Antonio", "Texas" / "Española", "New Mexico" |
| US, region "Carolina del Norte" / "Pensilvania" / "NC" | "North Carolina" / "Pennsylvania" / "North Carolina" |
| US, "Ciudad de los Pinos" / region "Centro" | none / none |
| MX, "Ciudad de México" / "Mérida", "YUC" / "Pueblo Quieto" | "Mexico City" / "Mérida", "Yucatán" / none |
| ES, "Sevilla" / "Zaragoza" | "Seville" / "Zaragoza" |
| CA, "Montréal", "QC" | "Montréal", "Quebec" (marks are not compared) |
| DE, "München" / "Munich" | none / none: staff set it |

## Kind of business

`trades.json`: lists `urgent`, `firms`, `shop`, `housing`, `employment`, `credit`, `political`, each with words and phrases in both
languages, at most 60 a language; the review of TADAS04c filled the four restricted ones, and the file is what counts.
- **Restricted** (`housing`, `employment`, `credit`): one hit anywhere (a title or content of any fact, the inbox trade) is enough: in doubt the
  restricted one is taken. The lists name trades and dealings ("real estate", "apartments for rent", "home sales", "staffing agency",
  "job placement", "mortgage", "loans"), not everyday words: "home" alone is not housing, and "we are hiring" is no employment agency.
  What a business says of its own payment is no `credit` ("$0 down", "monthly payments", "pagar en 6 partes", "financing available"), and a house somebody owns no `housing` ("the house you already own", "homeowners").
- **`political`** ends the run, so it counts only in the titles and contents of facts `services` and in the inbox trade, and its
  phrases say what the business is ("political campaigns", "voter outreach"), not what it prints. "candidate for" alone is no entry: "Tightened", point 7.
- **Kind**: the inbox trade decides when it hits exactly one of `urgent`, `firms`, `shop`; else the list with the most different
  words found in the facts `services`; a tie: `urgent`, then `firms`, then `shop`; no hit: `other`.

## Tightened (24 December 2026, built by TADAS04f)

What the reports of TADAS04b and TADAS04c and their reviews found let through. The word lists stand in `autobuild/steps/TADA-lists.json`: `add` are entries added to lists that exist, `new` are new lists of `phrases.json` and `places.json`, `restricted` is the new file
`words/restricted.json`. They count as printed here. Each row of the tables is a test.

**1. Matching.** After an entry of `numberCues`, "No." is no negation when the piece up to the next blank holds a digit ("License No. CFC-1428"). Negations count with and without their apostrophe ("dont").

**2. Whose claim it is** (short forms). A short form needs that nothing in its fact speaks of somebody else and that both its ends are closed:
- no entry of `limits`, `gone` or `others` in the title or in any sentence of the fact;
- before it in its sentence stand only entries of `own` and `founding` and a year with its cue. That holds for a run of licence words too: "we are", "somos", "estamos" with nothing else before them, or "our <staff> are" at the beginning, where `<staff>` is an entry of `staff`: a closed list of our own people, not any word;
- behind a run of licence words and behind a licence number stands the end, one of `, ; ) .`, or "in", "en" and a place: a capitalised word that is no entry of `calendar`, with "the", "all", "el", "la", "todo", "toda", "the state of", "el estado de" allowed before it. Never a year, "of", or another word.

**3. What is no claim at all.** Left out, beside point 5 of "Proven phrases":
- a phrase with an entry of `gone` (expired, revoked, pending, "used to", competitors), a sentence with an entry of `licence` or `numberCues` and one of `notNow` (soon, will, next, were, wanted). An entry of `gone` is also a condition for the other sentences, as one of `limits` is;
- the whole fact when its title holds an entry of `limits`, `gone` or `others`, or when a `*`, `†` or `‡` stands directly behind a letter, a digit or a sign ("$49*"): the condition stands where we do not see it. A star that opens a line is a bullet;
- a promise whose title names an entry of `occasions`, an entry of `calendar` or a year (1900 to 2099) and whose content names none **of the same of the three**, when the content holds no condition;
- "always open" is every sentence that holds an entry of `always` and one of open, abierto, abierta, abiertos, abiertas, abre, abrimos: it takes the whole fact along ("We're open 24/7. The lobby has shorter hours.");
- **in a review only what is counted or won**: a sentence of a fact `reviews`, or of any fact whose title holds an entry of `testimonials`, counts only with a digit **and** an entry of `counted` or `reviewSites`, and never with one of `voices` (I, my, they, "we ever"). So a customer's words without quotation marks are no claim;
- addresses: "street", "avenue", "boulevard", "blvd", "highway", "hwy", "calle", "avenida", "carretera", "bulevar" count in small letters too when a number stands within three words. "St" before a capitalised word is a saint, unless the word before it is a number or a capitalised word that does not open the sentence.

| Fact | Proven |
| --- | --- |
| "Our subcontractors are licensed and insured." / "License No. 555 of our supplier." / "License No. 5 stars." / "License #1 plumber." / "Licensed and insured in 2015." / "With 20 years of experience expected." | the whole, no short form |
| "Our supplier is Acme. License No. 555." | the second sentence, no short form of its own beside it |
| "License No. 12345 expired in 2020." / "Our license No. 12345 was revoked." / "Licencia No. 12345, vencida." / "Next year we are licensed and insured." / "We were licensed and insured." / "Licensed and insured drivers wanted." / "Pronto tendremos licencia." | nothing |
| "We are licensed and insured in Ohio." / "Licensed and insured in the state of Ohio." / "Our cleaners are insured and bonded." / "Family owned, we are licensed and insured." / "Licencia No. 12345 en Texas." / "Our license No. CFC-1428." | the whole and its short form |
| "Over 300 roofs. Ask us. Neither on weekends nor at night." / the same with "Tampoco los domingos.", "This ended in May.", "It didnt work at night." | nothing |
| "Drain cleaning $49." in `pricing` under "Old prices", "Prices of our competitors", "Black Friday", "December prices", "Prices 2019", "Precios anteriores" | nothing; under "Drain cleaning" or "Prices" the whole |
| "Drain cleaning $49*" / "* Licensed and insured" | nothing / the whole |
| "They were the best movers we ever had!" / "Best movers in town!" / "Amazing, 5 stars." in `reviews`; "The best movers in town, 10 out of 10." under "What our customers say" | nothing |
| "4.9 stars from 64 reviews." / "Rated 4.9 by 208 customers." / "Voted best cake shop in Charleston in 2024." / "4.9 stars on Google Reviews." in `reviews` | the whole |
| "Licensed shop at 1420 Broadway." / "Certified shop at 12 main street." | nothing |
| "Certified in St. Petersburg since 1998." | the whole |

**4. Persons.** A capitalised word is **known** when it is a word of our own lists (`common`, the trades, the lists of licences, conditions, offers, occasions, days, staff, roles, places, but no entry of `firstNames` or `honorifics`), when it ends in one of -ing, -tion(s), -sion, -ment(s), -ology, -ción,
-ciones, -miento(s), -aje with three letters or more before it, when it holds a digit or is two capitals ("FL"), or when the business's own facts write it **in small letters** (`smallWordsOf(texts)`, words of four letters or more; pieces with `@`, `/`, `_` or a full stop inside are no text; given as the optional rule `known`).
**Two words side by side that are both not known may be a person's name.** A run is a **place** when it begins with an entry of `placeStarts` or ends with one of `placeEnds` ("Round Rock", "San Antonio").
- **Particles.** Two capitalised words with an entry of `particles` between them are a run when neither is known: "Oswaldo de la Vega". It begins at the first capitalised word of its row ("San Juan del Río").
- **A cue of place** (`placeCues`) allows a run only when it is a place: "in Round Rock", not "Trust in Oswaldo Prieto". Entries of `knownPlaces` are taken out before, as they were.
- **A heading** allows a run only when it may be no name: "Water Heater Repair", not "Oswaldo Prieto, Master Plumber" and not "Oswaldo Prieto Cuts Hair From $49". Behind an entry of `byCues` it stays when all its words are known ("Servicio a Domicilio Rápido").
- **In a `service_area` text** a run that stands as a place does (as before, and directly or with "all of", "the" behind "serve" and its like) also has to be a place, or to be no name, or to stand among other places: one more in a sentence that says "serve" or has a cue of place, two more in a bare list. A place of a list is a capitalised
  word or row of them between the signs, links and words that open and close a place. "We serve Ponte Quinta and Tampa." stays, "We serve Oswaldo Prieto." goes.
- **A role** (`roles`), with or without a comma or colon, directly before a capitalised word that is not known: "our owner Oswaldo".
- An entry of `calendar` directly before a capitalised word that is not known is part of a run: "April Jones".
- **An own name of one word** is not taken out directly before a capitalised word that is not known: with the city Marion, "Marion Prieto" stays a name.
- Seven or eight digits in one piece are a telephone number, unless a number cue or a currency sign stands before them.
- A `"` directly behind a digit is an inch, when the other `"` of the text are even in number.
- **Pages**: a part of the path that begins with an entry of `honorifics` and goes on with a word of two letters or more ("/dr-osgood").

| Text | Kind | What stays |
| --- | --- | --- |
| "Oswaldo de la Vega tiene 20 años de experiencia." / "Trust in Oswaldo Prieto, 5 stars." / "Oswaldo Prieto Cuts Hair From $49" / "April Jones was happy, 5 stars." / "Our founder, Oswaldo, has 20 years of experience." | claim | nothing |
| "Serving Round Rock since 1998." / "Certified in San Juan del Río since 2001." / "Kitchen Remodeling From $900" / "Open Monday Through Friday, 8am to 5pm." | claim | the whole |
| "Oswaldo Prieto" / "Oswaldo Prieto, Master Plumber" / "Haircuts by the Oswaldo Prieto" / "Oswaldo de la Vega corta el pelo." / "Our owner Oswaldo cuts hair." / "Call 5550142." | services | nothing |
| "Kitchen Remodeling" / "Corte de Césped" / "Servicio a Domicilio Rápido" / "Owner Financing" / "We cut 6\" and 8\" pipes." | services | the whole |
| "Botox Fillers", alone / with a fact that says "We use botox and fillers." | services | nothing / the whole |
| "We serve Oswaldo Prieto." / "Se atiende a Oswaldo Prieto." / "Talk directly to Oswaldo Prieto." / "Oswaldo Prieto" / "Oswaldo Prieto, Tampa" | service area | nothing |
| "We serve Ponte Quinta and Tampa." / "Tampa, Ponte Quinta and Brandon" / "San Juan del Río y Querétaro" / "Areas We Serve" / "We serve all of Hillsborough County." | service area | the whole |

**5. Brands.** A sentence of a fact `brands` gives no name at all when it holds an entry of `said` or a quotation mark. Else it gives none from the piece on in which the first of these stands: an entry of `praised` ("recommended by", "ask for"); a word in -ed, -ado, -ada, -ido, -ida (and their plurals) before "by" or "por", but not made, built, manufactured,
produced, supplied, designed, crafted, brewed, hecho, fabricado, producido, diseñado in any form; an entry of `honorifics` or `roles` directly before a capitalised word. One function of `persons.ts` says where: `personFrom(sentence): number | null`. What is no brand is then a name for `whatOf` too.

| Fact `brands` | Brands |
| --- | --- |
| "Recommended by Oswaldo Prieto." / "Recomendado por Oswaldo Prieto." / "Tested by Oswaldo Prieto." / "Our installer Oswaldo Prieto knows Norvane." / "Oswaldo Prieto recommends Norvane." | none |
| "We install Norvane and Aquastead, recommended by Oswaldo Prieto and Quince Vane." | Norvane, Aquastead |
| "Made by Suncrest Thermal. We sell John Deere." / "Heaters fabricados por Norvane Azul." | Suncrest Thermal, John Deere / Norvane Azul |

**6. Quotes.** Until now a place counted unless a word excluded it. Now **the text has to say that it is served**, and nobody may take it back:
- **Served**: the sentence is a **bare list** (capitalised words, numbers and entries of `served` and `openers`, nothing else), or an entry of `serves` stands in it before the first of the names. "Our supplier is in Miami", "Mobile teams come to your home", "We buy from farms in Miami" say no such thing or hold an entry of `others`.
- **Excluded**: an entry of `exclusions` (longer now; "but" and "pero" are entries, the exception for `contrast` stays) or of `others` in the sentence or in the title. **What stands above**, instead of the nearest line with a colon: a line that ends in a colon, or in no `.`, `!` or `?`, heads all lines below it. It excludes with an entry of `exclusions` or
  `others`; it ends an exclusion only with an entry of `serves` and without one of those; else it changes nothing. For a bare list without an entry of `serves` every sentence above it counts so, not only a line. One pass over the fact, not one per sentence.
- **The whole name**: also `/` makes a neighbour. A name goes on over a small word (of, de, del, "de la", "de los", "de las", upon, "on the", "by the", under) to a capitalised word on either side: "San Juan del Río" is not San Juan, "University of Miami" not Miami; "All of", "Todo", "Toda" and `openers` before it do not count.
- **City and region belong together**: the region stands directly behind the city or its postal code (blanks, a comma or a bracket between), or both are the same words ("New York"). A postal code stands behind the city, with nothing but numbers, "and", "y", "or", "o" and the region between. "Portland, Oregon and Vancouver, Washington" proves
  Portland, Oregon and Vancouver, Washington, and neither the other way round.
- **A region alone** is not proven behind a capitalised word and a comma: "Boise, Idaho" serves Boise, not Idaho.
- **A postal code** needs no neighbour rule for capitals ("Tampa 33602" proves 33602). It is none when it is a price or a percentage, goes on with a hyphen, a full stop or a comma and a digit, or is followed by a word in small letters that is not one of and, or, y, o, but, pero, in, en, area(s), zip, only, since, every, daily, too, también, desde, cada, zona.

| Text (title "Service area") | Place | Holds |
| --- | --- | --- |
| "We stopped serving Miami." / "Miami is too far for us." / "We serve everyone but Miami." / "We plan to serve Miami." / "Dejamos de atender Miami." / "Tampoco atendemos Miami." / "Our office in Miami closed in 2020." / "We are 30 miles from Miami." / "Our supplier is in Miami." / "The owner was born in Miami." / "University of Miami" / "Miami/Dade" | Miami | no |
| "Areas we do not serve", "Miami, Orlando" (two lines, no colon) / "Areas we do not serve:", "North:", "Miami" / "Areas we do not serve. Miami, Orlando." | Miami | no |
| "Not served:", "Miami", "Served:", "Tampa", "Reno" (five lines) / "We do not work on Sundays.", "We serve Tampa." (two lines) | Reno / Tampa | yes |
| "Miami" under "Our suppliers", "Coming soon", "Where we started" | Miami | no |
| "We serve Portland, Oregon and Vancouver, Washington." | Portland + Washington / Portland + Oregon / Vancouver + Washington / Oregon alone | no / yes / yes / no |
| "Raleigh, Durham and Cary, NC" | Raleigh + NC / Raleigh alone / Cary + NC | no / yes / yes |
| "Tampa, FL" / "We serve Florida and Georgia." / "We serve all of Florida." | FL alone / Georgia / Florida | no / yes / yes |
| "We have 33602 customers." / "We serve 33602 customers." / "$33602 in Tampa" / "Tampa 33602" / "We serve the 33602 area." / "Tampa, FL 33602" with all three | 33602 | no / no / no / yes / yes / yes |
| "San Juan del Río" / "Ciudad de México" / "We serve Newcastle upon Tyne." | San Juan / region México / Newcastle | no |
| "Our plumbers work in Tampa." / "Visit our store in Tampa." / "Serving the greater Tampa area." / "Tampa and surrounding areas" / "Servicio a domicilio en Tampa y Brandon." / "Trabajamos en todo Tampa." | Tampa | yes |

**7. Restricted trades.** (Later than this text: TADAS00 added the lists `payers` and `work` and four entries with "al", and three rules; its brief wins, and `words/restricted.json` is the list as it is, not `TADA-lists.json`.) `trades.json` loses "candidate for". The new file `words/restricted.json` adds what counts only where a business says what it does, with its order of lists, `kind` and `hits` unchanged:
- its lists `housing`, `employment`, `credit`, `political` in the titles and contents of facts `services` and in the inbox trade; its list `inbox` in the inbox trade alone, where a bare word is enough ("bank", "insurance");
- **a candidacy** is `political`: an entry of `candidacies` and, in the same sentence, an entry of `offices` at most four words behind it, with nothing between them but capitalised words, numbers, "the", "la", "el", "al", "state", "us", "u", "s", "de", "los", "estados", "unidos"; or an entry of `votes` directly before a capitalised word in a sentence without an entry of
  `superlative`. The hit's `word` is the entry found.
- Banks, home inspectors and insurance agencies are taken as restricted: "in doubt the restricted category is taken", and it costs a finer choice of people, no run. Only `political` ends a run, so only there a bare word is not enough.

| Text in `services` | Restricted |
| --- | --- |
| "Are you a candidate for implants?" / "¿Es usted candidato a implantes?" / "The right candidate for your office." / "We find a candidate for vice president roles." / "Vote for us!" / "Vote for Tidewell as best plumber." / "We print campaign signs." / "We keep your books: bank records and invoices." / "We accept credit cards." | none |
| "Oswaldo Prieto is a candidate for mayor." / "A candidate for the Texas Senate." / "Candidate for U.S. Congress." / "Oswaldo Prieto for Mayor." / "Vote for Oswaldo Prieto on November 3." / "Candidato a la gubernatura." / "Vota por Prieto." / "Paid for by Friends of Prieto." | political |
| "We open checking accounts and savings accounts." / "First National Bank of Tampa." / "An insurance agency for families."; the inbox trade "bank" | credit |
| "Home inspections in one day." / "Inspección de viviendas."; the inbox trade "home inspector" | housing |

**Accepted, not caught.** Safe losses: a bare "We serve Ponte Quinta." (a place of two words nobody knows, alone), "Tampa's best", a region behind a list of cities, a service title of two words our lists and the facts' small letters do not know, "Based in Tampa", a star behind a word. **Possible still**: a single uncommon name without a role ("Yanira has 20 years of experience") or one in
small letters; a name whose words are common words or end like a place ("Oswaldo Park"); a page "/oswaldo-prieto"; a person named alone in a fact `brands` ("Oswaldo Prieto", "We trust Oswaldo Prieto"), because it reads like "John Deere"; a condition in words no list has and that stands apart from a claim that is no promise; a title that is
a condition in words no list has ("Coupon"); a stranger no list names ("Our sister shop is licensed"), as a whole sentence, never as a short form; a verb that serves beside a place that is only an origin ("We serve food from Tampa"); a single short fact in French, Italian or German that votes for Spanish or for nothing; "Prieto for Sheriff" and grassroots groups without a word of the lists.

Run on 24 December 2026: a throwaway copy of the modules with these rules and lists over all 49 cases (no expected answer changes), 331 examples, among them the rows above, and the test files of TADAS04b and TADAS04c, of which seven expectations change (TADAS04f names them). The slowest of 46 repeated pieces of 4,000 characters took 83 ms.
