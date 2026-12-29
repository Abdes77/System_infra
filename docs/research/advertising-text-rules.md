# What the advertising platforms say about ad text

Read on 22 December 2026 (steps TADWS02 and later of track TADW). This file shows where every rule
of `packages/ads-text/src/rules/` comes from, so that a person can check it again in a year: open the
page, find the quote, compare the number. The numbers themselves stand in the rule files only.

How a page was opened is part of the record, because several sites answer one way and not another:

- **curl**: the page answers a plain request.
- **WebFetch**: `curl` is refused or gets an empty page; the page reader of the build tool opens it.
- **browser**: the page is filled in by script; it was opened in a headless browser, not signed in.

`confirmed` in a rule file means: the page in `source` states the number of characters and the largest
number of lines. A smallest number of 1 that no page asks for is ours, and the row says so.

## Length rules

"Design" is the table of `docs/design/part-41.md` 14.7. An empty last column means that it agrees.

### Google (`length.google.json`)

Every Google rule counts `double_width`: "each character in double-width languages like Korean,
Japanese, or Chinese counts as two" (https://support.google.com/google-ads/answer/1704389, curl); the
same sentence is on the pages of responsive search ads and of Performance Max. The page of Demand Gen
is silent about it, so the general rule is used there.

| Rule | What the page says | Page | Read | Confirmed | Design said |
| --- | --- | --- | --- | --- | --- |
| `google.search.headlines` 3–15 × 30 | "support up to 30 characters"; "a minimum of 3 headlines, but you can enter up to 15" | https://support.google.com/google-ads/answer/7684791 (curl) | 2026-12-22 | yes | |
| `google.search.descriptions` 2–4 × 90 | "up to 90 characters each"; "a minimum of 2 descriptions, but you can enter up to 4" | the same | 2026-12-22 | yes | |
| `google.search.paths` 0–2 × 15 | "Path (2)", "15 characters each" | https://support.google.com/google-ads/answer/1704389 (curl) | 2026-12-22 | yes | |
| `google.search.business_name` 1 × 25 | Business name: "25 characters", "1 name", required | https://support.google.com/google-ads/answer/17092074 (curl) | 2026-12-22 | yes | |
| `google.performance_max.headlines` 3–15 × 30 | HEADLINE: "30 characters", min 3, max 15 | https://developers.google.com/google-ads/api/performance-max/asset-requirements (curl) | 2026-12-22 | yes | |
| `google.performance_max.headlines.short` at least 1 × 15 | "include at least one with 15 characters or less" | https://support.google.com/google-ads/answer/17091269 (curl) | 2026-12-22 | yes | no such rule |
| `google.performance_max.long_headlines` 1–5 × 90 | LONG_HEADLINE: "90 characters", min 1, max 5 | asset-requirements, as above | 2026-12-22 | yes | |
| `google.performance_max.descriptions` 2–5 × 90 | DESCRIPTION: "90 characters", min 2, max 5 | asset-requirements, as above | 2026-12-22 | yes | |
| `google.performance_max.descriptions.short` at least 1 × 60 | SHORT_DESCRIPTION_REQUIRED: "missing a DESCRIPTION asset of 60 characters or less" | https://developers.google.com/google-ads/api/performance-max/common-errors (curl) | 2026-12-22 | yes | |
| `google.performance_max.paths` 0–2 × 15 | Display URL path: "15 characters maximum each", maximum 2, not required | https://support.google.com/google-ads/answer/17091269 (curl) | 2026-12-22 | yes | |
| `google.performance_max.business_name` 1 × 25 | BUSINESS_NAME: "25 characters", min 1, max 1 | asset-requirements, as above | 2026-12-22 | yes | |
| `google.demand_gen.headlines` 1–5 × 40 | "40 characters", "1-5 headlines" | https://support.google.com/google-ads/answer/17091672 (curl) | 2026-12-22 | yes | |
| `google.demand_gen.headlines.short` at least 1 × 30 | "At least one headline must be 30 characters or fewer" | the same | 2026-12-22 | yes | no such rule |
| `google.demand_gen.descriptions` 1–5 × 90 | "90 characters", "1-5 descriptions" | the same | 2026-12-22 | yes | |
| `google.demand_gen.business_name` 1 × 25 | "25 characters", "1 name" | the same | 2026-12-22 | yes | |

- Google's own pages differ on the smallest number for responsive search ads: the specs page 17092074
  says "1-15 headlines" and "1-4 descriptions", the page 7684791 and the API guide say 3 and 2. The
  stricter pair is used.
- The two short headline rules are not refusals of the API. The 60 character description is one. The
  reason Google gives for the 30 characters: otherwise the ad has the strength "Incomplete" and may not
  serve on Display.

### Microsoft (`length.microsoft.json`)

Counts `double_width`: "Double-width characters include Korean, Japanese and Chinese languages
characters as well as Emojis."

| Rule | What the page says | Page | Read | Confirmed | Design said |
| --- | --- | --- | --- | --- | --- |
| `microsoft.search.headlines` 3–15 × 30 | "between 3-15 headlines"; "no more than 30 final characters" | https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivesearchad (curl) | 2026-12-22 | yes | |
| `microsoft.search.descriptions` 2–4 × 90 | "between 2-4 descriptions"; "no more than 90 final characters" | the same | 2026-12-22 | yes | |
| `microsoft.search.paths` 0–2 × 15 | Path1 and Path2, both optional: "No more than 15 final (not dynamic text) characters" (7 when double-width) | the same | 2026-12-22 | yes | |
| `microsoft.search.business_name` 1 × 25 | "The business name. Maximum length is 25 characters." | https://learn.microsoft.com/en-us/advertising/campaign-management-service/logoadextension (curl) | 2026-12-22 | yes | |

- A responsive search ad of Microsoft has no business name of its own. The name comes from the logo ad
  extension, where it is required; that page does not say how it counts wide characters.
- The same page: a path holds no "/" and no line break, Path2 only with Path1, and the domain with both
  paths is at most 67 characters (33 when double-width). No length rule can say this; the code that
  sends the ad must.
- "A combined total of at least 3 words is required in your title and descriptive text"
  (https://help.ads.microsoft.com/#apex/ads/en/ext60209, browser).

### Meta (`length.meta.json`)

Counts `characters`: no page speaks of a double width.

| Rule | What the page says | Page | Read | Confirmed | Design said |
| --- | --- | --- | --- | --- | --- |
| `meta.feed.headlines` 1–5 × 255, advised 27 | "Title and description text: maximum length of 255 characters."; "Total number of titles: <= 5."; advised: "Headline: 27 characters" | https://developers.facebook.com/docs/marketing-api/ad-creative/asset-feed-spec/options (browser, WebFetch); advised: https://www.facebook.com/business/ads-guide/update/image/facebook-feed/traffic (browser, WebFetch) | 2026-12-22 | yes | advised 40 |
| `meta.feed.descriptions` 0–5 × 255, advised 25 | the same sentence; "Total number of descriptions: <= 5."; advised: "Link description: 25 characters" | the same; advised: https://www.facebook.com/business/help/1114358518575630 (browser) | 2026-12-22 | yes | advised 30 |
| `meta.feed.primary_texts` 1–5 × 1,024, advised 150 | "Body text: maximum length of 1024 characters."; "Total number of bodies: <= 5."; advised: "Primary Text: 50-150 characters" | as for headlines | 2026-12-22 | yes | 2,200, advised 125 |
| `meta.feed.business_name` 1 × 75 | nothing: the guidelines for Page names give no number | https://www.facebook.com/help/519912414718764 (browser, WebFetch) | 2026-12-22 | **no** | |

- The page calls bodies, titles and descriptions optional. The smallest number of 1 for headlines and
  primary texts is ours: an ad without them is not worth its money.
- Meta's page about ads in several languages gives other figures for the same fields: "255 characters
  for title, 4096 characters for body, and 10000 characters for description"
  (https://developers.facebook.com/documentation/ads-commerce/marketing-api/multi-language-ads,
  WebFetch). The smaller figures of the general page are used. No page of Meta was found that says 2,200.
- The Ads Guide for one image gives no advice for the description. The 25 comes from the page about
  carousel ads, which also says "Text: 125 characters" and "Headline: 40 characters". Going past an
  advised length is only a warning.
- `curl` gets status 400 or an empty page from most of Meta's sites; it depends on the day.

### TikTok (`length.tiktok.json`)

Counts `double_width`: "Each word in Chinese or Japanese counts as two characters", and the display name
is "1-40 English characters, or 1-20 Chinese/Japanese/Korean characters".

| Rule | What the page says | Page | Read | Confirmed | Design said |
| --- | --- | --- | --- | --- | --- |
| `tiktok.feed.primary_texts` 1–5 × 100 | "Length limit for each ad text: 100 characters long and cannot contain emoji."; "Size limit: 5." | https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=1739953377508354 ("Create ads"; curl) | 2026-12-22 | yes | |
| `tiktok.feed.business_name` 1 × 40 | `display_name`: "length limit: 1-40 English characters" | the same | 2026-12-22 | yes | |

- These addresses give the text of the pages behind
  `https://business-api.tiktok.com/portal/docs?id=<doc_id>`, which only a browser can show.
- In "Create ads" the list of up to 5 texts is for Search Ads campaigns; other manual ads take one. The
  page for Smart+ ads (`doc_id=1843317390059522`, curl) has "Max size: 5" for its `ad_text_list` and
  states no length for a text, so the 100 of "Create ads" is used for both.
- The name of an identity may be longer: "The maximum length is 100 characters"
  (`doc_id=1740654203526146`, curl). The 40 of the ad is the stricter one.

### LinkedIn (`length.linkedin.json`)

Counts `characters`: "including spaces, emojis, and punctuation".

| Rule | What the page says | Page | Read | Confirmed | Design said |
| --- | --- | --- | --- | --- | --- |
| `linkedin.feed.headlines` 1 × 200, advised 70 | "Use up to 70 characters to avoid truncation (200 character maximum)" | https://www.linkedin.com/help/lms/answer/a426534 (curl) | 2026-12-22 | yes | |
| `linkedin.feed.descriptions` 0–1 × 300, advised 100 | "Use 100 characters to avoid truncation (300 character maximum)" | the same | 2026-12-22 | yes | |
| `linkedin.feed.primary_texts` 1 × 3,000, advised 150 | "Use up to 150 characters [...] (3,000 character maximum). You can use up to 10 emojis." | the same | 2026-12-22 | yes | |
| `linkedin.feed.business_name` 1 × 100 | "There is a 100-character limit on the company name." | https://www.linkedin.com/help/linkedin/answer/a566295 (curl) | 2026-12-22 | yes | 25 |

- An ad in the feed shows the name of the LinkedIn Page, and that name may have 100 characters. The 25 of
  the design is the "Company name: Use up to 25 characters" of follower and spotlight ads
  (https://www.linkedin.com/help/lms/answer/a420350 and `a425222`, curl), which are not feed ads.
- The page describes one ad with one text of each kind; it does not say that a text must be there. The
  smallest number of 1 for the headline and the introductory text is ours.

### Amazon

No length rule: `lengthRules('amazon', …)` is empty, and no ad text for Amazon is written yet.

## Pages for the later rule groups

For steps TADWS05 to TADWS07. All pages were opened on 22 December 2026 as noted. First the pages, each
with a short name; then, for every code, the pages to cite.

### Google

| Name | Page | Says |
| --- | --- | --- |
| G-punct | https://support.google.com/adspolicy/answer/14847994 (curl) | Not allowed: punctuation repeated ("flowers!!"), "f1owers" and "fl@wers", bullets and asterisks as decoration, emoji, single-byte katakana. Nothing about one single exclamation mark |
| G-caps | https://support.google.com/adspolicy/answer/14848295 (curl) | Not allowed: "FLOWERS", "FlOwErS", "F.L.O.W.E.R.S"; abbreviations such as "ASAP", coupon codes and brand names may be |
| G-phone | https://support.google.com/adspolicy/answer/14848200 (curl) | Not allowed: "Entering a phone number in ad text" |
| G-repeat | https://support.google.com/adspolicy/answer/14848296 (curl) | Not allowed: needless repetition of names, words or phrases, within an asset or across assets |
| G-style | https://support.google.com/adspolicy/answer/14848297 (curl) | Not allowed: wrong spelling, text cut off, vague offers, "click here" |
| G-name | https://support.google.com/adspolicy/answer/14847993 (curl) | The business name is the advertiser's name or domain; no advertising language, no generic name such as "New York Taxi" |
| G-features | https://support.google.com/adspolicy/answer/14847686 (curl) | Not allowed: "Text ads missing a line of text", "Using the URL field as an additional line of text" |
| G-claims | https://support.google.com/adspolicy/answer/15936857 (curl) | Not allowed: an improbable result as the likely one, miracle cures, "Get rich quick", promised returns. Who guarantees results needs a clear refund policy |
| G-misrep | https://support.google.com/adspolicy/answer/15936666 (curl) | Not allowed: misleading statements about "your identity, affiliations, or qualifications", such as "An unlicensed home contractor claiming to be a licensed provider"; implying a tie to or the approval of another organisation or brand without consent |
| G-offers | https://support.google.com/adspolicy/answer/15937063 (curl) | Not allowed: "promoting a price that is inaccurate", a deal that is over, an offer not easily found on the site ("Buy tablets from $40" when none costs $40) |
| G-pricing | https://support.google.com/adspolicy/answer/15938375 (curl) | Not allowed: hiding the full cost or the way of paying, "Failing to disclose interest rates if applicable", a "free" app that costs money, a free trial without its terms |
| G-health | https://support.google.com/adspolicy/answer/176031 (curl) | Healthcare and medicines: what is forbidden and what needs a certificate |
| G-finance | https://support.google.com/adspolicy/answer/2464998 (curl) | Loans need repayment period, highest APR and an example of the total cost on the site; no loans of 36% APR and above in the US |
| G-derog | https://support.google.com/adspolicy/answer/16489644 (curl) | Not allowed: content that promotes discrimination of a person or group by race, religion, disability, age, sex and the like |
| G-personal | https://support.google.com/adspolicy/answer/143465 (curl) | Housing, jobs and consumer finance are sensitive categories. It limits who may be targeted; it has no rule on words that say what the reader is |
| G-politics | https://support.google.com/adspolicy/answer/6014595 (curl) | Election ads run in many regions only after verification |
| G-danger | https://support.google.com/adspolicy/answer/6014299 (curl) | Dangerous products: drugs, guns and parts, other weapons, explosives, tobacco |
| G-shock | https://support.google.com/adspolicy/answer/16490051 (curl) | Not allowed: violent, gruesome or profane language, and ads likely "to shock or scare" |
| G-marks | https://support.google.com/adspolicy/answer/6118 (curl) | Ads that infringe trademark rights are not allowed; a reseller may name what it sells |

### Meta

| Name | Page | Says |
| --- | --- | --- |
| M-attributes | https://transparency.meta.com/policies/ad-standards/objectionable-content/privacy-violations-personal-attributes/ (browser, WebFetch) | "ads must not contain content that asserts or implies personal attributes"; "you" is fine without an attribute |
| M-practices | https://transparency.meta.com/policies/ad-standards/deceptive-content/prohibited-commercial-practices/ (browser, WebFetch) | Not allowed: "deceptive pricing, unauthorized endorsements, and guaranteed investment returns" |
| M-fraud | https://transparency.meta.com/policies/community-standards/fraud-scams/ (browser) | Not allowed: loans with approval guaranteed, investments that are "guaranteed or risk-free", unrealistic pay for little effort |
| M-health | https://transparency.meta.com/policies/ad-standards/restricted-goods-services/health-wellness/ (browser, WebFetch) | Not allowed: claims to cure listed diseases; exaggerated or dated promises about health and weight |
| M-finance | https://transparency.meta.com/policies/ad-standards/restricted-goods-services/financial-services/ (WebFetch) | No payday loans and no loans of 90 days or less; "Provide disclosures as required by law" |
| M-discrim | https://transparency.meta.com/policies/ad-standards/unacceptable-content/discriminatory-practices/ (WebFetch) | "Ads must not discriminate or encourage discrimination against people based on personal attributes" |
| M-special | https://www.facebook.com/business/help/298000447747885 (browser) | Housing, employment and financial products must be declared as a Special Ad Category |
| M-politics | https://www.facebook.com/business/help/167836590566506 (browser) | Ads about social issues, elections or politics need an authorisation and a disclaimer |
| M-weapons | https://transparency.meta.com/policies/ad-standards/restricted-goods-services/weapons-ammunitions-explosives/ (browser) | "Ads must not promote the sale or use of weapons, ammunition or explosives" |
| M-drugs | https://transparency.meta.com/policies/ad-standards/restricted-goods-services/drugs-pharmaceuticals/ (browser) | No illicit or recreational drugs or unsafe supplements |
| M-tobacco | https://transparency.meta.com/policies/ad-standards/restricted-goods-services/tobacco-related-products/ (browser) | No tobacco, nicotine or vaping products |
| M-shock | https://transparency.meta.com/policies/ad-standards/objectionable-content/violent-graphic-content/ (WebFetch) | "Ads must not contain shocking, sensational or excessively violent content." |
| M-profanity | https://transparency.meta.com/policies/ad-standards/objectionable-content/profanity/ (browser) | Profane words count even when misspelled or hidden by signs or emoji |
| M-marks | https://transparency.meta.com/policies/ad-standards/intellectual-property-infringement/third-party-infringement/ (browser) | No content that violates the rights of a third party, trademarks included |
| M-brand | https://transparency.meta.com/policies/ad-standards/intellectual-property-infringement/brand-usage/ (browser) | No references to Meta's brands with few exceptions: "limited reference" to "Facebook" or "Instagram" in ad text to make clear where the ad leads; never "FB", never a small first letter |
| M-page-name | https://www.facebook.com/help/519912414718764 (browser, WebFetch) | A Page name has correct capitals, no needless signs, no slogan, no "Facebook" or "Meta". About the name only, not the ad text |

### Microsoft

`about.ads.microsoft.com/…/policies/…` sends every reader to these pages, which are empty without
script; `curl` and WebFetch get nothing.

| Name | Page | Says |
| --- | --- | --- |
| S-general | https://help.ads.microsoft.com/#apex/ads/en/ext60209 (browser) | "One exclamation point or question mark is allowed per sentence"; no "BIG SALE" or "AmAzinG"; no two signs in a row ("$5.95/Mo!!!"); no emoticons, arrows, bullets; one price or % per ad; no pressure such as "supplies are running out" |
| S-extensions | https://help.ads.microsoft.com/#apex/ads/en/ext60206 (browser) | "The use of a phone number in any portions of your ad copy, is disallowed." It stands in the folded part "Phone numbers and ad call extensions", in a note for the United States, Canada, the United Kingdom, Hong Kong and Taiwan |
| S-codes | https://learn.microsoft.com/en-us/advertising/guides/editorial-failure-reason-codes (curl) | The reasons of refusal: excessive capitals, repeated punctuation, repetitive words, phone numbers (8155: "which we do not allow"), trademarks |
| S-truth | https://help.ads.microsoft.com/#apex/ads/en/60357/-1 (browser) | "Advertising must not have unproven claims or endorsements."; no fraudulent free offers; no use of arrests, bankruptcies or deaths; no "Your credit score is…" |
| S-offensive | https://help.ads.microsoft.com/#apex/ads/en/60360/-1 (browser) | Nothing "meant to shock, harm, discriminate or offend"; no scare tactics |
| S-finance | https://help.ads.microsoft.com/#apex/ads/en/60371/-1 (browser) | "Ads must not imply or promise guaranteed success."; no get-rich-quick, no "Services that guarantee financial returns"; Risks, costs and fees must be disclosed where the law asks; terms of a special offer in the ad or by a clear link |
| S-health | https://help.ads.microsoft.com/#apex/ads/en/60379/-1 (browser) | Follow the health advertising law of each market; no false approval by professionals; not "permanent or guaranteed results"; superlatives such as "#1 Doctor Recommended" only with proof |
| S-price | https://help.ads.microsoft.com/#apex/ads/en/60381/-1 (browser) | Prices are true and match the site; "Ads must state when conditions apply." |
| S-politics | https://help.ads.microsoft.com/#apex/ads/en/60380/-1 (browser) | "Microsoft Advertising has prohibited political advertising since 2019." |
| S-weapons | https://help.ads.microsoft.com/#apex/ads/en/60393/-1 (browser) | No products whose main use is violence: guns, ammunition, parts, knives as weapons |
| S-drugs | https://help.ads.microsoft.com/#apex/ads/en/60354/-1 (browser) | No illegal drugs, no marijuana, no CBD, no paraphernalia |
| S-tobacco | https://help.ads.microsoft.com/#apex/ads/en/60363/-1 (browser) | No tobacco, nicotine or vaping products |
| S-marks | https://help.ads.microsoft.com/#apex/ads/en/60211/-1 (browser) | No infringement; fair use by resellers; "Comparative advertising is permitted. Claims must be substantiated." |

### TikTok

`ads.tiktok.com/help/article/…` sends the reader to `ads.tiktok.com/resources/help/article/…`.

| Name | Page | Says |
| --- | --- | --- |
| T-ads | https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=1739953377508354 (curl) | An ad text "cannot contain emoji" |
| T-format | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-ad-format-and-functionality (curl) | Not allowed: wrong spelling, "Excessive or informal use of capitalization, spacing, numbers, symbols, or punctuation" |
| T-claims | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-misleading-and-false-content (curl) | No exaggerated results; no "absolute terms about a product in relation to time, region, or brand"; price and discount match the site |
| T-deceptive | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-deceptive-practices (curl) | No false claims, no unrealistic expectations, no hidden fees |
| T-weight | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-weight-management (curl) | Not allowed: that losing weight is "easy or guaranteed", or works by the product alone |
| T-health | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-healthcare-pharmaceuticals (curl) | Health products by market; claims to cure and medical claims without a licence are refused |
| T-finance | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-financial-services (curl) | No get-rich-quick offers; rates, fees and repayment periods disclosed by market |
| T-hec | https://ads.tiktok.com/resources/help/article/housing-employment-credit-hec-ad-policy (curl) | Housing, employment and credit ads must be declared in the US and Canada |
| T-discrim | https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=1759238111603713 (curl) | No "unlawfully discriminatory or harassing content" in advertising |
| T-politics | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-politics-government-and-elections (curl) | "we do not allow paid political advertising" |
| T-danger | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-dangerous-products-or-services (curl) | No weapons, ammunition, explosives, fireworks |
| T-shock | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-violence-and-dangerous-activities (curl) | Nothing likely to shock or to cause fear, such as "You may be in danger" |
| T-marks | https://ads.tiktok.com/resources/help/article/tiktok-ads-policy-intellectual-property-infringement (curl) | No third-party brands without permission; nothing like "TikTok Bestseller" |

### LinkedIn

| Name | Page | Says |
| --- | --- | --- |
| L-policy | https://www.linkedin.com/legal/ads-policy (curl) | One page for all: "Any claims in your ad must have factual support"; prices easy to find behind the link; no discrimination; political ads prohibited; no tobacco, drugs, weapons; no misleading health claims; financial services restricted; no trademarks of others; do not use "LinkedIn"; no "incorrect spelling, grammar, punctuation, excessive emojis, capitalization"; not hateful, vulgar or violent |
| L-image | https://www.linkedin.com/help/lms/answer/a426534 (curl) | "You can use up to 10 emojis" in the introductory text; long web addresses are shortened, so they are allowed |
| L-video | https://www.linkedin.com/help/lms/answer/a424737 (curl) | May be rejected for "more than four emojis, symbols, or repeated characters" |

### Amazon

The addresses under `advertising.amazon.com/resources/ad-policy/…` for copy and acceptance now lead to the
help centre, which is empty without script.

| Name | Page | Says |
| --- | --- | --- |
| A-guide | https://advertising.amazon.com/library/guides/sponsored-brands-display-ads-moderation (browser, WebFetch) | No "???" or "!!!", no "ALL CAPS", no signs in place of letters; "Superiority claims [...] will be rejected unless they can be substantiated"; no "Save 50%"; no competitor by name; nothing frightening or violent |
| A-claims | https://advertising.amazon.com/help/G6UU66YLSCUYDULQ (browser) | Claims, guarantees included, must be substantiated; no guaranteed weight loss |
| A-price | https://advertising.amazon.com/help/GKP5TCJWVN5W7AFU (browser) | No prices or savings in figures except those Amazon fills in; no "Best/Top price", no "buy now or regret later" |
| A-finance | https://advertising.amazon.com/help/GSMUMHF989KULMEQ (browser) | Not allowed: a guarantee of financial success, get-rich-quick, payday loans; disclosures by law |
| A-health | https://advertising.amazon.com/help/GPSSMTEAA6AEWY3A (browser) | Health claims are accurate and backed by evidence |
| A-housing | https://advertising.amazon.com/help/GYZ3NZ7PXJCZXSPT (browser) | Not allowed: words or images that suggest "preference, exclusion, or discouragement of any group" |
| A-jobs | https://advertising.amazon.com/help/GH44NYF29M6QCYSE (browser) | Pay is precise and verifiable; no discrimination |
| A-politics | https://advertising.amazon.com/help/G8LCCRSMMYE6255Z (browser) | Not allowed: ads that "advocate or demean a political party, candidate, program, ideology" |
| A-weapons | https://advertising.amazon.com/help/GD8U427Z7HJHHJGP (browser) | No firearms, ammunition, explosives or combat weapons |
| A-brand | https://advertising.amazon.com/resources/ad-policy/brand-usage (browser) | Use of the Amazon name needs approval in most cases |

### Public authorities

| Name | Page | Says |
| --- | --- | --- |
| FTC-ads | https://www.ftc.gov/business-guidance/resources/advertising-faqs-guide-small-business (WebFetch; `curl` got 403 or 404) | A company needs a "reasonable basis" before the ad runs; "Offering a money-back guarantee is not a substitute for substantiation."; rules for "free" and "sale"; "Comparative advertising is legal as long as it is truthful." |
| FTC-health | https://www.ftc.gov/business-guidance/resources/health-products-compliance-guidance (WebFetch) | Health benefits need sound scientific proof, in general controlled tests on people |
| FTC-earnings | https://www.ftc.gov/business-guidance/resources/bogus-business-opportunities (WebFetch) | "Insist on seeing proof in writing for earnings claims." Written for buyers |
| HUD-booklet | https://www.hud.gov/sites/documents/fheo_booklet_eng.pdf (curl) | It is a violation to "Make, print, or publish any statement" that "indicates a preference, limitation, or discrimination" by race, color, religion, sex, disability, familial status or national origin |
| HUD-manual | https://www.hud.gov/sites/documents/80241c3-1fheh.pdf (curl) | Section 804(c) with examples; "A Childless Single or Couple" is one that can be charged |
| EEOC | https://www.eeoc.gov/prohibited-employment-policiespractices (curl) | Illegal: a job advertisement that "shows a preference for or discourages someone" by race, color, religion, sex, national origin, age (40 or older), disability or genetic information |
| CFPB-terms | https://www.consumerfinance.gov/rules-policy/regulations/1026/24/ (curl) | Down payment, number of payments, amount of a payment or finance charge in an ad call for the full terms; a rate is stated as "annual percentage rate" |
| CFPB-equal | https://www.consumerfinance.gov/rules-policy/regulations/1002/4/ (curl) | No statement "in advertising or otherwise" that would discourage an applicant on a prohibited basis |

Not opened: the guide on the word "free" (16 CFR part 251). Its page on ftc.gov refuses `curl`, and
ecfr.gov sends the build machine to a block page. FTC-ads covers the point.

### Which pages to cite for each code

"None found" means that no page of that platform was found that says it; a rule for that platform then
carries the nearest page and `confirmed: false`.

Structure (TADWS03):

| Code | Pages |
| --- | --- |
| `too_long`, `too_long_advised`, `too_few`, `too_many` | the length tables above |
| `empty` | Microsoft responsivesearchad: "must contain at least one word"; G-features: a missing line of text. Others none found |
| `not_supported` | none found: our own rule, no platform page is needed |
| `control_character` | Microsoft responsivesearchad: "cannot contain the newline (\n) character"; G-punct: "Invalid or unsupported characters". Others none found |

Style (TADWS05), by the eight checks:

| Code | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon |
| --- | --- | --- | --- | --- | --- | --- |
| `exclamation` | none found for a single mark; repeated: G-punct | none found | S-general (one per sentence) | T-format (excessive) | L-policy (punctuation) | A-guide (repeated) |
| `capitals` | G-caps | none found for ad text; name: M-page-name | S-general, S-codes | T-format | L-policy | A-guide |
| `repeated_punctuation` | G-punct | none found for ad text; name: M-page-name | S-general, S-codes | T-format | L-policy, L-video | A-guide |
| `symbols` | G-punct | none found for ad text; name: M-page-name; hidden profanity: M-profanity | S-general | T-format | L-video | A-guide |
| `phone_in_text` | G-phone | none found | S-extensions, S-codes | none found | none found | none found |
| `url_in_text` | none found; nearest G-features | none found | none found | none found | none found; L-image allows it | none found |
| `emoji` | G-punct | none found | S-general ("Emoticons") | T-ads | L-image (at most 10), L-policy (excessive) | none found |
| `duplicate` | G-repeat | none found | S-codes (repetitive words) | none found | none found | none found |

Claims and forbidden content (TADWS05, TADWS06):

| Code | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon | Authority |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `superlative_unproven` | none found by name; nearest G-claims | none found; nearest M-practices | S-truth, S-health | T-claims | L-policy | A-guide, A-price | FTC-ads |
| `guarantee` | G-claims | M-fraud, M-practices | S-finance, S-health | T-weight | none found by name; nearest L-policy | A-claims | FTC-ads |
| `price_unproven` | G-offers, G-pricing | M-practices | S-price, S-truth, S-general | T-claims | L-policy | A-price, A-guide | FTC-ads |
| `number_unproven` | none found by name; nearest G-claims | none found; nearest M-practices | S-truth | T-claims | L-policy | A-claims | FTC-ads |
| `health_claim` | G-claims, G-health | M-health | S-health, S-truth | T-weight, T-health | L-policy | A-claims, A-health | FTC-health |
| `money_claim` | G-claims | M-fraud, M-practices | S-finance | T-finance | none found by name; nearest L-policy | A-finance, A-jobs | FTC-earnings |
| `personal_attribute` | none found for ad text; nearest G-personal | M-attributes | S-truth (personal situations only) | none found; nearest T-discrim | none found; nearest L-policy | none found; nearest A-finance | none found |
| `discrimination` | G-derog | M-discrim, M-special | S-offensive | T-discrim, T-hec | L-policy | A-housing, A-jobs | HUD-booklet, HUD-manual, EEOC, CFPB-equal |
| `credit_terms_missing` | G-finance (on the site), G-pricing | M-finance | S-finance | T-finance | none found by name; nearest L-policy | A-finance | CFPB-terms |
| `political` | G-politics | M-politics | S-politics | T-politics | L-policy | A-politics | not needed |
| `forbidden_product` | G-danger, G-health | M-weapons, M-drugs, M-tobacco | S-weapons, S-drugs, S-tobacco | T-danger, T-health | L-policy | A-weapons | not needed |
| `platform_name` | none found by name; nearest G-misrep, G-marks | M-brand, M-page-name (name only) | none found by name; nearest S-marks | T-marks | L-policy | A-brand | not needed |
| `shocking` | G-shock | M-shock, M-profanity | S-offensive | T-shock | L-policy | A-guide | not needed |

Facts (TADWS07):

| Code | Google | Meta | Microsoft | TikTok | LinkedIn | Amazon | Authority |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `other_brand` | G-marks, G-misrep | M-marks | S-marks | T-marks | L-policy | A-guide | FTC-ads (comparison is legal when true) |

`price_unproven` and `number_unproven` in figures are also of this step; their pages are in the table above.

## Style rules (`style.json`)

Opened again on 22 December 2026 for TADWS05, in the way the tables above name (curl; Microsoft's page in the
browser, Meta's and Amazon's with WebFetch). `confirmed: true` means that the page asks for what the rule
checks; when it gives no number, the limit is ours and the row says so. The design has no numbers for these.

| Rule | Limit | What the page says | Page | Confirmed |
| --- | --- | --- | --- | --- |
| `style.google.exclamation` | 1 in a line | nothing about a single mark; only "flowers!!" | G-punct | **no** |
| `style.microsoft.exclamation` | 1 in a line | "One exclamation point or question mark is allowed per sentence in ad text". A line with two sentences may have two there; one is ours | S-general | yes |
| `style.tiktok.exclamation` | 1 in a line | "Excessive or informal use of [...] symbols, or punctuation"; the number is ours | T-format | yes |
| `style.linkedin.exclamation` | 1 in a line | no "incorrect spelling, grammar, punctuation"; the number is ours | L-policy | yes |
| `style.amazon.exclamation` | 1 in a line | only repeated marks | A-guide | **no** |
| `style.google.capitals` | 3 capitals in a word | "Excessive or gimmicky use of capitalization", "F.L.O.W.E.R.S"; "common abbreviations like "ASAP"" may be allowed. The 3 is that of Q41.307, on every platform | G-caps | yes |
| `style.microsoft.capitals` | the same | "excessive or random capitalization, such as BIG SALE or AmAzinG" | S-general | yes |
| `style.tiktok.capitals` | the same | excessive or informal use of capitalization | T-format | yes |
| `style.linkedin.capitals` | the same | "capitalization" in the list of what may not be incorrect or excessive | L-policy | yes |
| `style.amazon.capitals` | the same | "Title Case, ALL CAPS, tOGGLE cAse, and MIXED case are not acceptable". Title case is not checked | A-guide | yes |
| `style.google.repeated_punctuation` | 1 in a row | "Punctuation or symbols repeated consecutively" | G-punct | yes |
| `style.microsoft.repeated_punctuation` | 1 in a row | no two signs in a row; S-codes 19: "does not allow the use of repeated punctuation or symbols" | S-general | yes |
| `style.tiktok.repeated_punctuation` | 1 in a row | excessive use of punctuation; the number is ours | T-format | yes |
| `style.linkedin.repeated_punctuation` | 1 in a row | no incorrect punctuation; the number is ours | L-policy | yes |
| `style.amazon.repeated_punctuation` | 1 in a row | "Repeated exclamation or question marks", "excessive ellipses" | A-guide | yes |
| `style.google.symbols` | 0 | "f1owers", "fl@wers", superscripts, bullets, "*flowers*"; right are "5* hotel" and an asterisk for legal conditions | G-punct | yes |
| `style.microsoft.symbols` | 0 | "arrows, bullets, or other symbols used to draw attention"; "<, >, ="; "Unnecessary symbols such as @" | S-general | yes |
| `style.tiktok.symbols` | 0 | "must not use symbols incorrectly among the letters" | T-format | yes |
| `style.linkedin.symbols` | 0 | "more than four emojis, symbols, or repeated characters" may be rejected. None is ours: a decoration adds nothing | L-video | **no** |
| `style.amazon.symbols` | 0 | no signs "in place of letters or to shorten words" | A-guide | yes |
| `style.google.emoji` | 0 | not allowed: "Emoji" | G-punct | yes |
| `style.microsoft.emoji` | 0 | not allowed: "Emoticons" | S-general | yes |
| `style.tiktok.emoji` | 0 | "cannot contain emoji" | T-ads | yes |
| `style.linkedin.emoji` | 4 in a line | "more than four emojis" may be rejected. L-image allows 10 in the introductory text; the stricter page is used | L-video | yes |
| `style.amazon.emoji` | 0 | nothing | A-guide | **no** |
| `style.google.phone_in_text` | 0 | not allowed: "Entering a phone number in ad text", as in "Call 1-800-123-4567" (TADWS07, curl) | G-phone | yes |
| `style.microsoft.phone_in_text` | 0 | S-codes 8155: "phone numbers, which we do not allow"; S-extensions says the same for five countries (TADWS07, curl) | S-codes | yes |
| `style.other.phone_in_text` | 0 | nothing found for Meta, TikTok, LinkedIn and Amazon; the page is Google's. Refused there too is ours: the phone has a field of its own (Q41.307) | G-phone | **no** |
| `style.all.url_in_text` | 0 | no page forbids an address in the text; the nearest is "Using the URL field as an additional line of text", and L-image allows one. Refusing it is ours: the address has a field of its own (TADWS07, curl) | G-features | **no** |
| `style.all.duplicate` | a line once in an ad | Google: no "unnecessary repetition of names, words, or phrases", also across assets. Microsoft: S-codes 49, "repetitive words". No page of the others | G-repeat | **no** (not for all) |
| `style.name.repeated_punctuation`, `.symbols`, `.emoji` | 1, 0, 0 | Meta, for a Page's name: no "Symbols (example: ®) or unnecessary punctuation"; nothing about emoji. Used for the `businessName` of every platform | M-page-name | **no** (not for all) |
| `style.name.phone_in_text` | 0 | G-phone: a company whose name is a phone number ("1-800-EXAMPLE") may ask for a review; nobody here can, so it is refused (TADWS07, curl) | G-phone | **no** (not for all) |
| `style.name.url_in_text` | 0 | Google allows more: "You can use your domain name as your business name, using appropriate spacing between words". A name written as an address ("Cars.com") is refused all the same, which is ours (Q41.309) (TADWS07, curl) | G-name | **no** |

- Meta has no rule for the signs, capitals or emoji of an ad text: no page of Meta was found that asks for one.

## Claims (`words.en.json`, `words.es.json`)

One list for all platforms, so each rule names the page of the law and not that of a platform; the table "Which
pages to cite" has the platforms' pages. Read on 22 December 2026 (FTC-ads: WebFetch).

| Rule | What the page says | Page | Confirmed |
| --- | --- | --- | --- |
| `words.*.superlative_unproven.*` | proof for "any objective product claims"; it does not speak of "best" and cares less about opinions. That every superlative needs proof is the design's; A-guide says it by name | FTC-ads | **no** |
| `words.*.superlative_unproven.credential.*` | "Making misleading statements, obscuring, or omitting material information about your identity, affiliations, or qualifications is not allowed.", with the example "An unlicensed home contractor claiming to be a licensed provider". FTC-ads for the proof: "The law requires that advertisers have proof before the ad runs.", for "express and implied claims". Ours: that the claim must stand word for word as it was proven, that "trusted" and "de confianza" count as one, and that a harmless use ("Bonded leather sofas") is refused too. Both pages read on 23 December 2026 | G-misrep, FTC-ads | yes, except what is ours |
| `words.*.guarantee.*` | "Offering a money-back guarantee is not a substitute for substantiation." No page forbids every guarantee: G-claims asks for a refund policy, S-finance, M-practices and A-claims forbid some. Refusing all is ours | FTC-ads | **no** |
| `words.*.price_unproven.*` | conditions for an offer of something "free", and proof before the ad runs | FTC-ads | yes |
| `words.*.number_unproven.*` | "The law requires that advertisers have proof before the ad runs." | FTC-ads | yes |
| `words.*.money_claim.*` | sellers must "be able to substantiate any earnings claims"; G-claims forbids "Get rich quick". That the words are refused also with proof is ours | FTC-ads | yes |

## Restricted categories and forbidden content (`words.en.json`, `words.es.json`)

Opened again on 22 December 2026 for TADWS06: with curl HUD-booklet, HUD-manual, EEOC, CFPB-terms, CFPB-equal,
L-policy, T-politics, T-shock, T-danger, T-marks, G-shock, G-danger and G-health; with WebFetch FTC-health (its first
100,000 characters), M-attributes, M-brand, M-shock and M-finance. One list for all platforms, so each rule names
one page: that of the authority where a law is behind it, else a platform's page that asks for it. All are errors;
`confirmed: true` means that the page asks for what the rule checks. The page says what is forbidden, the words are
ours.

| Rule | What the page says | Page | Confirmed |
| --- | --- | --- | --- |
| `words.*.health_claim.*` | health benefits "require substantiation in the form of competent and reliable scientific evidence". The checker cannot see such proof, so the claim is refused also when it is listed as proven; that is ours | FTC-health | yes |
| `words.*.personal_attribute.phrase` | no "Text referencing or alluding to personal attributes"; refused are "Are you bankrupt?" and "Meet other seniors", allowed is "New diabetes treatment available". Only Meta says so; on the other platforms the rule is ours, out of doubt | M-attributes | **no** (not for all) |
| `words.*.discrimination.group.*`, `.people.*`, `.family.*`, `.children.*`, `.housing.*` | no statement that "indicates a preference, limitation, or discrimination based on race, color, religion, sex, disability, familial status, or national origin". HUD-manual names "adults only", "empty-nesters" and "quiet, mature tenants". The same words are refused for jobs and credit (EEOC, CFPB-equal) | HUD-booklet | yes |
| `words.*.discrimination.age.*`, `.job.*` | illegal is an advertisement that "shows a preference for or discourages someone"; its examples are "females" and "recent college graduates". The law protects from the age of 40; that words of age are refused for homes too is ours | EEOC | yes |
| `words.*.discrimination.credit.*` | no statement "in advertising or otherwise" from which a person would believe that a loan would be refused, or be worse, for a prohibited reason. The page does not list the reasons; that income from public assistance is one stands in 12 CFR 1002.2(z), which was not opened | CFPB-equal | yes |
| `words.*.credit_terms_missing.*` | the down payment, the number and amount of payments, the period of repayment and the finance charge call for the full terms: "Only 5% down", "30-year mortgage". Not a trigger are "regular monthly payments", "no downpayment" and the annual percentage rate alone; the last two are refused all the same, which is ours (Q41.308) | CFPB-terms | yes |
| `words.*.political.*`, `core.political` | not allowed: "Referencing, promoting, or opposing" officials, candidates and parties, and advocacy about elections, ballot measures and policy. S-politics and L-policy forbid it too; Google and Meta allow it after a verification that nobody here has | T-politics | yes |
| `words.*.forbidden_product.weapon.*`, `.drug.*` | explosives, guns and their parts, other weapons, recreational drugs, tobacco | G-danger | yes |
| `words.*.forbidden_product.medicine.*` | "Google doesn't allow the use of prescription drug terms in ad text", with exceptions for certified sellers; so "Botox" and "Ozempic" are refused | G-health | yes |
| `words.*.forbidden_product.other.*` | prohibited: adult content, gambling, counterfeit goods, fake documents, fortune telling, hacking | L-policy | yes |
| `words.*.forbidden_product.finance.*` | not allowed: payday loans, short-term loans, bail bonds, binary options, initial coin offerings; crypto only with permission. Credit repair and title loans are not on the page and are ours | M-finance | yes |
| `words.*.platform_name.*` | Meta allows "limited reference" to Facebook or Instagram to say where the ad leads, and nothing else; T-marks forbids "TikTok Bestseller", L-policy the use of "LinkedIn". No page forbids every platform's name; refusing all is ours | M-brand | **no** (not for all) |
| `words.*.shocking.*`, `core.shocking` | not allowed: "violent language", "obscene or profane language" with "variations and misspellings", promotions that "suggest you may be in danger" | G-shock | yes |

- `core.shocking` is a word with asterisks among its letters ("sh*t", "f***"). M-profanity says that hidden swear words count.

## Facts and figures (`src/facts.ts`, TADWS07)

These errors have no rule file behind them (`core.<code>`): what decides is the list of facts, not a word. The pages
are those of the tables above, opened for TADWS05 and TADWS06; no other page was needed.

| Rule | What the page says | Page | Confirmed |
| --- | --- | --- | --- |
| `core.price_unproven`, `core.number_unproven` | "The law requires that advertisers have proof before the ad runs."; G-offers forbids "promoting a price that is inaccurate". That a claim must stand word for word as it was proven is ours (Q41.309) | FTC-ads, G-offers | yes |
| `core.credit_terms_missing` | a down payment, a number or amount of payments, a period of repayment or a finance charge calls for the full terms. That every amount of money and every rate is refused is ours (Q41.308) | CFPB-terms | yes |
| `core.other_brand` | comparing "is legal as long as it is truthful"; the platforms forbid the brands of others without consent. The checker cannot see truth or consent, so it refuses every one; that is ours | FTC-ads, G-marks, G-misrep, M-marks, S-marks, T-marks, L-policy | yes, except the refusal of every use |

## Written past the word lists (`src/readings.ts`, `src/check.ts`, TADWS12)

A word is looked for in every way a reader may read the line: look-alike letters, accents nobody writes, signs and
digits for letters, letters written twice, words pulled apart or pushed together. The rule that finds it is the one of
its list above. No new page was opened for this step; the pages are those of the tables above. These errors have no rule
file behind them:

| Rule | What the page says | Page | Confirmed |
| --- | --- | --- | --- |
| `core.symbols` | S-general and G-punct forbid letters replaced by signs, T-format "symbols incorrectly among the letters". That a word in another script, or one that mixes scripts, is refused on every platform is ours: the checker knows English and Spanish and cannot say what such a word claims, nor what a framed one ("🈚") does. So is the refusal of `{…}`, which a platform would fill in, and of `/ \ ? # : @ =` in a path | G-punct, S-general, T-format | **no** (not for all) |
| `core.superlative_unproven` | four stars or more in a row say how guests rated; the proof the law asks for any claim | FTC-ads | **no** |
| `core.repeats_prompt` (`packages/server`, not a rule of the checker) | no page: a line that copies seven words in a row of our own prompt is no ad | – | **no** |
