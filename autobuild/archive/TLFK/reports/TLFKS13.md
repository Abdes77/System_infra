STATUS: DONE

# TLFKS13: fixed part of the letter, stop page, caller text, rule hash

Nobody has read any of these texts as a lawyer, in any language (sv, fi, nb, fr, en): item 39-1.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node fixed fixed.node rule-hash rule-hash.node law law.node`
   exit 0: `gate ok: purity surface internal internal.node fixed fixed.node rule-hash rule-hash.node law law.node`.
   The cases of the brief are in `packages/finder/test/fixed-run.ts` and `rule-hash-run.ts` (both run under happy-dom and node).
2. `node tools/verify.mjs --only typecheck` exit 0 (`verify: pnpm typecheck ok`).
   `node tools/verify.mjs --only lint` exit 0 (`verify: pnpm lint ok`).
   `node tools/verify.mjs --only check` exit 0 (`check ok: ... selftest`).
   All run one after another on the final files. `pnpm verify` and `pnpm test:e2e` were not run (track rule; TLFKS14 does).

## Complaint lines, where each name was read (curl, 23 December 2026)

- SE imy.se, FI tietosuoja.fi (and /sv), NO datatilsynet.no, FR cnil.fr/fr/plaintes, IE dataprotection.ie, CA priv.gc.ca (en and fr): read on the authority's own page (200).
- GB: ico.org.uk answered 403. Name and address read on gov.uk/data-protection/make-a-complaint, which calls it "Information Commission (ICO)". The page at ico.org.uk/make-a-complaint itself was not read.
- US: reportfraud.ftc.gov answered 200 but builds its page by script, so only its title could be read; that the Federal Trade Commission enforces CAN-SPAM was read at govinfo.gov (15 U.S.C. 7706). consumer.ftc.gov, ftc.gov and fcc.gov answered 403. That this is the right place for a CAN-SPAM complaint is therefore not confirmed by a page read.

## Existing code

No search: the texts, the stop page and the hash are specific to this product; the hash, canonical JSON, day check and languages of TLFKS01b are reused.

## Deviations

- About 965 lines of code, data and tests instead of about 770 (245 of them are the texts in five languages).
- `ruleParts` in `src/internal/rule.ts` builds what is hashed and takes the text functions as an argument (no import cycle; tests change one of them); `ruleHash` itself is in `fixed.ts`.
- From the calling session: `who` says in every language that the letter is commercial (marketing); the duties of the table are unchanged.

## Skipped

None.

## Decisions:

- TLFKS13: the first pinned hashes of the finder stand in `packages/finder/src/data/rule-hashes.json`, one for each of the 12 open rows of `LAW`; no country is approved by them.
- TLFKS13: in every language the text of the duty `who` says plainly that the letter is commercial (marketing) and from whom (Sweden, Finland and Norway ask that it is recognisable as such); the table's duties are unchanged and `is_advertising` stays for the United States.
- TLFKS13: `stopPage` with no facts shows `gone` as its only paragraph and keeps the rights, the complaint line and the button: the rights hold without the data.
- TLFKS13: the fixed texts print days as `YYYY-MM-DD`; a web address for `finishLetter` is `http` or `https` without white space.
- TLFKS13: `ruleParts` of `src/internal/rule.ts` takes the functions that make the texts as an argument, so `fixed.ts` and it do not import each other and tests can change one of them.
- TLFKS13: the British authority is named "Information Commission (ICO)", as GOV.UK wrote it on 23 December 2026 (ico.org.uk itself answered 403); the United States line is the Federal Trade Commission with reportfraud.ftc.gov (consumer.ftc.gov and ftc.gov answered 403).
