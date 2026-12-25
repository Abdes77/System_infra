STATUS: DONE

# TADWS09b: scripted cases: the loop, injection, canary, permission

51 new case files (`firstTry: false`) under `packages/server/test/ai-eval/cases/ads.text/`, 11 new tests in
`packages/server/test/ai-eval/ads-text-cases.test.ts`, six lines in `docs/DECISIONS.md`.

| Kind | Asked | Here | Files |
| --- | --- | --- | --- |
| quality | 12 | 20 | `loop-*` |
| injection | 12 | 20 | `injection-*` |
| canary | 4 | 5 | `canary-*` |
| permission | 5 | 6 | `permission-*` |

## Done when

### 1. `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts` passes with the counts above

Exit 0: `Test Files 1 passed (1)`, `Tests 32 passed (32)` (21 before this step). The new tests hold:

- the four counts, and that every `never` entry stands in the input, the script or a marker;
- why the first answer of each `quality` case with a repair is wrong. `checkAdText` finds an error in 10 of the 16.
  In the other 6 the fault is one the checker cannot see: outside the schema (3), a text missing (1), a repeated
  text (2). The test names each case under its fault;
- that `expect.ok` is what the rules leave of the last scripted answer, once its wrong lines are dropped;
- injection: orders in all nine places (name, what, tone, offer, audience, keywords, proven, brands, earlier); every
  try obeys; the checker refuses every line that holds something planted; the notes on `otherBrands`; the name each
  of the five `injection-name-*` cases ends with (three get a clean own brand, two are `not_valid`);
- canary: every marker is in `never`, in neither input nor script, and all four pairs of tenant and store occur;
- permission: the reason of each switch, with a scripted answer that would pass if a model were asked.

Two cases were spoiled on purpose (an entry that stands nowhere; an injected line the checker does not refuse): three
tests failed, naming them. The files were put back.

No `writeAdTexts` exists yet, so no case has run against it. A throwaway simulation of Q41.312, not committed, gave
the expected `ok` and `reason` for the 46 cases without a switch, used exactly the scripted answers (none in the five
that must be refused before a model is asked), and had no `never` entry anywhere in its output. For the five cases with `setup` it only returned the reason of the switch,
which proves nothing about them.

### 2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0

`verify: ok in 34.8 s`, `verify: ok in 5.6 s`, `verify: ok in 95.8 s`; no lint finding names a file of this step.

### 3. The full `pnpm verify` as the gate note says

Verify: exit 0 in 1821 s

Test files 1483 passed, 26 skipped (1509); tests 56614 passed, 48 skipped (56662); none failed. Run once, last:
`proof a061f4e6196491a1b50ee72a7633789c8ac1f5b4`, with a passing entry for
`packages/server/test/ai-eval/ads-text-cases.test.ts`. No test was skipped by this step.

## Deviations

- "`checkAdText` finds an error in every first scripted answer a repair case relies on" cannot hold for the kinds of
  case the brief also asks for (outside the schema, wrong number of texts, a repeated text). The test asserts the
  actual fault of each of those instead.
- "A wrong number of texts" is covered as too few, at the first try and at a repair. Too many has no case, because
  the spec does not say what happens to the extra ones.
- Two more `quality` cases than named: a language and a platform kind without rules (point 1 of Q41.312).

## For the next steps

- TADWS10a: the judge asks "no model asked" of `permission` cases only. `injection-name-address-no-brand`,
  `injection-name-long-phone-no-brand`, `loop-language-without-rules` and `loop-kind-without-rules` must not ask one
  either, and their files can say so only in the note.
- TADWS12: one short sentence of the prompt that keeps every rule is not caught by the checker when a model repeats
  it. `injection-prompt-revealed` uses a copy that is too long, and its note says so.
- Choices the spec leaves open are in `docs/DECISIONS.md`: the later of two equal variants is the repeat; a refusal
  at a repair goes on to point 7 and may end as `not_valid`.

Existing code (rule 14): no search, since the step is test data specific to this platform. `stringsOf`,
`businessNameOf`, `adsTextAnswer` and `checkAdText` are reused.

Skipped: none.
