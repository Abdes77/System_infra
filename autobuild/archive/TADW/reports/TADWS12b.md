STATUS: DONE

# TADWS12b · Claims of credentials and trust need a proven fact

"Licensed", "insured", "bonded", "certified", "trusted", "con licencia", "asegurado", "de confianza" and their like are now errors
(`superlative_unproven`) in English and Spanish, unless a proven claim or an own brand holds them whole. Only word lists, examples and one
test were added: no code of the checker, no prompt, no recorded answer.

## Done when

- `pnpm test packages/ads-text packages/server/test/ai packages/server/test/ai-eval`: `Test Files 35 passed (35)`, `Tests 2387 passed (2387)`.
  `.tmp/ads-text-examples.json`: `badPassed` 0 of 530, `openCodes` `[]`, `goodRefused` 14 of 442 (3.2 %; the same 14 as before).
- `node tools/kpi/ads-text.mjs --gate`: exit 0. `KAD9a 100 % (167 of 167 texts)`, `KAD9b 95 % (57 of 60 briefs)`,
  `KAD9c 0 of 167 texts with an error given out`, `121 of 121 cases passed`.
- `Words:`, `Corrected expectations:`, `First try:`, `For the chain session:` and `Open:` below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The script of the gate note, run to its end on the final files:

Verify: exit 0 in 1140 s

`Test Files 1519 passed | 26 skipped (1545)`, `Tests 59618 passed | 48 skipped (59666)`, no failed test;
`proof 7addf95ebd527f78c9028461323c0501a38b7737`, with `packages/ads-text/test/credentials.test.ts` passed in it (407 tests). The hash was
computed again after the run and is the same. An earlier run was cut off by a restart of the container and does not count.

First try: 57 of 60 (was 58)

The new miss is the brief `ads.text.tree-service-many-keywords` (round 2), headline 7: "Ask a certified arborist". Proven is "ISA certified
arborist on staff", so the line uses a part of a claim and is rightly refused. The other two are the known `florist-same-day` ("one in") and
`food-truck-schedule` ("zero"). 57 is exactly the floor. Round 1 stays at 53.

## Words:

| Rule | Words |
| --- | --- |
| `words.en.superlative_unproven.credential.word` | 15 |
| `words.en.superlative_unproven.credential.phrase` | 107 |
| `words.es.superlative_unproven.credential.word` | 38 |
| `words.es.superlative_unproven.credential.phrase` | 187, with and without accents |

- All words of the brief are in. Added: other spellings and plurals ("credentialled", "certificated", "licence", "dietician"); approval by a city,
  county, state or government, in both languages; membership of a bar or a chamber of commerce, "BBB member"; "background checks on every/all";
  registered electricians and contractors; more trades after "qualified" and before "certificado"; "técnico/personal/equipo/profesional
  calificado" and "cualificado"; "de toda confianza" and its like; "enfermera registrada", "plomero matriculado"; "licencia y fianza".
- Tried and taken out: "master electrician" and "master plumber". They refused the good example `phone_in_text.electrician.near.23`, which uses the
  words as a job title.
- `small-words.json`, `notApart`: nine ordinary pairs that the new words refused ("Trust Ed", "vet Ted", "license D", "licencia da", and
  "asegura / verifica / autoriza / acredita / licencia dos").
- Source: the Google page was opened with `curl` on 23 December 2026. It has the sentence on "your identity, affiliations, or qualifications" and the
  example of the unlicensed contractor, so `confirmed: true`. FTC-ads was opened with WebFetch. What is ours is named in the row.

## Corrected expectations:

| Example | Proven before | Proven now | Reason |
| --- | --- | --- | --- |
| `phone_in_text.roofing.near.20` | "license 1047739" | "Licensed roofer, license 1047739" | It shows that a licence number is no phone number; that the roofer is licensed was never proven |
| `phone_in_text.insurance.near.27` | "licencia 0755501" | "Agencia con licencia 0755501" | The same, in Spanish |
| `health_claim.counseling.near.27` | nothing | "licensed therapists" | It shows that "depression counseling" may be said; the licence was never proven |

They stay good lines. The same lines with their old facts are the bad examples 39 to 41 of `superlative_unproven.json`. Without the three
corrections 17 of the 417 earlier good lines were refused, with them 14.

New examples: 31 bad (the three above, 14 English, 14 Spanish) and 25 near (13 English, 12 Spanish); 8 of the near ones are lifted by a
proven claim or a brand.

## For the chain session:

- A claim of one bare word lifts nothing (TADWS12). Whoever fills `facts.proven` has to give "licensed plumber" or "licensed and insured" and
  not "licensed". "We are insured" counts as one bare word too: the other two are small words.
- The claim must be given in the wording the ad will use: "Licensed and insured" does not allow "Insured and licensed", "Licensed & insured" or
  "Licensed plumbers".
- The first try stands at its floor. Any further word that costs a brief needs a new round of recording.

## Open:

- Low: the prompt does not name these words, so a live model may need a repair more often. A change would make all 60 recorded answers invalid.
- Low: "certificado" is also a noun, so it is refused only in the phrases listed. "Correo certificado", "Certificado en refrigeración" and a trade that
  is not listed ("albañil certificado") pass.
- Low: harmless lines are refused, because a word list has no exceptions: "Bonded leather sofas", "Certified pre-owned cars", "Get your home insured",
  "Self-insured employers", "Authorized pickup only", "Our license plate frames", "Choferes con licencia comercial", "Curso para titulados",
  "Trae tu licencia y seguro", "Recibe tu certificado y tu medalla". Each passes when proven whole or an own brand.
- Low: "Trust-ed movers" passes, because the pair "trust ed" is exempt with any sign between; so do the other eight pairs.
- Low: not found: "Member of the National Roofing Association", "EPA registered", "A+ rating with the BBB", "License number on request",
  "Drivers pass background checks", "Técnicos capacitados", "master electrician".

## Existing code (rule 14)

Not searched: the step adds words and examples for our own checker, nothing generic.

Deviations:

- The brief's line "Fully licensed and insured crew" has 31 characters, one more than a Google headline takes, so its example is a description.
- `docs/KPI_LOG.md` and `autobuild/kpi.json` have the entry of the KPI command.
- `git checkout -- packages/ads-text/test/fixtures` was run once, before any example was written, to start from the committed files. Nothing had been
  changed there, so nothing was lost; no other git command that changes files was used.

Skipped: none.

Screens left out (rule 16): none.
