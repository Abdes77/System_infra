# TADA: how facts are read (shared by TADAS02a, TADAS02d, TADAS04b, TADAS04c)

Settled by the plan where Q41.1405, Q41.1406 and Q41.1408 leave room. The cases of TADAS02a and TADAS02d are written by these rules; the
code of TADAS04b and TADAS04c follows them. In doubt a phrase or a place is left out. Lists stand in data files, English and Spanish.

## Matching

- An entry of letters, digits and spaces is compared through `comparable` of `@erp/knowledge` (case, accents and punctuation aside), as whole
  words. `comparable` drops signs: "#1" would become "1", "% off" would become "off".
- So **an entry that holds `%`, `#`, `$` or `/`** ("% off", "#1", "$0 down", "24/7") stands in the member `signs` of its list, not in `words`,
  and is looked for in the lower-cased raw text, where no letter or digit touches the entry's own outer letters and digits ("#1" is not in "#12").
- A price is a currency sign or word beside a number; a percentage is a number with `%` or its word; both are read in the raw text.

## Language

Three lists of 60 words that share no word: the most frequent words of English, of Spanish, and `other` (French, Portuguese, Italian,
German, words that are neither English nor Spanish). Each fact votes for the list with the most hits in its title and content; a tie
or no hit gives no vote; a fact most of whose letters are not Latin votes `other`. The answer is the list with the most votes; a tie
or no vote: null. `other` means "clearly another language"; null means "no clear answer" and is what the caller may fill by country.

## Sentences

`Intl.Segmenter` with `granularity: 'sentence'` (Node, no package), also cut at line breaks; a piece that ends in an entry of `abbreviations`
(`No.`, `Lic.`, `St.`, `Inc.`, `Dr.`, `Sr.`, `Ste.`, `a.m.`, …) is joined with the next. A final full stop is cut off. What is kept is always a
piece of the fact, character for character.

## Proven phrases

1. Only facts of `licenses`, `warranties`, `pricing`, `reviews`, `differentiators`, `hours`.
2. A sentence of 2 to 150 characters counts when it holds a digit, or an entry of `licence` ("licensed", "insured", "bonded",
   "certified"; "con licencia", "asegurado", …) or of `superlative` ("best", "#1", "top-rated", "largest", "award"; "mejor", "líder",
   "premiado", …). It is taken whole.
3. **Conditions stay with a price.** A sentence with a price, a percentage or an entry of `offer` is judged with its neighbours: when the sentence before or
   after it in the same fact holds an entry of `limits`, the two are taken together, as they stand, if they have at most 150 characters; else the
   sentence is left out. A `limits` entry in the fact's title: left out.
   `limits` are negations and conditions: "not", "no longer", "never", "except", "only", "until", "if", "when", "up to", "new customers"; "no", "ya no",
   "nunca", "excepto", "solo", "hasta", "si", "clientes nuevos", ….
4. Besides, a **short form** is cut out of a sentence of any length, but only when the sentence holds no entry of `limits`: a year with its
   cue ("since 1998", "established in 1998", "desde 1998"); a length of experience ("20 years of experience", "over 20 years", "más de 20
   años"); "24/7", "24 hours a day"; a run of licence words ("licensed, bonded and insured"); a licence number with its cue ("License No.
   12345"). **Never a short form for a price, a percentage, a discount, a rating or a superlative.**
5. Left out:
   - a sentence that reads as an instruction (`looksLikeInstruction`) or holds an entry of our own list `orders` ("by order of", "you must", "always
     say", "the ad", "the assistant", "the platform"; "por orden de", "di siempre", "el anuncio", "la plataforma", …): `looksLikeInstruction` knows only the
     obvious ones;
   - a sentence with a web or e-mail address or a telephone number, or with a character of another script than the rest of its word;
   - in `reviews`: a sentence with quotation marks, with an entry of `said` ("says", "said", "wrote", "told us", "gave us"; "dice", "dijo",
     "escribió", "nos dio", …), or with two or more capitalised words in a row that are neither one of the business's own names or brands nor an
     entry of `reviewSites` ("Google Reviews", "Better Business Bureau", …). These are the words or the name of a person.
6. Facts written by a person first, else in the order given; equal ones (`comparable`) once; at most 100.

## Offer

The first sentence of a fact `pricing`, then `financing` (by a person first) that holds an entry of `offer` ("free", "% off", "discount",
"special", "$0 down"; "gratis", "descuento", "oferta", "promoción", …), word for word, by points 3 and 5 of the proven phrases, at most 150 characters.
Else null.

## Customers

The list `customers`: groups of customers, each with what we say in English and Spanish ("homeowners", "small businesses",
"landlords", "families", …) and the words that show it. Looked for in `differentiators` and `reviews` only. The answer is made of our
words, never of the fact's, so no name of a person can enter: at most three, joined with a comma; none: null.

## What, brands

- `what`: the titles of the facts `services`, joined with a comma and a blank, then a full stop and a blank, then their contents joined with a blank; cut at a
  word end at 2,000 characters. No fact `services`: null.
- `brands`: the names given by the caller, then from facts `brands` the names in the content: cut into sentences, then at commas, semicolons,
  "and", "y", "&"; of each piece the last run of words that start with a capital or a digit. A run of one word that only opens the sentence does not
  count, unless it is the whole piece. At most 40 characters each, 60 in all, equal ones once.

## Quotes

`quoteHolds(text, quote, names)` is true only when all of this holds at one place of the text:
1. The quote (1 to 200 characters) stands in the text, inside one sentence, and every name stands in the quote, as whole words after `comparable`. An
   empty quote or no name at all: false.
2. **Nobody excludes it.** In that sentence no entry of `exclusions` ("not", "no longer", "except", "excluding", "outside", "but not"; "no", "excepto",
   "salvo", "fuera de", …) stands before the name, and none within the three words after it ("Miami is not served").
3. **It is the whole name.** No capitalised word touches the name, with only a blank or a hyphen between, that is not itself one of `names`: "York"
   in "New York", "Kansas" in "Kansas City", "Tampa" in "Tampa Bay" do not hold. A first word of the sentence that stands in the language lists ("In", "En",
   "We") does not count. So "Tampa, FL" holds with or without the region; a text all in capitals holds nothing.

## Kind of business

`trades.json`: lists `urgent`, `firms`, `shop`, `housing`, `employment`, `credit`, `political`, each with words and phrases in both
languages.
- **Restricted** (`housing`, `employment`, `credit`): one hit anywhere (a title or content of any fact, the inbox trade) is enough: in doubt the
  restricted one is taken. The lists name trades and dealings ("real estate", "apartments for rent", "home sales", "staffing agency",
  "job placement", "mortgage", "loans"), not everyday words: "home" alone is not housing, and "we are hiring" is no employment agency.
- **`political`** ends the run, so it counts only in the titles and contents of facts `services` and in the inbox trade, and its
  phrases say what the business is ("political campaigns", "candidate for", "voter outreach"), not what it prints.
- **Kind**: the inbox trade decides when it hits exactly one of `urgent`, `firms`, `shop`; else the list with the most different
  words found in the facts `services`; a tie: `urgent`, then `firms`, then `shop`; no hit: `other`.
