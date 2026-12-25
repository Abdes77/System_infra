# TAB6S03a · Groups, the check of a text, facts and limits

## Outcome

One pure file says which texts can be tested together, whether a wording may be sent, and what the engine's limits judge it by. It opens no connection and needs nothing of TAB2 or TAB3; the kind itself (TAB6S05b) and the staff procedures (S05a) call it.

## Read

- autobuild/steps/TAB6-common.md
- packages/server/test/experiments/text-cases/cases.ts (the answers you must give) and autobuild/steps/TAB6S01a.md, section "The rule the answers follow": the rule stands there and only there
- packages/server/src/emails/text.ts; the block `billingMail` of packages/server/src/emails/locales/en.json
- packages/server/src/experiments/index.ts and kinds.ts (`Facts`, `LimitSpec`); packages/experiment-rules/src/limits.ts (only `checkFacts` and `holds`: how `none_of` and a list are compared; for the version in use its last argument is `'skip'`, for any other one `{ waived: [] }`)

## Owns

- packages/server/src/experiments/kinds/text-rules.ts (new); packages/server/src/experiments/index.ts (added exports); packages/server/src/emails/text.ts (the type `Words` and `export const EMAIL_LANGUAGES: readonly string[] = Object.keys(emailCatalogs);`, nothing else)
- packages/server/test/experiments/text-rules.test.ts (new)
- packages/server/package.json, the workspace catalog and pnpm-lock.yaml only when you add a package (rule 14)

## Do not change

- packages/server/test/experiments/text-cases/** (TAB6S01a: the specification of this step)

## Interfaces (what later steps call)

```ts
export type TextFaultCode = …;                       // the codes of cases.ts, and 'text_ref'
export interface TextFault { key: string | null; lang: string | null; code: TextFaultCode }
export interface TextGroup { key: string; keys: readonly string[] }
export const TEXT_KIND = 'text';
export const BUILT_IN_REF = 'builtin';
export const TEXT_GROUPS: readonly TextGroup[];
export function textGroup(subject: string): TextGroup | undefined;
/** The English built-in text of each key of the group. */
export function builtInTexts(group: TextGroup): Readonly<Record<string, string>>;
/** The marks of a text, `['date', 'workspace']`, sorted, repeats kept. */
export function marksOf(text: string): string[];
export function faultsOfTexts(content: unknown): TextFault[];   // sorted by key, language, code; never throws
/** The check sum of the group's built-in words in every language of the catalog. */
export function builtInSum(group: TextGroup): string;
/** The only maker of a version: works out `ref` and `builtIn` (TAB6-common.md, "The shapes"). */
export function textVersion(group: TextGroup, texts: Words): { ref: string; content: TextContent };
/** The entries of `list`, as written there, that occur in one of `texts` (the rule of WORD_CASES). */
export function forbiddenIn(texts: readonly string[], list: readonly string[]): string[];
/** Whether every key of the group has a text in `lang`: laid over in it, or built in. */
export function speaks(content: TextContent, lang: string): boolean;
/** `forbidden`: the staff's saved list. Pure; the kind reads the list (TAB6S05b). */
export function textFacts(version: { ref: string; content: unknown }, act: string, input: unknown, forbidden: readonly string[]): Facts;
export const TEXT_LIMITS: readonly LimitSpec[];
```

- **Detection** (rule 14: packages first; tried on 24 December 2026 with the versions in the lock file):
  - `linkifyjs` 4.4.0 (MIT, `find`) finds bare domains, `localhost:3000`, `you@localhost`; it finds nothing in `example。com` or `example[.]com` before folding, in an IP address, or in `javascript:…`. For IP addresses `net.isIP` of Node on each token.
  - `libphonenumber-js` (`findPhoneNumbersInText`, a dependency already) finds only numbers with a country code without a default country; the run of 7 digits of the rule is yours.
  - Characters by Unicode properties (`\p{Cc}`, `\p{Cf}`, `\p{Default_Ignorable_Code_Point}`, `\p{Bidi_Control}`, lone surrogates); currency codes from `Intl.supportedValuesOf('currency')`, in capitals only: `ALL`, `TRY` and `TOP` are codes.
  - Look at `tldts` (MIT) and `@microsoft/recognizers-text-number-with-unit` (MIT) before you write more than a few lines of your own; say in `Rule 14:` why you took them or not.
- "Unless the built-in text has the same one": compared by the found value.
- **`speaks`** (Q43.603: "A company whose mail language is missing in **any** version of the test does not take part"): the built-in words speak the languages of the email catalogs (`en` today); a changed key speaks the languages of its map. A regional tag falls back to its base language, as `catalogText` does. English as the last resort does not count as speaking.
- `builtInSum` and `speaks` take the languages from `EMAIL_LANGUAGES`, never from a list of their own.
- **Types and `checkFacts`**: `text-rules.ts` imports nothing of `@erp/experiment-rules` (the import rules of `main` forbid it; TAB3 brings the dependency). It takes its types from the kind: `import type { TestKind } from '../kinds.ts'; type LimitSpec = TestKind['limits'][number]; type Facts = Awaited<ReturnType<TestKind['facts']>>;`, never `Facts` or `LimitSpec` from kinds.ts, which TAB3 no longer exports there. Only the **test** calls `checkFacts`, by the relative path `../../../experiment-rules/src/index.ts`. No package.json and no import rule changes for it.
- **`textFacts`** gives:
  - `faults`: the codes of `faultsOfTexts`, each once; `text_ref` when `ref` is not `textVersion`'s (`builtIn` plays no part in it), or `builtIn` is there and is not 64 hex characters; for the act `use` a `ref` that begins with `proposal:` is **no** fault (TAB6-common.md, difference 9: the gate asks again with the true one), for `send` it is; `text_group` when `input` is an object whose `group` is another one than the content's. For anything unreadable `['text_shape']`; it never throws. A `builtIn` of other words is **no** fault: the engine answers `changed_since` for it.
  - `words`, for the act `use` only (`[]` otherwise): of the effective texts of the group (laid over, else built in, every language) every run of 1 to 5 words (`Intl.Segmenter`, `granularity: 'word'`; what stands between them as written, no mark inside), each **as written, in lower case, in upper case and with a capital first letter**; and `forbiddenIn(texts, forbidden)`, the staff's own entries exactly as they wrote them. The second part makes the rule whole, because the engine compares exactly (`none_of`); the first lets the save of a new list be refused at once for the usual spellings, since the save judges what is in use before the new list can be read.
- **`TEXT_LIMITS`**: one limit per fault code for act `use` (`{ code, kind: 'never', act: 'use', fact: 'faults', op: 'none_of', value: { fixed: [code] } }`), `text_ref` too, so that a refusal names its reason; one for act `send`, code `text_send`, whose fixed list holds all codes; and the staff's `text_words_never` (`act: 'use'`, fact `words`, `op: 'none_of'`, `value: { staff: true, type: 'list' }`, no suggested value: design 5.5 gives none). Why it is not asked again at `send`: a newer list of the staff pauses the open test and judges its versions anew.
- `index.ts` exports these names. It "registers no kind" and must stay so.

## Done when

- `pnpm test packages/server/test/experiments/text-rules.test.ts packages/server/test/experiments/text-cases` passes; the test runs all 72 cases against `faultsOfTexts`, unchanged
- all 14 lists of `WORD_CASES` against `forbiddenIn`, unchanged; and for each entry found, `checkFacts(TEXT_LIMITS, <list with this entry under text_words_never>, 'use', { faults: [], words }, { waived: [] })` refuses with `text_words_never`, `words` being those that `textFacts` gives for a content that holds the text. The faults are set to `[]` because these texts are no valid versions and a fault would be answered first
- further cases: facts and `checkFacts` with `TEXT_LIMITS` for a good version, each fault (the limit that refuses has that fault's code), a wrong `ref`, a `ref` `proposal:<id>` for both acts, no `builtIn`, a foreign group in `input`, the built-in version, another `builtIn`; `builtInSum` changes with one changed word; `speaks` for `en`, `en-GB`, `sv`; hostile contents (getters that throw, `__proto__`, 1 MB, 600 characters made to slow an expression down) never throw and end under 200 ms
- the built-in words of both groups have no fault themselves
- `node autobuild/steps/tab6-checks.mjs phases` and `pnpm check:licences` exit 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `Rule 14:` and `Settled details:`

## For the reviewer

This is what stands between a model's words and a customer's inbox. Try to send a link, a number, a price or a hidden character past it that the 72 cases do not name. Is a harmless sentence refused? Can `faults` be empty while `marksOf` differs?

## Out of scope

- `TestKind`, goals, reading the words in use, any registration (TAB6S05b); laying words over (S04a).
