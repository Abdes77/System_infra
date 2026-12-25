# TLFKS13: review

Read: the brief, the diff, design part 39 (4.5, 5, 6.3, 9.3, 9.4, 9.5 and the open pages of section 9), every text in sv, fi, nb, fr and en as it is shown. No lawyer and no human native reader has read the texts (item 39-1). All 12 pinned hashes are new.

## Found and fixed

Serious (a wrong or misleading text):
1. Opening the stop link stops nothing: `GET` shows the page, `POST` stops (design section 9). `stop_link` ("One press stops all letters") and `gone` ("This link still stops all letters") let a reader leave without having stopped anything. In all languages both now say that a button on the page does it.
2. French page title "Plus de messages" can be read as "More messages". Now "Plus aucun message".
3. Finnish caller text said the sender is the caller's client ("asiakkaan"); the callers are the tenant's own staff. Now "yrityksen".
4. GDPR Article 14(1)(f) asks how to get a copy of the safeguards; `transfer` did not say it. Added in all languages: the sender can be asked for a copy of the contracts. This goes beyond the brief's wording of `transfer`.
5. A change of how the fixed part is joined to the letter (for example a `-- ` line, which the brief forbids) moved no hash, since only a letter without paragraphs was rendered. `ruleParts` now also renders one below two sample paragraphs. Test added.
6. `purpose` said "once and with one reminder", but the guard's `recent` lets the same sender write again after 12 months. Decided by the calling session: in all languages it now says one letter and at most one reminder, and nothing more from this sender for the next 12 months. No other text said the same. Test added: the text names the 12 months.

Minor (clearness and language):
7. `where_found` said "your address" straight after the postal address; now "e-mail address", and "our offer".
8. `right_object` named nothing to object to in sv, nb, fr and en; now the processing or use of the data.
9. "Acme Inc." gave two full stops; lines that end with the sender's name have none now. Test added; the expectation of one existing test follows the text.
10. `scored` ("answers taken from their website") was not understandable; now "what their public website says". The day after an open-data name now says what happened on it (read, fetched).
11. Wording: fi hosting; nb "personvernmyndigheten" and an ambiguous "deres"; fr `data`, "(publicité)" and the CNIL and Canadian complaint lines; en `data`, `kept`, `done`, caller `no`.
12. Missing tests added: a duty with a blank text throws (each of the five); values with `{`, `$&` and `<` on the stop page and in the caller's text; the hashed texts are exactly all texts of the country's languages, for each open row.

Decisions (review), added to `docs/DECISIONS.md`: four lines on points 1, 4 and 8, 9, and 5, and this one:

- TLFKS13: (review) `purpose` on the stop page says one letter and at most one reminder, and nothing more from this sender for the next 12 months, instead of "once and with one reminder": the guard (`recent`) lets the same sender write again after 12 months (decided by the calling session). A change of that rule has to change this text, and with it the hashes.

No frozen contract file changed; no file was copied from elsewhere.

## Left as it is

The first two points go on the lawyer's list (calling session).

- The page has no place for a data protection officer (Article 14(1)(b), only where the sender has one): `StopFacts` is frozen and has no such field.
- The United States and Canada get the same page, with the GDPR rights and basis.
- ico.org.uk still answers 403; name and address were read again on GOV.UK, which links to `https://ico.org.uk/make-a-complaint`. reportfraud.ftc.gov answers 200, but its content is made by script and was not read. The other authority addresses in the complaint lines answered 200, with the authority's name in the page title.

## Checks, one after another on the final files

- `node packages/finder/test/gate.mjs purity surface internal internal.node fixed fixed.node rule-hash rule-hash.node law law.node`: exit 0. No test has a time limit of its own. (A first run failed: a test I had added was too slow; I replaced it with the last one under 12.)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify` and `pnpm test:e2e` were not run (rule of the track).
