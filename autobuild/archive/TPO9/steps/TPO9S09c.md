# TPO9S09c · Three findings of the first wire track

## Outcome

The shared contract `wireCases` catches the wrong wires named below, the check and the pretended networks agree with what
a Google button can really carry, and the sample wires read an unreadable 4xx as `src/wire.ts` asks.
A session that builds the Google wire (TPO12) read and ran these on commit 273a4355e. **They are claims, not verdicts:**
reproduce each first, as a test that is red. Where one is not a fault, change nothing for it and say why in the report.

## The three claims

1. `checkPost` and the pretended judge accept Google's button `call` together with a link, and `book` (or `learn_more`)
   without a link. The sample wire (`test/walk/google.ts`) then drops the link or the button silently, and without its
   `link_code` the post cannot be found again.
2. **The most important: four wire tracks rely on it.** `wireCases` (`src/stand-in/contract.ts`, `contract-beside.ts`,
   `sending.ts`) still passes when a wire
   - drops the link, or the picture;
   - sends an offer as a plain post;
   - never names a second page of a list;
   - puts a token into `error.code` (a secret in a log).
3. `test/walk/frame.ts`, `plainError`: 401, 404 and 429 with a body that cannot be read are read as "not sent", while
   `src/wire.ts` (comment of `WireErrorClass`) asks for `unclear`. No contract case catches it.

## Read

- `packages/posts/src/wire.ts`, `src/stand-in/` (all of it), `test/stand-in/`, `test/walk/`
- `packages/posts/src/check/choices.ts`, `src/rules/google_business.json`, `src/rules.ts`, `src/doc.ts` (issue codes)
- `docs/design/part-58.md`: the lines with `LEARN_MORE` and `Google, phone in a text`; the source pages the rule file names
- the last lines of `docs/DECISIONS.md` that begin `- TPO9S08a`, `- TPO9S08b`, `- TPO9S09`

## Owns

- `packages/posts/src/stand-in/`, `packages/posts/src/check/`, `packages/posts/src/check.ts`
- `packages/posts/src/rules/google_business.json` and `packages/posts/src/rules.ts` only if claim 1 needs a rule there
- `packages/posts/test/` (in `test/walk/` only what claim 1 or 3 needs)
- `tools/kpi/posts/` and `tools/kpi/test/posts.test.ts` where the generator or a planted fault has to follow
- lines at the end of `docs/DECISIONS.md`, each beginning `- TPO9S09c: `

## How

- **Claim 1.** Take the fact from Google's own page (address and day read in the rule file or the decision line); if it
  cannot be reached, say so and use what the rule file already holds. Repair the check and the pretended network each
  from the fact, not one from the other: they share no code on purpose. Use an issue code that exists. A post must never lose its link or button silently: it is
  refused before sending, with a place the screen can show. No wrong refusal of a post without a button.
- **Claim 2.** For each wrong wire a case in the contract, and in `test/stand-in/` a test that plants that wrong wire (a
  wrapper of the pretended wire) and expects the contract to fail by that case. What a case compares is what stands at the
  pretended network (`standing`, or another member of the stage that already exists) against what was sent. If a stage has
  to tell more than today, it is an **optional** member: a stage written before still compiles, and the case is left out
  only where the member is missing, with that said in its comment and in the text of `src/stand-in/contract.ts`. An offer is judged at Google only; a picture where the network takes
  one; a link where the plan of the network has one; a second page where the wire has a list.
  `error.code`: every error any case sees matches `^[a-z][a-z0-9_]{0,39}$` and holds neither the token nor any
  piece of the answer's own words; a case gives the wire an answer whose body and headers carry the token and strange text.
  A token that happens to match the pattern must be caught too.
- **Claim 3.** The samples answer `unclear` for a 4xx whose body cannot be read, 401, 404 and 429 too, and the contract has
  a case for these three statuses with an empty body and with one that is no JSON. If a network answers such a status
  without a body by its own page, that is a fact of its wire: name it in the decision line, do not weaken the case for all.
- Types change only by addition. No case, test or expectation is removed or loosened; no timeout raised.

## Done when

- Per claim: red first, then green; the report shows both, and lists every wrong wire planted with the case that catches it.
- The pretended wires of all networks pass all cases.
- The report has a line `Types and contract:` with what changed for a wire track, and whether a wire that was right before
  can turn red (which case, what it has to do).
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`, `node autobuild/steps/tpo9-checks.mjs plants`,
  `node tools/kpi/posts.mjs --only KPO3 --gate` (also with `--seed 7`), `pnpm test tools/kpi/test/posts.test.ts`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0. No full `pnpm verify` in this step.
  Never two vitest runs side by side.

## Out of scope

Any real wire; `packages/ads-*`; money formats; `docs/design`.
