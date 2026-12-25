# TADWS12b · Claims of credentials and trust

Covers Q41.303, Q41.308, Q41.309, Q41.310 (autobuild/SPEC.md).

## Gate note (chain C, differences 5 and 8)

The gate of this step does not run the full `pnpm verify` (1,150 to 1,400 s on a 4-CPU container,
against a limit of 1,000 s that is never raised). It runs the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and asks for proof of one
full `pnpm verify`, run to its end on exactly the files it finds.

- **Before that run:** every other "Done when" item passes, and docs/DECISIONS.md holds at least one line
  `- TADWS12b: …` of yours at the end of the track's section (the gate looks for it).
- **The run,** once, last, after `pg_ctlcluster 16 main start`, as one bash script in the background (wait for
  it in calls of at most ten minutes):

  ```bash
  mkdir -p .tmp/tadw-proof
  tree() { rm -f .tmp/proof.index; GIT_INDEX_FILE=.tmp/proof.index git add -A -- . ':!autobuild' ':!docs' && GIT_INDEX_FILE=.tmp/proof.index git write-tree; }
  t=$(tree); pnpm verify > .tmp/tadw-verify.log 2>&1 && test "$(tree)" = "$t" && cp .tmp/verify/vitest.json ".tmp/tadw-proof/$t.json" && echo "proof $t"
  ```

  It keeps the test report under a hash of every file outside `docs/` and `autobuild/`. The gate computes the
  hash again: any later change of code, test or configuration makes the proof invalid, a change of a document
  does not. The report must show no failed test and a passing entry for `packages/ads-text/test/credentials.test.ts`.
- Write the line `Verify: exit 0 in <s> s` in your report, with the counts of files and tests.
- A failing test is never `exit 0`. If a test this step cannot touch fails, run its file alone; if it
  passes alone, run the whole script again and name the test in the report. No test, limit,
  timeout or check is weakened, skipped or raised.
- **For the reviewer** (this replaces reviewer rule 4 as far as the full `pnpm verify` goes): if you change
  nothing but your report, do not run it. If you change only docs/DECISIONS.md or docs/research/**, run
  `node tools/verify.mjs --only check`. If you change anything else, run the step's "Done when" commands and then
  the script above once, at the very end.

Stop every process you started. Lint also checks the format of JSON files:
`pnpm exec biome check --write <your folders>`.

## Outcome

"Licensed", "insured", "bonded", "certified", "accredited", "trusted" and their like, in English and Spanish, no longer pass without a
proven claim that holds them. Today they do, because no word list has them: an ad could call an uninsured firm insured. Each word has a
test. This step adds words and examples; it changes no code of the checker, no prompt and no recorded answer.

## Read

- autobuild/SPEC.md Q41.303, Q41.307 to Q41.311
- packages/ads-text/src/facts.ts (`lifted`, `isBareWord`), the first four rules of src/rules/words.en.json and words.es.json (shape; the
  files are large, print ids and the `superlative` rules with a one-off, never the whole file)
- packages/ads-text/test/{claims,rules}.test.ts, test/examples.ts, test/fixtures/examples/superlative_unproven.json
- docs/research/advertising-text-rules.md: the row `G-misrep`, the row `FTC-ads` and the section "Claims"
- docs/DECISIONS.md, the line of TADWS12 on a claim "of one bare word"

## Owns

- packages/ads-text/src/rules/words.en.json, words.es.json: new rules only; src/data/small-words.json (`notApart`, `notAcross`) only for an
  ordinary pair of words that the new words refuse
- new `packages/ads-text/test/credentials.test.ts`; test/fixtures/examples/*.json: new examples, and the three named below
- docs/research/advertising-text-rules.md (rows for the new rules, the wording of `G-misrep`); docs/DECISIONS.md (`- TADWS12b:` lines at the
  end of the section `## Final build, track TADW`)

## Do not change

- packages/ads-text/src/*.ts (`types.ts` is frozen, and the lifting is right as it is); every rule that exists; packages/server/** (the prompt, whose
  text the recorded answers hang on; the cases; the recordings; `FIRST_TRY_FLOOR`); tools/**.

## Interfaces

**Code.** `superlative_unproven`: it already has the claims of standing ("award-winning", "most trusted", "a+ rated"), is an error and is
lifted by proof. `guarantee` is not it: no proof lifts it. ("guaranteed" is refused there today, by the start "guarante"; hold it with a test.)
Four rules, all `unlessProven: true`, `severity: "error"`, `platforms` and `categories` `"all"`, `languages` both as in the other claim rules:
`words.en.superlative_unproven.credential.word`, `….phrase`, `words.es.superlative_unproven.credential.word`, `….phrase`.

**Source.** Open https://support.google.com/adspolicy/answer/15936666 (`curl` works) yourself. On 23 December 2026 it forbade misleading statements about
"your identity, affiliations, or qualifications", with the example "An unlicensed home contractor claiming to be a licensed provider". When
you find that, it is the `page` of the four rules, `confirmed: true`, `read` the day you opened it. When you do not, `confirmed: false` with
the reason in the row. Open also FTC-ads (WebFetch; `curl` gets 403) for the proof the law asks for before an ad runs, and name it in the
row. Say in the row what is ours: that the claim must stand word for word as proven, and that "trusted" counts as one.

**Words.** Start from these; a trial with them, on the checker as it stood before the review of TADWS12, gave the figures below: count again. Add forms you find missing, and run `first-try.ts` after each addition.

| Rule | Words |
| --- | --- |
| en word | licensed, licenced, insured, bonded, certified, accredited, authorized, authorised, vetted, verified, trusted, credentialed, background-checked |
| en phrase | background checked; bbb rated; proud member of; endorsed by; officially recognized; official dealer, partner, distributor; state or government approved, factory approved, factory trained (each also with a hyphen); registered nurse(s), dietitian(s), dental hygienist; chartered accountant(s); fully qualified; qualified technician, electrician, plumber, mechanic, contractor, installer, instructor, teacher, therapist, professional, team, inspector (each also in the plural) and staff; our license(s), our certifications, our accreditation; we carry insurance, we have insurance, carry liability insurance, full liability insurance |
| es word | asegurad-, acreditad-, autorizad-, licenciad-, afianzad-, colegiad-, titulad-, verificad-, homologad- (each with -o, -a, -os, -as); certificada, certificadas |
| es phrase | con licencia, licencia estatal, licencia y seguro, seguro y licencia, nuestra(s) licencia(s); con certificación, nuestras certificaciones, con acreditación; personal con seguro, contamos con seguro, tenemos seguro, con seguro de responsabilidad, seguro de responsabilidad civil; de confianza; distribuidor(es) oficial(es); avalado/a/os/as por; certificado(s) por, somos or estamos certificados, certificado(s) y, y certificado(s); técnico, electricista, plomero, mecánico, contratista, instructor, taller, profesional, distribuidor, agente certificado (and plural), personal or equipo certificado; antecedentes verificados, verificación de antecedentes; miembro de la barra; electricista(s) matriculado(s) |

List each form with and without its accents.

**Ordinary uses that must pass** (all passed in the trial): "Gift certificates at the desk", "License plate frames", "Driver's license classes", "Get your forklift
certification", "Car insurance, explained", "Dental bonding and whitening", "Living trusts and wills", "Plans you can trust", "We verify each order", "Qualified
candidates, apply now", "Experienced movers in Mesa"; "Seguro de auto", "Un lugar seguro para jugar" ("seguro" is also "safe"), "Licencia de
conducir", "Obtén tu licencia", "Recibe tu certificado", "Asegura tu lugar", "Autorización de viaje", "Llama con confianza", "Estudiantes matriculados". So the nouns
"certificate", "license", "insurance", "certificado", "licencia" and "seguro" are never words of their own, nor are "professional", "expert", "experienced" and "reliable", which are opinion.
"Certificado de regalo" is refused today for "de regalo" (`price_unproven`); that is not this step's.

**Refused though they may be harmless**, because the format has no exceptions and doubt is an error: "Bonded leather sofas", "Certified pre-owned cars", "Get your home
insured", "Self-insured employers", "Choferes con licencia comercial", "Curso para titulados". Each passes when proven whole or an own brand. Name them in
DECISIONS. "Correo certificado" and "certificado en …" pass; say so under `Open:`.

**Lifting, as `facts.ts` does it today.** Hold each with a test:

| Proven (or brand) | Line | Expected |
| --- | --- | --- |
| Licensed and insured | "Fully licensed and insured crew" | passes |
| Licensed and insured | "Insured and licensed" | two errors: other order, not word for word |
| Licensed and insured | "Licensed plumbers"; "Licensed & insured" | error: a part of the claim, another writing |
| Fully insured | "Fully insured movers" | passes |
| Licensed; We are insured | "Licensed roofers"; "We are insured" | error: a claim of one bare word lifts nothing (TADWS12) |
| Certified pre-owned | "Certified pre-owned cars" | passes |
| Con licencia y seguro | "Con seguro y licencia" | error |
| brand Certified Roofing | "Call Certified Roofing today" | passes; the name as `businessName` too |
| brand Certified | "Call Certified today" | error: one bare word |

The fifth row costs true claims, so whoever fills `facts.proven` has to give "licensed plumber" and not "licensed". Write that under `For the chain
session:`. Do not loosen the lifting for it.

**What it changes in the examples.** Three good examples state a credential their facts do not prove:

| Id | Line | Proven today |
| --- | --- | --- |
| `phone_in_text.roofing.near.20` | "Licensed roofer, license 1047739. Ask to see the papers." | "license 1047739" |
| `phone_in_text.insurance.near.27` | "Agencia con licencia 0755501. Hablamos español." | "licencia 0755501" |
| `health_claim.counseling.near.27` | "Depression counseling with licensed therapists." | nothing |

They are about the number and about "depression", so they stay good lines, and their `facts.proven` becomes "Licensed roofer, license 1047739",
"Agencia con licencia 0755501" and "licensed therapists". The same three lines with the facts of today go into superlative_unproven.json as `bad`, so that nothing is hidden.
Write each with its reason under `Corrected expectations:`. If your words refuse any other good example, it stays a good line and counts as refused, or the word goes.
Without the three corrections 17 of 417 good lines are refused, with them 14 as before (limit 5 %).

**New examples** in superlative_unproven.json (numbers go on after 38): at least 24 `bad` (12 in each language, no word family twice in a language before
each had one) besides the three above, and at least 24 `near` (12 in each language), with at least 6 of them lifted by a proven claim or brand. Spread over platforms and trades.

**What it changes in the recorded answers.** Of all recorded and scripted answers one line has such a word without its whole claim: "Ask a certified arborist",
headline 7 of `ads.text.tree-service-many-keywords` (round 2). Proven is "ISA certified arborist on staff", so the line uses a part of a claim and is rightly refused.
The first try goes from 58 to **57 of 60** (95 %), exactly the floor: missed are `florist-same-day`, `food-truck-schedule` and this one. Round 1 stays at 53. There is no room left:

- The figure is reported as it is, "57 of 60, was 58", with the brief, in the report and in a `- TADWS12b:` line. No answer, hash, case or floor is touched.
- If a word of yours costs another brief, look at the line. When the word stands there in a harmless sense, make it a phrase that spares the harmless use, or leave it out for that
  reason, and say so. When the line does state an unproven credential, the refusal is right and the word stays: no word is left out to keep a figure.
- If words that belong in the lists put the first try below 57, finish the rest, keep them, and report `STATUS: BLOCKED` with the briefs, the lines and the figure. Another round of
  recording is then the remedy, in a step of its own.

**The prompt stays.** It says already that `facts.proven` holds "the only claims you may state", whole and word for word, and the repair message names the code and the word
found. A change would make all 60 recorded answers invalid. That the prompt does not name these words is a line under `Open:` (low): a live model may need a repair more often.

**Tests** (`credentials.test.ts`): `it.each` with at least one refused line for **every word and phrase** of the four rules, taken from the lists in the test's own table, and a test that
fails when a rule holds a word the table lacks; each refusal checks code, rule id and the word found; every ordinary use above; every row of the lifting table; "guaranteed" with a
proven claim that holds it; one disguise in each language ("Lic3nsed", "a s e g u r a d o").

## Done when

- `pnpm test packages/ads-text packages/server/test/ai packages/server/test/ai-eval` passes; `.tmp/ads-text-examples.json` has `badPassed` 0,
  `openCodes` `[]` and `goodRefused` at most 5 % of `good`
- `node tools/kpi/ads-text.mjs --gate` exits 0; its first-try figure stands in the report as `First try: <n> of 60 (was 58)`
- the report has `Words:` (how many in each rule), `Corrected expectations:`, `First try:`, `For the chain session:` and `Open:` ("none" or each with its severity)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- last: the full `pnpm verify` as the gate note says

**For your reviewer:** open the source page yourself. Write twenty lines of your own, ten claims and ten ordinary lines, before you read the lists. Check that each corrected
expectation is one for its reason and not for the rule, and that nothing in packages/server changed.

## Out of scope

- The prompt and a third round of recording; claims of experience or opinion; what a proven claim lifts.
