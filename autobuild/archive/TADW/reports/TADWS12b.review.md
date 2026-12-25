# TADWS12b · Review

One gap found and fixed; the rest of the step holds.

## Problems found

1. **Medium, fixed: the same claim passed for other trades and forms.** "Plomeros certificados" was refused, but "Techadores certificados",
   "Pintor certificado", "Albañiles certificados", "Traductor certificado", "Plomeros calificados", "Técnicos con licencias estatales",
   "Distribuidora oficial", "Qualified roofers" and "Members of the BBB" passed with nothing proven. The builder's report named the first
   kind under `Open:` as low; roofers and painters are common advertisers, so it is closed here.
   - `packages/ads-text/src/rules/words.en.json`: 5 phrases more ("bbb members", "member(s) of the bbb", "qualified roofer(s)").
   - `packages/ads-text/src/rules/words.es.json`: 52 phrases more (fourteen trades before "certificado(s)"; "calificado" and "cualificado" after
     electricista, plomero, mecánico, contratista; "con licencias", "licencias estatales", "distribuidora(s) oficial(es)").
   - `packages/ads-text/test/credentials.test.ts`: each new phrase is in the table, so each has its refused and its proven line.
2. **Low, fixed: the helper `withoutAccents` of the test** left "ñ" as two characters, so "albañil" was never equal to the word of the list. It now
   composes the letter again. No assertion changed.
3. **Low, written down: more harmless lines are refused** by words the brief gives: "Recibe tu certificado por correo", "Copias certificadas",
   "Certified copies of your deed", "Get certified in CPR", "How to get licensed", "Trae a una persona de confianza". Two lines in
   `docs/DECISIONS.md` name the added words and these.

`Words:` is now 15 and 112 (English), 38 and 239 (Spanish). The builder's report still has 107 and 187.

## Left as it is

- Low: still passing: "Official Toyota dealer" (a name between the two words), "Registered massage therapist", "Police-checked sitters",
  "Plomeros con seguro", "Plomeros con fianza", "Trabajo certificado", "Certifed" (misspelt), "Trustworthy movers" (an opinion).
- Low: "Insure D.C. homes" and "AC credited to your bill" are refused as "insured" and "accredited". Each exemption in `notApart` is also a way past
  the checker, so none was added for them.

## Checked

- The Google page, opened with `curl`: it has the sentence on "your identity, affiliations, or qualifications" and the example of the unlicensed
  contractor. FTC-ads, opened with WebFetch: "The law requires that advertisers have proof before the ad runs." The rows quote both rightly.
- About 180 lines of my own, claims and ordinary ones, in both languages, with disguises. They were written after I had seen the lists in the
  brief and in the test, not before, so they are less independent than the brief asks.
- The three corrected expectations: each example is about the number or about "depression", its old facts did not prove the credential, and the same line
  with the old facts is a bad example (39 to 41). They are right for their reason.
- No existing rule and no existing example of `superlative_unproven.json` changed. Nothing in `packages/server`, `tools` or
  `packages/ads-text/src/*.ts` changed, in the step or in this review.
- Every row of the lifting table and every ordinary use of the brief has a test that asserts the exact result.
- No frozen contract file changed; no file was copied from elsewhere.

## Commands, on the final code

- `pnpm test packages/ads-text packages/server/test/ai packages/server/test/ai-eval`: 35 files, 2444 tests passed. Examples: `badPassed` 0 of 530,
  `goodRefused` 14 of 442, `openCodes` `[]`. After it only the line breaks of the test helper changed; the full run below covers that.
- `node tools/kpi/ads-text.mjs --gate`: exit 0. First try: 57 of 60, the same three briefs missed. It ran twice and added two lines to
  `docs/KPI_LOG.md`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Lint failed once on the format of the test helper; that was
  corrected and lint run again.
- The script of the gate note, once, at the end:

Verify: exit 0 in 1121 s

`Test Files 1519 passed | 26 skipped (1545)`, `Tests 59675 passed | 48 skipped (59723)`, none failed;
`proof b927b721279116939f57eaa542801bfd14eafa4a`, with `credentials.test.ts` passed in it (464 tests).
