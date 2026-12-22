# TADA: how facts are read (shared by TADAS02a, TADAS04b, TADAS04c)

Settled by the plan where Q41.1405, Q41.1406 and Q41.1408 leave room. The cases of TADAS02a are written by these rules; the code of
TADAS04b and TADAS04c follows them. Words and lists stand in data files, English and Spanish; matching uses `comparable` of
`@erp/knowledge` (case, accents and punctuation aside, whole words).

## Language

Three lists of 60 words that share no word: the most frequent words of English, of Spanish, and `other` (French, Portuguese, Italian,
German, words that are neither English nor Spanish). Each fact votes for the list with the most hits in its title and content; a tie
or no hit gives no vote; a fact most of whose letters are not Latin votes `other`. The answer is the list with the most votes; a tie
or no vote: null. `other` means "clearly another language"; null means "no clear answer" and is what the caller may fill by country.

## Sentences

`Intl.Segmenter` with `granularity: 'sentence'` (Node, no package), also cut at line breaks; a piece that ends in an abbreviation of
the data file (`No.`, `Lic.`, `St.`, `Inc.`, `Dr.`, `Sr.`, `Ste.`, …) is joined with the next. A final full stop is cut off. What is
kept is always a piece of the fact, character for character.

## Proven phrases

1. Only facts of `licenses`, `warranties`, `pricing`, `reviews`, `differentiators`, `hours`.
2. A sentence of 2 to 150 characters counts when it holds a digit, or a word of the lists `licence` ("licensed", "insured", "bonded",
   "certified"; "con licencia", "asegurado", …) or `superlative` ("best", "#1", "top-rated", "largest", "award"; "mejor", "líder",
   "premiado", …). It is taken whole, so that its conditions stay with it.
3. Besides, a **short form** is cut out of a sentence of any length, but only when the sentence holds no word of the list `limits`
   (negations and conditions: "not", "no longer", "never", "except", "only", "until", "if", "when", "up to"; "no", "ya no", "nunca",
   "excepto", "solo", "hasta", "si", …): a year with its cue ("since 1998", "established in 1998", "desde 1998"); a length of
   experience ("20 years of experience", "over 20 years", "más de 20 años"); "24/7", "24 hours a day"; a run of licence words
   ("licensed, bonded and insured"); a licence number with its cue ("License No. 12345").
4. **Never a short form for a price, a percentage, a discount, a rating or a superlative**: cut off, "$49" loses "for new customers".
5. Left out: a sentence that reads as an instruction (`looksLikeInstruction`), holds a web or e-mail address or a telephone number;
   and in `reviews` one with quotation marks, or that ends in a name after a dash or "by"/"de" (the words of a person).
6. Facts written by a person first, else in the order given; equal ones (`comparable`) once; at most 100.

## Offer

The first sentence of a fact `pricing`, then `financing` (by a person first) that holds a word of the list `offer` ("free", "% off",
"discount", "special", "$0 down"; "gratis", "descuento", "oferta", "promoción", …), at most 150 characters, word for word, and passes
point 5. Else null.

## Customers

The list `customers`: groups of customers, each with what we say in English and Spanish ("homeowners", "small businesses",
"landlords", "families", …) and the words that show it. Looked for in `differentiators` and `reviews` only. The answer is made of our
words, never of the fact's, so no name of a person can enter: at most three, joined with a comma; none: null.

## What, brands

- `what`: the titles of the facts `services`, joined with a comma, then their contents, cut at a word end at 2,000 characters.
- `brands`: the names given by the caller, then from facts `brands` the names in the content: cut at commas, semicolons, line breaks,
  "and", "y", "&"; of each piece the last run of words that start with a capital or a digit, but not a run that only opens the
  sentence unless it is the whole piece. At most 40 characters each, 60 in all, equal ones once.

## Quotes

`quoteHolds(text, quote, names)`: the quote (1 to 200 characters) stands in the text and every name stands in the quote, as whole
words after `comparable`. An empty quote or no name at all: false.

## Kind of business

`trades.json`: lists `urgent`, `firms`, `shop`, `housing`, `employment`, `credit`, `political`, each with words and phrases in both
languages.
- **Restricted** (`housing`, `employment`, `credit`): one hit anywhere (`what`, any fact, the inbox trade) is enough: in doubt the
  restricted one is taken. The lists name trades and dealings ("real estate", "apartments for rent", "home sales", "staffing agency",
  "job placement", "mortgage", "loans"), not everyday words: "home" alone is not housing, and "we are hiring" is no employment agency.
- **`political`** ends the run, so it counts only in the titles and contents of facts `services` and in the inbox trade, and its
  phrases say what the business is ("political campaigns", "candidate for", "voter outreach"), not what it prints.
- **Kind**: the inbox trade decides when it hits exactly one of `urgent`, `firms`, `shop`; else the list with the most different
  words found in the facts `services`; a tie: `urgent`, then `firms`, then `shop`; no hit: `other`.
