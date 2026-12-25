# TADF2S04h · [free] Wire: leads switched on without cutting off other notices, and the account's counter

## Outcome

Our app can be subscribed to a Page's leads only after somebody read which notices it gets there, and with all of them. Today `subscribeLeads` in `packages/ads-wire-meta/src/leads.ts` posts `subscribed_fields: "leadgen"` alone. If Meta's POST replaces the list, and the inbox or the posts of our product use the same app, our write silently cuts off messages,
comments and mentions of a customer, and theirs our leads. Nothing in the server calls it yet. Found by track TPO9.

And, because the same lists of extras change: **what an account has spent by Meta's own count can be read also when it has no limit.** `getAccount` answers `cap: null` then and drops the number, but the core works out every limit from that count (TADS's `capCounter`), the first one too. Meta's reference on `amount_spent`: "with respect to `spend_cap`. Or total amount in the absence of `spend_cap`."

## Read

- `autobuild/steps/TADF2-common.md`; `node autobuild/steps/tadf2-checks.mjs req Q41.1551.1 Q41.1556.1 Q41.1556.2`; `node autobuild/steps/tadf2-checks.mjs fixtures subscribeLeads listLeadForms`
- The rule's twin, in meaning, never copied, nothing of `packages/posts` imported: `git show 31a198e21:autobuild/archive/TPO9/reports/TPO9S11.review.md` ("For a wire track") and the table "The fields a network notifies of" in `git show 31a198e21:docs/ARCHITECTURE.md` (`git fetch origin claude/final-build-tpo9-e` when the commit is not here)
- `packages/ads-wire-meta/src/{leads,accounts,money,answers,errors,request,constants,index,extra-notes,dsa}.ts`, in `notes.ts` `subscribeLeads` and `setAccountCap`; in the tests the places that name `subscribeLeads`, the extras and their counts: `grep -n "subscribeLeads\|EXTRA\|OF_ADS\|OF_INSTAGRAM\|37" packages/ads-wire-meta/test/*.ts packages/server/test/advertising/platforms/meta/*.ts packages/server/test/advertising/platforms/meta/cases/*.ts`
- `packages/server/test/advertising/platforms/meta/`: `speaker.ts`, `speaker/leads.ts`, `speaker-check.ts`, `unheard.json`, `faults.ts`, `fixtures.ts`; `packages/server/src/advertising/platforms/meta/pages.ts`
- Meta: https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/ (Reading, Creating, **Deleting**) and https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/ ("Install Your App")

## Owns

- `packages/ads-wire-meta/src/{page-fields,account-counter,dsa,leads,constants,index,notes,extra-notes}.ts`
- `packages/ads-wire-meta/test/{page-fields,account-counter,leads,entry,account-of,harden,conformance}.test.ts`, `packages/ads-wire-meta/test/conformance/run.ts`
- `packages/ads-wire-meta/test/fixtures/{readPageFields,removeLeadField,subscribeLeads,readAccountCounter}/*.json`
- `P/pages.ts`, `PT/pages.test.ts`, `PT/fixtures.ts`, `PT/fields.json`, `PT/fields.test.ts`, `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/speaker-check.ts`, `PT/speaker*.test.ts`, `PT/unheard.json`, `PT/faults.ts`
- `PT/cases/raising.json`, `PT/cases/judgments.test.ts`, `PT/cases/fields.test.ts`, `PT/cases/attacks.json`, `PT/cases/attacks.ts`, `PT/cases/attacks.test.ts`
- `docs/HUMAN_TODO.md`

## Do not change

- `wire.ts`, `registry.ts`, `account-of.ts` of the wire: the contract stays byte for byte, `subscribeLeads` keeps its type.
- Any existing case of `raising.json`, `fields.json` and `attacks.json`; the rows of `errors.json`.

## Interfaces

```ts
// src/page-fields.ts, exported from src/index.ts
/** Which notices of a Page our app gets, as one answer of Meta says it. */
export type MetaPageFields = { identityId: string; appId: string; /** ctx.now of the reading. */ at: string } & (
  | { known: true; fields: readonly string[] }
  | { known: false; why: 'own_entry_says_none' | 'further_page' | 'entry_without_id' | 'page_entry_says_none' }
);
/** The input subscribeLeads needs beside its type: without `seen` it throws. */
export interface MetaSubscribeInput { identityId: string; seen: MetaPageFields }
export const metaLeadSubscription: {
  readPageFields: WireOperation<{ identityId: string; appId: string }, MetaPageFields>;   // 'read'
  removeLeadField: WireOperation<MetaSubscribeInput, { ok: true }>;                       // 'change'
};
/** What to do with a reading. Pure; the caller asks it before it builds anything. */
export function leadFieldStep(seen: MetaPageFields, wish: 'on' | 'off'): 'send' | 'nothing' | 'only_ours_left' | 'unclear';
// src/constants.ts
export const PAGE_TOKEN_EXTRAS = ['readPageFields', 'removeLeadField'] as const;
// src/account-counter.ts; metaAds in dsa.ts gets it as its fourth member
export interface MetaAccountCounter { /** What Meta counts as spent, rounded down. */ counterMinor: number; /** null: no limit stands there. */ limitMinor: number | null }
readAccountCounter: WireOperation<Record<string, never>, MetaAccountCounter>;                // 'read'
```

## Settled

- **The reading, judged from the top; the first row that fits counts:**

  | The answer holds | It says |
  | --- | --- |
  | an entry with **our app's id** that names its fields, an empty list too (several such entries: all together) | known: these fields, whatever else stands there |
  | an entry with our app's id that does not name them | unclear, `own_entry_says_none` |
  | none of ours, and `paging.next` | unclear, `further_page` (cursors alone are no further page) |
  | none of ours, and an entry without a readable id | unclear, `entry_without_id` |
  | entries with **the Page's own id** that all name at least one field | known: the fields of all of them |
  | such an entry that names none or does not say | unclear, `page_entry_says_none` |
  | nothing, or other apps only, also when these do not name theirs | known: `[]` |

  Meta contradicts itself: its reference calls the entries "Application nodes", the only sample of its guide has the id of the **Page** and no fields. That sample is therefore unclear, never "none". A list with something that is no word (`^[a-z][a-z0-9_]*$`) in it does not name its fields. An answer without a list `data` is `unreadable`, as everywhere in the wire.
  A lead Page is always a Facebook Page and has no parent, so the twin's "parent" has no part here; the comment says so.
- **The request:** `GET /<page>/subscribed_apps?limit=100` with the Page's token, without `fields`: no page shows one here, and `subscribed_fields` is "added to each node". Our app's id and the Page's id are inputs, never constants.
- **The write, and why a wrong one cannot be built.** `subscribeLeads` is typed by the contract with `{ identityId }` alone. Its `build` now also reads `seen` and **throws a `TypeError`** (fixed text, no id in it) when it is missing, unclear, of another Page, from the future or older than 60 seconds against `ctx.now`, or holds something that is no field. So a caller who knows only the contract sends nothing.
  Sent is what was read, in its order, and `leadgen` once: never fewer. One field goes out as the text `leadgen`, as today; several in the form a page of Meta shows for several (look for it: text with commas or a JSON list; the reference types `array<enum>`), `confirmed` accordingly.
- **Removing takes `leadgen` alone**, by the same reading: a POST with the rest. **When nothing else is left, nothing is sent** (`only_ours_left`): the field is required in the POST, no page shows an empty list, and Meta's DELETE has no parameter: it "dissociates an Application from a Page", with everything another part of ours may have added a second ago, and wants the app's own token, which we do not hold. So `leadgen` stays;
  such a notice carries ids only and TADI's route drops one of a Page nobody reads. `removeLeadField` throws in that case, and no DELETE exists in the wire: a test over the sources says so.
- `leadFieldStep`: `on` with `leadgen` there already, `off` without it: `nothing`.
- **Two parts of our product at the same moment** can still lose a field. Ruled by the chain session (25 December 2026): one helper in the server, one lock for each Page id whatever the tenant, built by TADI in a neutral place, taken over by the posts and the inbox at their next track. Nothing of it is built here, and it gets no line in `docs/HUMAN_TODO.md`. The report says, under `Not confirmed:`: "Until every part takes the lock for
  each Page, a lost `leadgen` is repaired by our daily reading, and polling brings the leads meanwhile."
- **`readAccountCounter`:** `GET /act_<id>?fields=account_id,currency,spend_cap,amount_spent`. Another `account_id` than `ctx.accountId` is `unreadable`; a `currency` that is not `ctx.currency`, or one we do not know or Meta does not list, is `invalid` `bad_currency` (`unlessWrongCurrency`); without `amount_spent` it is an error, never 0. **Both amounts are rounded down** where Meta counts finer than we do (PKR: 10,040 hundredths are 100 rupees):
  a count that is too low takes more off the next limit, one that is too high would let a rest of up to 0.99 out. `getAccount` rounds what was spent up and stays as it is. The note repeats: the unit of `amount_spent` stands on no page, and it can start anew.
- **The comment** at the head of `page-fields.ts` names the twin: "The same rule stands in `packages/posts` (its report `autobuild/archive/TPO9/reports/TPO9S11.review.md`); a change here is a change there."
- **Who follows in this step:** `PAGE_OPERATIONS` in `P/pages.ts` holds `PAGE_TOKEN_EXTRAS` too (six names); `fields.json` null for both; `raising.json` `read` and `setup`; `attacks.json` for both, under both kinds of sign-in: `foreign_page`, `id_left_out`, `wrong_page_token`, `no_page_token`; 
  for `readAccountCounter`: `fields.json` its four fields, `raising.json` `read`, `attacks.json` the three `account_in_*` under both kinds of sign-in, the speaker told from `getAccount` by `fields`; 9 extras, 40 operations, `KAD14 meta extras: 9 of 9`, and `31 of 31` stays, because the fixtures of `subscribeLeads` get `seen` in their input.
  The speaker hears `readPageFields` and answers it in all seven forms of the table; it hears `subscribeLeads` and `removeLeadField` with **every** field sent (`seen` stands in `unheard.json` with its reason, the fields in `HEARD_AS`), refuses a write without a field, and wants the Page's token for all three.
- **Existing tests that change, and only these:** `leads.test.ts` "a subscription without success is unknown" and `entry.test.ts` "they act on the Page and name the same two secrets" hand over `seen`; the counts and lists of the extras; `subscribeLeads/*.json` (input; `build.json` with `seen.fields` `[]` keeps its body). The note of `subscribeLeads` says the new rule. The report names each.
- **TADF2-11** goes into `docs/HUMAN_TODO.md` directly after TADF2-10, word for word:

  > - **TADF2-11** **On a live Page: whose id does Meta show, and does a second subscription replace the first?** With the live check of Meta (`node tools/ads/live-meta.mjs --only subscribe_right --only subscribe_repeat --page <a Page of our own company>`): (1) does an entry of the list of subscribed apps carry the id of our app or that of the Page, and does it name the fields; (2) after a second subscription with other fields, are the first ones gone. Meta's pages contradict each other on the first and say nothing on the second. Until it is settled we send every field we read together with ours, and nothing when the answer is unclear; then the bell for new leads stays off and leads arrive within 5 minutes. If (1) is the id of the Page without fields, tell the chain session: the rule has to change here and in the posts (track TPO10). Usual time: 20 min.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04h.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04h <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Tests changed:`, `Not confirmed:`, `Provides:`
- `page-fields.test.ts`, from fixtures: other fields are kept (inbox, posts); Meta's own sample is unclear and builds nothing; our app absent beside others; our own empty list; a further page, and one with cursors alone; an entry without an id; ours without fields; two entries of the Page; 1,000 generated answers: a `known` answer never lacks a field that stood in an entry with our app's id, or with the Page's when ours is absent
- `account-counter.test.ts`: without a limit (absent, `"0"`), with one, PKR with a rest, TWD, BHD, another account, another currency, no `amount_spent`, 5,000 broken answers
- a write without `seen`, with an unclear one, with another Page's, at 60,000 and 60,001 ms, from the future: throws; removing with and without others; no DELETE and no other way to `subscribed_apps` in the sources of the wire
- **the planted fault `write_without_read`** (a copy of the wire that posts `leadgen` alone) is found by `checkSpeaker` and by the test of the wire
- `W`, `T`, both lines of KAD14, and `node autobuild/steps/tadf2-checks.mjs tests` with `packages/ads-wire-meta/test/page-fields.test.ts`, `account-counter.test.ts`, `leads.test.ts` and `entry.test.ts` there, and `PT/pages.test.ts`, `PT/speaker.test.ts`, `PT/speaker-faults.test.ts`, `PT/cases/attacks.test.ts` (full paths)
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04h` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Who reads and writes, when, and the need (TADI, TADF2S06, TADF2S08). The files of `packages/posts` and of the inbox.

## Review

By an agent that did not see the work: find an answer of Meta after which a field another part of our product had is no longer sent, an ordinary Page that stays unclear for no reason, and an answer after which more counts as spent than Meta said, or a missing number as 0.
