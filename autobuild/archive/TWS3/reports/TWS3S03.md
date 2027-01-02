STATUS: DONE

Every page of a site with `sites.tracking` on holds the question, hidden, with a footer link to `/_s/c`. `/_s/c` is made from the same form by `renderConsentPage`. With `visits` null the bytes of every example and showcase page are the same as before.

NOT FROM BLOCKS: the question and /_s/c: a public page of a customer's website, drawn by @erp/site, which keeps its own part system (design 60, "Not in this part")

## Done when

1. **Tests.** `pnpm test packages/site packages/server/test/sites/keep.test.ts packages/server/test/sites/app.test.ts packages/server/test/sites/preview-pages.test.ts` (with `tools/kpi/test/sites.test.ts` added): `Test Files 47 passed (47)`, `Tests 1666 passed (1666)`.
   - **The same bytes with `visits` null:** the SHA-256 of 288 pages (every page and language of the three example sites and of the showcase in its three designs, public and preview) was written down before the first edit and compared with the final code: identical (`cmp`; both lists have the hash `13c806cd...500b`). This was a comparison by hand, see Deviations 1. The lasting test, in consent.test.tsx, takes the question, the link and the privacy paragraphs out of the page with `visits: 'on'` and gets the page without them, byte for byte.
   - With it on, in consent.test.tsx: hidden; in `sv`, `en`, `ar` and `sv-FI`; right to left; English marked in `fa`; the same bytes twice. app.test.ts asks the site app with and without cookies and `Sec-GPC` and gets the same answer, and a preview has none of it. text.test.ts holds the catalogs to the same keys.
   - keep.test.ts: off, on, `presentation`, `pages` and off again are five pages, each kept beside the others; two sites with the same site and version id do not share one.
   - 60 hostile documents change no word of the question, and 30 change nothing in the main part of `/_s/c`.
2. **Script and readings.** `pnpm build:site-script`: ok, and the script is still 461 bytes. `KWS_STEP=TWS3S03 node tools/kpi/sites.mjs --only KWS1,KWS2 --gate`: exit 0.
   - KWS1, every page with the question: 100 points, largest content 1.65 s, the heaviest page 8,264 bytes, of them script 461.
   - KWS2: 0 violations on 150 pages. The question was shown on 19 of them (six showcases, seven example front pages, six pages `/_s/c`), in `en`, `sv` and `ar`, at 390 and 1,280 px, "Choose" closed and open. The reading also stops when the three buttons differ in size or line.
   - Of what axe could not decide, most is `hidden-content` (3,684) and `color-contrast` (931, mainly text that lies behind the shown question).
3. **Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.

Also run on the final code, because the change can reach them: `pnpm test packages/site packages/server/test/sites packages/server/test/isolation/sites.test.ts tools/kpi/test apps/site`: `Test Files 140 passed (140)`, `Tests 3815 passed (3815)`.

Looked at in Chromium with a script that was not kept, on the front pages of the example sites:
- At 320 x 568, 390 x 844, 640 x 400 (1,280 x 800 at 200 %) and 1,280 x 800 all three buttons are in view without scrolling inside the question, in all three languages.
- At 150 px (320 px at 200 % and narrower) they stand below each other and all three need scrolling.
- Nothing runs out of the page sideways.
- Going through the page with Tab at 320, 390 and 1,280 px, nothing that had the focus lay wholly under the question.

Not run: `pnpm verify` and the lists under "After the review", as the brief says. Not tried: Firefox, Safari and a real screen reader.

## For S05 and S08

- `renderConsentPage({ doc, language, base, answer, today, signal, said?, asks? })` is in `render/page.tsx`, the rest in `render/consent.tsx`. It works out with `standing` whether the answer still holds. When the visitor's row is gone, the caller passes `answer: null` or the refusal.
- `asks` takes what the door's `Confirm` holds, with `why: 'confirm'` (one button, the same words again) or `'again'` (other words: the whole question with the new ticket). `said` is `saved` or `later`.
- `visitsOf(site)` in sites/pages.ts gives `base.visits`, the fourth argument of `siteBase`.
- The script finds `section[data-module="visits"]`, `#visits-title` (`tabindex="-1"`), `#visits-link`, and the sentences `[data-say="signal|saving|saved|later"]`; the last three are in a `role="status"`.

## The texts, for the owner

| Key | English | Swedish |
| --- | --- | --- |
| `frame.visits` | Cookie choices | Cookieval |
| `legal.visits.ads` | If you also allow advertising, we keep the full address at which you arrived, which can say which advertisement you clicked. If your visit leads to something, such as an enquiry or a purchase, we can tell the platform whose advertisement you clicked. We give this data to nobody else. | Om du också tillåter annonsering sparar vi hela adressen du kom in på, och den kan visa vilken annons du klickade på. Om ditt besök leder till något, till exempel en förfrågan eller ett köp, kan vi berätta det för plattformen vars annons du klickade på. Vi lämnar inte uppgifterna till någon annan. |
| `legal.visits.back` | You can change or take back your answer at any time under “Cookie choices” at the foot of the page. If you refuse, we delete your visits and keep only your answers, as proof. What we did before you took your consent back remains lawful. | Du kan när som helst ändra eller ta tillbaka ditt svar under ”Cookieval” längst ned på sidan. Om du avböjer raderar vi dina besök och sparar bara dina svar, som bevis. Det vi gjorde innan du tog tillbaka ditt samtycke är fortfarande lagligt. |
| `legal.visits.cookies` | We use two cookies. __Host-vs_c holds your answer and lasts 365 days, or 400 days if you refused. __Host-vs_v holds a random number by which this website recognises your browser. It is only set when your visits are kept, and lasts 365 days. | Vi använder två cookies. __Host-vs_c innehåller ditt svar och finns kvar i 365 dagar, eller i 400 dagar om du avböjde. __Host-vs_v innehåller ett slumptal som gör att webbplatsen känner igen din webbläsare. Den sätts bara när dina besök sparas och finns kvar i 365 dagar. |
| `legal.visits.time` | A single page view is kept for at most 25 hours. The visit that is made of it is kept for 90 days, or for 400 days if it led to something, such as an enquiry or a purchase. The random number is kept for at most 400 days. Your answer is kept for 25 months, as proof. After that only totals are left, in which nobody can be recognised. | En enskild sidvisning sparas i högst 25 timmar. Besöket som den blir en del av sparas i 90 dagar, eller i 400 dagar om det ledde till något, till exempel en förfrågan eller ett köp. Slumptalet sparas i högst 400 dagar. Ditt svar sparas i 25 månader, som bevis. Därefter finns bara summor kvar, där ingen kan kännas igen. |
| `legal.visits.unasked` | In some countries the law does not require us to ask. There we do not ask, and statistics and advertising are on until you refuse, which you can do under “Cookie choices” at the foot of the page. If your browser asks websites not to track you (Global Privacy Control), we keep nothing in any country, unless you allow it for this website yourself. | I vissa länder kräver lagen inte att vi frågar. Där frågar vi inte, och statistik och annonsering är på tills du avböjer, vilket du kan göra under ”Cookieval” längst ned på sidan. Om din webbläsare ber webbplatser att inte spåra dig (Global Privacy Control) sparar vi ingenting i något land, om du inte själv tillåter det för den här webbplatsen. |
| `legal.visits.what` | If you allow statistics, we keep which pages you open, in which version and when, which parts of them you see, how far you read, which links you follow, which forms you begin and send, where you came from, and your country. If you then contact us, book or buy, we can see which visit it came from. What you type is never part of a visit. We use this to see how the website is used and to improve it. We do so with your consent (GDPR, article 6(1)(a)). | Om du tillåter statistik sparar vi vilka sidor du öppnar, i vilken version och när, vilka delar av dem du ser, hur långt du läser, vilka länkar du följer, vilka formulär du påbörjar och skickar, varifrån du kom och ditt land. Om du sedan kontaktar oss, bokar eller köper något kan vi se vilket besök det kom från. Det du skriver ingår aldrig i ett besök. Vi använder uppgifterna för att se hur webbplatsen används och för att förbättra den. Det gör vi med ditt samtycke (GDPR, artikel 6.1 a). |
| `visits.accept` | Accept | Godkänn |
| `visits.ads` | Advertising, only together with statistics: we also keep which advertisement you came from, and can tell its platform what your visit led to. | Annonsering, bara tillsammans med statistik: vi sparar också vilken annons du kom från och kan berätta för dess plattform vad besöket ledde till. |
| `visits.again` | Another answer was already sent with this form, so this one is not saved yet. Please look at your choice and send it again. | Ett annat svar har redan skickats med det här formuläret, så det här är inte sparat ännu. Titta på ditt val och skicka det igen. |
| `visits.boxAds` | Advertising (only together with statistics) | Annonsering (bara tillsammans med statistik) |
| `visits.boxStats` | Statistics and improvement | Statistik och förbättring |
| `visits.change` | You can change your answer at any time under “Cookie choices” at the foot of the page. | Du kan alltid ändra ditt svar under ”Cookieval” längst ned på sidan. |
| `visits.choose` | Choose | Välj |
| `visits.closed` | This website takes nothing new at the moment, so no new visits are kept. You can still refuse, and what is kept of your visits is then deleted. | Webbplatsen tar inte emot något nytt just nu, så inga nya besök sparas. Du kan ändå avböja, och då raderas det som är sparat om dina besök. |
| `visits.confirm` | Your answer is: {answer}. Please confirm it, so that we know that a person sent it. | Ditt svar är: {answer}. Bekräfta det, så att vi vet att en människa har skickat det. |
| `visits.confirmed` | Yes, send my answer | Ja, skicka mitt svar |
| `visits.later` | Your answer could not be saved. Please try again later. | Ditt svar kunde inte sparas. Försök igen senare. |
| `visits.more` | More about privacy | Mer om integritet |
| `visits.nowAll` | You allow statistics and advertising. | Du tillåter statistik och annonsering. |
| `visits.nowNone` | You have refused, so your visits are not kept. | Du har avböjt, så dina besök sparas inte. |
| `visits.nowOpen` | You have not answered yet, so your visits are not kept. | Du har inte svarat ännu, så dina besök sparas inte. |
| `visits.nowOver` | This is allowed for this website, although your browser asks not to be tracked. | Det är tillåtet för den här webbplatsen, trots att din webbläsare ber om att inte bli spårad. |
| `visits.nowStats` | You allow statistics, but not advertising. | Du tillåter statistik, men inte annonsering. |
| `visits.nowUnasked` | You were not asked, because the law does not require it where you were. Your visits are kept until you refuse. | Du blev inte tillfrågad, eftersom lagen inte kräver det där du befann dig. Dina besök sparas tills du avböjer. |
| `visits.other` | Give another answer | Ge ett annat svar |
| `visits.refuse` | Refuse | Avböj |
| `visits.save` | Save my choice | Spara mitt val |
| `visits.saved` | Your answer is saved. | Ditt svar är sparat. |
| `visits.saving` | Saving your answer … | Sparar ditt svar … |
| `visits.signal` | Your browser asks websites not to track you, so nothing is kept. You can still allow it for this website here. | Din webbläsare ber webbplatser att inte spåra dig, så ingenting sparas. Du kan ändå tillåta det för den här webbplatsen här. |
| `visits.stats` | Statistics and improvement: we keep which pages you open, what you do there and where you came from, never what you type. | Statistik och förbättring: vi sparar vilka sidor du öppnar, vad du gör där och varifrån du kom, aldrig det du skriver. |
| `visits.time` | We keep visits for 90 days, or 400 days if they led to something. | Vi sparar besök i 90 dagar, eller 400 dagar om de ledde till något. |
| `visits.title` | May we see how this website is used? | Får vi se hur webbplatsen används? |

## Used:

- `CatalogText`, `siteText`, the class `action`, `on-surface` and the variables of the site's style sheet; `standing` of words.ts; `siteOf` and `Frame` for the page `/_s/c`; `siteMode`; `hostileSite` and `intrusions` for the hostile documents.
- Nothing was searched outside: no generic piece turned up.

## Deviations:

1. **No list of hashes is committed.** It would turn red with every change another track makes to a part. The comparison was made once, and the lasting test is the one named above.
2. **The style sheet does change without the feature.** Its rules for the question are in the one sheet of every site, so the sheet's hash, and with it the address in a live page's `<link>`, changes with this release, as with any release that touches a part's style. Serving a second sheet would mean changing the style's route, which is not in "Owns".
3. **The question is two forms, not one**: "Accept" and "Refuse" in one, the boxes with "Save my choice" in the other. In one form the Enter key in a box would press "Accept". Both have the same address and hidden fields, so S08 has to listen to both.
4. **The refusal alone where `visits` is not `on`** (the mode `pages`, the feature off): the server refuses every yes there, so the page says so and offers only "Refuse". The sentence for `site_presentation_only` is `visits.closed`.
5. **The footer link says the language**: `/_s/c`, and `/_s/c?language=en` in every language but the site's first. S05 wants "the language of the link that led here". `test/support/read-page.ts` allows exactly this address.
6. **The question is `sticky`, not `fixed`**: it lies over the lower edge while the page is read and stands above the footer at its end, so it never covers the footer. On a page shorter than the window it stands above the footer and pushes it down when it is shown.
7. **The privacy text says more than the brief's list**, because the spec keeps more: the version, the time, where the visitor came from, the country, that an enquiry or a purchase can be tied to its visit, the random number (400 days) and the totals that stay.
8. Outside "Owns": `tools/kpi/test/sites.test.ts` (the new member of `SiteBase`, one case for KWS2); `test/parts/page-with.ts`, `test/render/read.ts` and `test/support/read-page.ts` of packages/site.

## Skipped:

None. No live check belongs to this step.

## For the chain session:

- **S08:** once the module `visits` is in the script, it asks `GET /_s/where` on the pages of KWS1 and KWS2. Their server (`tools/kpi/sites/lib.mjs`) answers 404, and KWS2 takes a 404 for a broken page. S08 has to let it answer `{ "do": "nothing" }`, and lib.mjs is not in its "Owns".
- **S05:** read `language` from the query of `/_s/c`, check it against the document and keep it in the 303. `renderConsentPage` throws a `RangeError` for one the site does not list. As `makePage` does, pass the document with only the sections that are switched on.
- **The privacy text promises** what later steps build: the times (S05, S11), the deletion after a refusal (S06), nothing kept with the signal (S08), and that only the platform whose advertisement was clicked is told (the advertising track). A step that changes one of these changes `legal.visits.*` in the three catalogs.
- The Arabic texts were written here and read by nobody who speaks the language.
- `autobuild/state.json` was changed before this step began and was not touched.
