# TLFKS06: review

One problem found and fixed. All 12 open rows stay open; no row was opened and none closed.

## Found

1. **Medium, fixed: a reading that is not on the page (Ireland, e-mail, second source).** `law.json` said "S.I. No. 336 of 2011: only Regulation 2 amended". The page (irishstatutebook.ie, table updated to 14 December 2026) goes on after Regulation 2: Regulations 10(b), 12, 14, 20, 29, 30 and 32 are amended or replaced and 31 is deleted (S.I. 444/2022 regulation 112, S.I. 305/2023). Regulation 13, on which the row rests, is not listed, so the row keeps its first source and stays open. Changed: the `section` of that source in `packages/finder/src/data/law.json`, now "Regulation 2 and others amended, Regulation 13 not listed". No test added: it is a text about a page, and no behaviour changed.
   - **The builder's report repeats the error** in `Differs from the design:` item 7 ("lists only Regulation 2 as amended"). I may not edit that file; read this instead of it. Its conclusion, that Regulation 13 stands as made, holds.
   - I read the amending texts as well. S.I. 444/2022 regulation 112 and S.I. 305/2023 do not touch Regulation 13 or the definition of electronic mail. The new code defines "subscriber" as "any natural person or legal entity", so 13(4) still covers businesses. S.I. 347/2019 changed only "operator" and is revoked.

## Not a fault, for the lawyer (39-1)

- Sweden, calls: 21 § says "En näringsidkare får använda andra metoder …, om inte den fysiska personen tydligt motsatt sig". That is a permission, limited only by a natural person's objection, so the row has its sentence. It does not name businesses, as the builder's report says. The text read is the one changed up to SFS 2022:656.
- Canada: the law's text at parl.ca is that of 2010; the guidance is dated 2019-04-01. The row rests on the guidance.

## The sources, opened again by me on 23 December 2026

All 22 pages in `law.json` were downloaded again with `curl`, and the sentences of the 12 open rows were looked up in the fresh text. Each one stands there.

| Row | Result |
| --- | --- |
| SE e-mail, SE calls | 19 §, 20 §, 21 §: found |
| FI e-mail, FI calls | 202 § at finlex.fi; both answers at tietosuoja.fi: found |
| NO e-mail, NO calls | point 2.4; point 3.2; §§ 12 and 15 at lovdata.no: found |
| FR e-mail, FR calls | both CNIL pages: found |
| IE e-mail | Regulation 13(1), (4), (10)(c): found; second source corrected (above) |
| GB e-mail | regulations 22(1), 2(1), 23(b): found |
| US e-mail | 15 U.S.C. 7704(a)(3) to (5), 16 CFR 316.2(p): found |
| CA e-mail | guidance: found. parl.ca answered once with an error page (403) and, asked again, with 200 |

For parl.ca I searched the builder's download for 6(2), 10(9)(b), 11 and 13; in my own I only checked that the publication clause is there (both files have the same size). The sources of the closed rows AT, ES, IT and calls US, GB, IE were opened too and carry what the table says.

## Also checked

- `law.ts`: a wrong JSON throws at import; a closed row wins in either order; an unknown country has no row; `openCountries` is sorted, each once. The exports are the three on the surface list.
- Rows: 12 open and 15 closed, as the brief lists them; `sole_trader` and `unknown` only for e-mail to US and CA; `is_advertising` only for US.
- Tests: the rule fails on made-up tables, among them an open row with only a `copy`; nothing skipped or weakened.
- `docs/HUMAN_TODO.md` has only 39-1. No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands, after the fix

- `node packages/finder/test/gate.mjs purity surface internal internal.node law law.node`: exit 0, `gate ok`
- `node tools/verify.mjs --only typecheck`: exit 0; `--only lint`: exit 0 (warnings and infos only); `--only check`: exit 0, `check ok`

`pnpm verify` and `pnpm test:e2e` were not run, as the track's rule says.
