# TLFKS11b: review

Three groups of faults found and fixed, and one rule added by the calling session, each with tests. The 500 examples and the 40 messages are unchanged.

## Found and changed

1. **Serious: our own stop sentence gave `stop` from an unmarked quote.** These forms of real mail programs were not recognised, so the whole quoted letter stayed (`src/answer.ts`, `src/data/quote-marks.json`):
   - a time with a colon after the verb: `Esimerkki Oy kirjoitti 3.11.2026 kello 10:02:`, `X skrev den 2026-11-03 10:02:`;
   - a hard space inside `a écrit`; a curly apostrophe in `Message d’origine`;
   - Apple's `Début du message réexpédié :`; headers in double stars (`**From:**`). `Välitetty viesti alkaa:` was added too, untested.
2. **Serious: a real answer was thrown away.**
   - `On … wrote:`, then "No thanks.", then the quote with `>`: everything was cut. The answer now stays when a `>` line comes within five lines.
   - "Nej, skriv till chef@firma.se" directly above `Exempel AB <…> skrev …:` was taken for the first half of the introduction and lost.
   - "As I wrote to you on 3/11/2026:" / "Den 3 nov 2026 skrev jag till er:" cut the "remove us" below it.
   - Small: `Exempel AB skrev:` directly above a marked quote stayed as text; the brief names that form.
3. **Serious: willing customers read as a "no"**, which stops the business for all tenants. Examples: "Ni behöver inte ringa innan, kom förbi", "We are fine with Tuesday", "Je vais en discuter en interne", "Tiistai ei sovi meille, keskiviikko käy", "Skicka inte offerten till mig utan till Anna", "Haluan peruuttaa tiistain tapaamisen", "Stopp gjerne innom". The phrases that were too wide were narrowed, or got an `other` phrase (`src/data/answer-phrases.json`). 16 such sentences are now tests.
4. **Added, decided by the calling session: a "no" alone on the first line.** "No", "Nej", "Ei", "Nei" or "Non", with or without a stop sign, is a refusal when a name, a signature or "Sent from my iPhone" follows, also below one greeting line ("Hi Tom,"). One of the next three lines takes it back when it begins with a listed phrase ("wait", "men", "soittakaa", "appelez-moi"; not "but thanks" or "ring mig inte"). The lists `greeting`, `turn` and `keep` of each language stand in `src/data/answer-phrases.json`. Tests: 24 refusals and 3 that are none in each language, and 13 single cases.

Three decision lines were added to `docs/DECISIONS.md`.

## Decisions:

- TLFKS11b: (review) phrases that a customer also says about a date, a visit or a letter by post ("behöver inte", "ikke send", "en interne") stand in the lists only with the words that make them a "no": a false "no" stops the business for all tenants, a missed one has the AI as second reader.
- TLFKS11b: (review) an introduction without a time, date or address ("Exempel AB skrev:") counts when a line with `>` follows it. Text typed between an introduction and a quote with `>` stays when the `>` comes within five lines; "As I wrote to you on 3/11:" is the sender's own line and stays.
- TLFKS11b: (review, decided by the calling session) a "no" alone on the first non-empty line, with or without a stop sign, also below one greeting line, is a refusal whatever name, signature or "Sent from my iPhone" follows. It does not count when one of the next three lines begins with a phrase that takes it back ("wait", "but", "call me"; not "but thanks"); any other sentence below leaves it a refusal, since a missed "no" is worse than a false one. "No." with a stop sign as the first word of the whole text stays a refusal in every case, as the brief says.

## Left as it is, for the calling session

- **The new rule knows a changing sentence only by how it begins.** "No" / "let us meet on Thursday instead" is a refusal: in doubt it counts.
- **"No." with a stop sign, then "wait, call me tomorrow", is a refusal without a greeting and `other` below one.** The first follows the brief (first word before a stop sign), the second the new rule.
- "Hi," / "No, we are fine as it is": a "no" with more text on its line below a greeting counts only when a phrase of the lists stands in it; the new rule is for a "no" alone.
- **A mail program that breaks a long `>` line and leaves the second half unmarked** leaves that half in the text. If it holds "stop", the answer reads as `stop`. The function does not know our letter; the caller (TLFN) could remove the sentences of the letter it sent.
- An unmarked quote whose first five lines already hold a `>` line is kept up to that line (the price of the first fix under 2).
- Some false "no" remain, such as "The tram doesn't stop here" (`stop`) and "Nous ne cherchons pas le moins cher" (`refusal`).
- No phrase stands in two lists with different meanings, so the rule that the list of `language` decides is in the code but not shown by a test, as the builder says.
- Size: 995 added lines of code, data and tests (brief: about 770; the builder had 861); 500 are the examples.

## Checked

- Counts and order of the examples, the 40 messages, longest phrase first, `stop` before `refusal`, all five lists read for every `language`.
- Speed at about 200,000 characters, also with inputs made to be slow (all phrases repeated, introductions, headers, dashes, blank lines): at most about 0.3 s, before and after the changes.
- No frozen file and no frozen contract file changed; no new dependency; nothing copied from elsewhere, so no row in `THIRD_PARTY.md`.

## Commands, after the change

- `node packages/finder/test/gate.mjs purity surface internal internal.node answer answer.node`: `gate ok`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each, one after another, on the final files.
- `pnpm verify` and `pnpm test:e2e` were not run, as the track rules say (TLFKS14).
