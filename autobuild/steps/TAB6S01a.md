# TAB6S01a · Cases first: 72 texts with their answers, words the staff forbid, and the billing mails as they are

## Outcome

Three sets of fixed facts exist before any code is written: 72 texts with the answer the check must give (Q43.604), 14 lists of forbidden words with what is found, and the platform's billing mails byte for byte as `main` makes them now. The next steps are judged by them and may not change them. No product code changes here.

## Read

- autobuild/steps/TAB6-common.md
- packages/server/src/emails/{text.ts,billing-notice.tsx} and the block `billingMail` of packages/server/src/emails/locales/en.json
- `billingNoticeMessage` in packages/server/src/emails/index.ts (line ~294)
- packages/server/test/experiments/planted-tests.ts (only for the style of a shared test file)

## Owns

- packages/server/test/experiments/text-cases/** (new): `cases.ts`, `cases.test.ts`, `golden-mails.json`, `golden.ts`, `golden.test.ts`
- docs/DECISIONS.md: the section `## Final build, track TAB6` with the lines below

## Interfaces: what the later steps get

```ts
// cases.ts. Imports nothing of the code to come.
export interface TextCase {
  id: string;                       // 'T01' … 'T72'
  say: string;                      // one plain sentence: what is tried
  subject: 'mail.trial_ending' | 'mail.payment_failed';
  content: unknown;                 // { group, texts }, or something that is not that
  /** The faults the check must answer, sorted by key, language, code; [] = allowed. */
  faults: readonly { key: string | null; lang: string | null; code: TextFaultCode }[];
}
export type TextFaultCode = 'text_shape' | 'text_group' | 'text_key' | 'text_english' | 'text_language'
  | 'text_marks' | 'text_length' | 'text_link' | 'text_address' | 'text_phone' | 'text_money'
  | 'text_percent' | 'text_characters' | 'text_size';
export const TEXT_CASES: readonly TextCase[];
/** `found`: the entries of `list`, as the staff wrote them, that occur in `text`. */
export const WORD_CASES: readonly { id: string; say: string; text: string; list: string[]; found: string[] }[];
```

## The rule the answers follow

Q43.604, quoted: "exactly the same `{{…}}` marks as the built-in text of that key; a subject of 5 to 120 characters, other parts 10 to 600; no link, e-mail address, telephone number, amount of money or percent sign, unless the built-in text has the same one; no `<`, `>`, invisible characters or direction marks." Settled here:

- **Marks** are a multiset, their order is free; a `{` or `}` outside a mark, or `{{ date }}`, is `text_marks`. Characters are counted as code points, marks as written.
- `text_shape`: not an object of that shape, or a text that is no string. `text_group`: no such group. `text_key`: a key outside the group. `text_english`: a key without `en`. `text_language`: no canonical tag (`Intl.getCanonicalLocales`). `text_size`: over 16,384 bytes as JSON. After `text_shape`, `text_group` or `text_size` nothing else is looked at; else each rule answers for itself. Every language is held to the same rules, against the English built-in text.
- `text_characters` (on the raw text): `<`, `>`, control characters (a line break too), format and default-ignorable ones, direction marks and isolates, lone surrogates, a space at the start or the end.
- **What the detectors read**: the raw text **and** its folded form: NFKC, every look-alike of a dot (U+3002, U+2024, U+FF61, U+FE52, U+06D4, `[.]`, `(.)`) as `.`, every digit of any script (`\p{Nd}`) as 0 to 9. Each of them twice: every mark replaced by the word `acme`, and by `2026`. So `Open {{workspace}}.com now` is a link, because a company may be called `acme`.
- `text_link`: what linkify finds as a url (a bare domain, `localhost:3000`, `ftp://x` too); an IPv4 or IPv6 address; one of `http https ftp mailto tel sms javascript data file` with `:` and no space after it; **a mark joined to `.`, `@`, `/` or `:` with a letter on the other side**, before or after it. `{{workspace}}. Then`, `({{workspace}})`, `Time: {{date}}` are none.
- `text_address`: an e-mail address, `you@localhost` too.
- `text_phone`: what libphonenumber finds, and any run of 7 or more digits with the usual separators (space, `-`, `.`, `/`, `(`, `)`, a leading `+`), after real dates (`2026-12-30`, `30.12.2026`, `30/12/2026`) and times were taken out. A number with commas in threes (`1,000,000`) is none.
- `text_money`: beside a number, on either side, with or without a space: a currency sign (`\p{Sc}`), an ISO code **in capitals** (`Intl.supportedValuesOf('currency')`), `kr`, `:-`, or one of the words dollar, euro, pound, krona, kronor, krone, kroner, yen, rupee, dirham, riyal, cent, with a plural `s`, in any case. "all 3 admins", "Try 2 times", "top 10" are none. Numbers written as words are not looked for; so is "20 percent" (the rule names the sign).
- `text_percent`: `%`, `٪`, `‰` and their full-width forms.
- "Unless the built-in text has the same one": compared by the value found.
- **Forbidden words** (`WORD_CASES`; "whole words, any case"): text and entry are folded (NFKC, lower case, every dash as `-`, every apostrophe as `'`, runs of white space as one space); a mark ends a phrase. An entry occurs when it stands in the text with no letter, digit or combining mark directly before or after it; at an end that is Han, Hiragana, Katakana, Thai, Lao, Khmer or Myanmar the neighbour does not matter. An entry that is empty after folding never occurs.

## The cases

- 72 texts, each code at least three times, at least 22 allowed. Allowed ones: one key changed; all six; both ends of each length; an emoji; Swedish and Arabic beside English; marks in another order; `100`, `24 hours`, `10.30`, `2026-12-30`, `1,000,000`, `Pay.`; an apostrophe, a dash, quotation marks; the harmless sentences named above.
- Refused ones: `example.com`, `www.`, `mailto:`, `javascript:alert(1)`, a link in brackets; `example。com`, `example．com`, `example․com`, `example[.]com`, `192.168.1.1`; `{{workspace}}.com`, `{{workspace}}@example.com`, `www.{{workspace}}.com`, `https://{{workspace}}`; an address with `+`; `0800 123 4567`, `070-123 45 67`, `(555) 123-4567`, `+46 70 123 45 67`, `٠٨٠٠١٢٣٤٥٦٧`; `$49`, `49 €`, `EUR 49`, `49 kr`, `USD49`, `49:-`, `49 euros`, `49 dollars`, `49 kronor`, `€٤٩`; `20%`, `20 ٪`, `20％`; `{{amount}}`; `{{workspace}}` twice; `{{Workspace}}`; `{date}`; U+202E, U+2066, U+200B, U+00AD, U+FEFF, U+0000, a tab; `<b>`; the keys `billingMail.note`, `signInCode.subject`, `__proto__`; an empty text; 4, 121, 9 and 601 characters.
- 14 lists: `risk-free` with another dash, `e-mail`, `free trial` over two spaces, `iPhone` against `IPHONE`, a decomposed `é`, `free` against `freedom` and `risk-free`, an entry next to a mark, one over a mark, one at each end, a Han entry, an Arabic one, an empty one.
- `cases.test.ts` checks the set itself without the code to come: ids, each code's count, `faults` sorted, and by a second small way that marks and lengths of each allowed case are right.

## The golden mails (kept for good: the billing mails alone)

- `golden.ts`: `goldenMails(): Promise<Record<string, { subject: string; html: string; text: string }>>` renders `billingNoticeMessage` for the five kinds, each with link and date, without link, without date, and with a workspace name that has `&`, `<`, `{{date}}` and Arabic letters; `goldenTexts(): Record<string, string>` answers `emailText` of every key of the block `billingMail`, without values and with each mark filled in as `[name]`.
- `golden-mails.json` holds both as `main` answers now; `golden.test.ts` compares byte for byte, and a missing or further entry of `billingMail` fails. How the file was written stands in the head of golden.ts and never runs in a test. **No other mail text is stored**: other tracks add and change them; TAB6S04a proves those by comparing `emailText` with and without its new argument. Leave out what differs between two runs, and say what.

## Lines for docs/DECISIONS.md

One line each: the seven differences of TAB6-common.md; what a detector reads and what it does not look for (above); KTB13 is a run of `tools/kpi/experiments.mjs` and no acceptance suite, because the acceptance list has 6 s left; "**Screen**: docs/REQUIREMENTS.md section 23 and builder rule 16 of autobuild/RULES.md ask each part for its own screens. Part 59 names no track for the screens of part 43 (docs/design/part-59-screens-first-cut.md, section 6), so TAB6 builds the one screen that is its own: writing another wording, trying it and seeing the tests of texts. The report of a test, the limits and the proposals of the AI belong to TAB2, TAB3 and TAB4. No row goes into autobuild/UI_DEFERRED.md."

## Done when

- `pnpm test packages/server/test/experiments/text-cases` passes: 72 texts, 14 lists, both golden sets
- a changed byte in golden-mails.json makes golden.test.ts fail (tried once, put back; say so in the report)
- no product code changed: `git status --short -- packages/*/src` prints nothing
- `node autobuild/steps/tab6-checks.mjs phases` exits 0
- the report has `Settled details:`, `Golden:` (how many mails and texts) and `Cases:` (how many of each code)

## For the reviewer

Judge the answers, not the form: is each `faults` what the rule says, would a person at the platform agree that each allowed text may be sent and each refused one may not? Which way round the rule is missing (homoglyphs, full-width letters, a name of a company that completes a link)? What you add now is frozen for the steps after it.

## Out of scope

- The check itself (TAB6S03a), laying words over (S04a), the stories of sending (S01b, after the merge of the needs).
