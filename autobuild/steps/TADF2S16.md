# TADF2S16 · [after TADR] The live check command

Brief to be corrected from TADF2S05a.

## Outcome

Staff can later run `node tools/ads/live-meta.mjs` once per version of Meta's interface. It asks every open point, cannot spend, tidies up after itself and writes what it found to `live.json`. No step of this track runs it against Meta.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1502 Q41.1511 Q41.1549 Q41.1557`
- `tools/ads/live/run.mjs`, `docs/HOWTO.md` "Run a live check and commit its result"; `packages/server/src/advertising/platforms/meta/{live.json,raising.ts,steps.ts}`; the line `**TADF-1**` of `docs/HUMAN_TODO.md`

## Owns

- `tools/ads/live-meta.mjs`, `tools/ads/live/meta/*.mjs`
- `tools/test/ads-live-meta.test.ts`

## Settled

- `--cap <amount>` at most 100.00 in the account's currency, only one whole unit or more above what is spent; without it `setAccountCap` never leaves. `--seen-spent`, `--seen-budget` for the units. What is spent is read with `readAccountCounter`, also before a first limit, and it prints whether `spend_cap` is left out or `"0"` there; `cap_restart` only at an account that has spent and never had a limit, else it stays open and says so.
- `--record bid_unit=confirmed` (or `=differs`) and `--record country_served=confirmed` (or `=differs`) write one point and its day and send nothing; the command never writes `everPassed`. `bid_unit` is printed as "costs money, not part of this check".
- **Spend by country**, reading only, `--only country_served` or with the rest: `readSpendByCountry` for the last 28 days beside the account's own figures; it prints the days, the codes of countries that came (also what stands there for an unknown one), and by the core's `splitByCountry` what is unassigned and where the rows are more than the account. The point `country_served` of `live.json` stays `open` after it: whether the fee follows these countries shows only on a bill (TADF2-10), so a person records it. It is no money point and switches nothing by itself. It also prints whether the account's own row comes in that form (`account_id`, `country`, a day), which the wire's fixtures invent (report of TADF2S04f); `COUNTRY_IS_SERVED` in the wire is changed later by a step of its own.
- **`us_zip_abroad`**, reading only: the wire's search for places with the zips 00901 (San Juan, Puerto Rico), 96910 (Guam), 09604 and 09824 (United States military post in Italy and Türkiye). It prints for each whether Meta knows it and under which country. `isUsPlace` takes what Meta files under `US` (review of TADF2S04c). Puerto Rico and Guam have no location fee and no European names, so nothing is lost there; an id of the last two under `US` could show ads where a fee is due: then it prints that `P/countries.ts` has to refuse such zips, in a step of its own. No money point: the core holds back the dearest rate whatever the plan names.
- **The location fee cannot be asked by a tool:** whether `amount_spent` and the figures hold it, and how VAT is reckoned, shows only on a bill of Meta. The command prints that sentence and names TADF2-9 and TADF2-10 of `docs/HUMAN_TODO.md`.
- **`subscribe_right` and `subscribe_repeat`** (TADF2-11), only with `--page`, a Page of our own company: the first reads `subscribed_apps` and prints whose id each entry has and whether it names fields, as counts and yes or no, no name of another app; the second subscribes by TADF2S04h's way with one harmless field more, reads, subscribes again with `leadgen` alone, by a reading made by hand, **only when the Page had no field of ours before** (nowhere else is a reading made by hand), reads, and says whether the first was replaced; then it puts back what stood there. After an unclear reading it writes nothing and says so. Left open by TADF2S04h and printed too: whether Meta takes two fields in one request as text with commas (`build-several.json`, `confirmed: false`), whether it takes `limit=100`, and whether one answer holds entries of our app and of the Page. Meta's guide for Messenger shows the id of the app.
- `dsa_defaults` puts the former names back; when both were empty our own company's name stays and is printed. `--only form_status` by name only. `page_again` only with `--page`.
- Every test runs against the speaker; the token of the tests is a made-up text and a test proves that it is in no output line. A test that would open a connection fails.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S16.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S16 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Provides:`, `Points:`
- without `--send` it prints the requests with the credentials replaced and sends nothing; each point confirmed; one that differs; a kill half-way, then the tidy-up of the next run
- each forbidden operation is tried and refused: a start of a campaign, a budget or an end day above its own, a cap without the flag, above 100.00 and below what is spent, an account with somebody else's campaign
- the points of Q41.1557 and the six of Q41.1549 each have their question, or the printed reason why not
- `node autobuild/steps/tadf2-checks.mjs tests tools/test/ads-live-meta.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `scope TADF2S16` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Running it with a credential (TADF2-1, TADF2-2). The frame (TADR).

## Review

By an agent that did not see the work: try to make it spend, and try to make it print a token.
