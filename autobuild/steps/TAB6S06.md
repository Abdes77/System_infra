# TAB6S06 · What the AI may propose for a text

## Outcome

The kind `text` tells track TAB4 what could be tested, what a model may know of it and which form an answer must have (Q43.608). Nothing calls it until TAB4 is there.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md; packages/server/src/experiments/kinds.ts (`Proposer`); packages/server/src/experiments/kinds/{text.ts,text-rules.ts,text-in-use.ts}
- packages/server/test/experiments/text-cases/cases.ts (a few cases to feed `prepare` with)

## Owns

- packages/server/src/experiments/kinds/text-propose.ts (new), the member `propose` in text.ts
- packages/server/test/experiments/text-propose.test.ts (new)

## Interfaces

**Build what `Proposer` in packages/server/src/experiments/kinds.ts asks when this step runs. Do not change kinds.ts.** `git grep -n madeByStaff packages/server/src/experiments/kinds.ts` tells the two forms apart:

```ts
// Form 1: as TAB3 has it (eb3fc7780)            // Form 2: after TAB4S03a (found: madeByStaff)
about: string;                                    // the same
subjects(): Promise<string[]>;                    // subjects(read: Reader): Promise<string[]>
facts(subject: string): Promise<Json>;            // facts(read: Reader, subject: string): Promise<Json>
shape: ZodType;                                   // the same
prepare(content: Json):                           // prepare(read: Reader, content: Json, id: string):
  Promise<{ ref: string; content: Json }>;        //   Promise<{ ref: string }>
                                                  // madeByStaff?(read, content): Promise<boolean>
```

The difference is small on purpose, so keep it in one place: the work is in functions of your own that take the `PlatformApi` and give plain values, and `propose` only passes them on.

- **Where it reads**: form 1 `platformApi()`, form 2 `read.platform`, always the reader it was given.
- **`prepare`**: the same check and the same `ref` in both; form 1 also answers the content, **unchanged to the letter**; form 2 answers the `ref` alone. `id` is not needed: twice with one `id` gives the same `ref` and makes nothing, so "one thing" holds by itself. Say so in the comment.
- **`past`** (optional, planned as TAB4S03d): when kinds.ts has it, `textPast` as TAB6S05b left it in text.ts; when not, nothing, and the line `For TAB4:` says that the sample of `textGoals` (packages/server-admin/src/experiments/text-goals.ts) is what it needs.
- **`madeByStaff`**: left out. It is asked for the family `plan` only, and absent means no.
- The tests call `propose` in the form of the tree. If the interface is a third one, follow it when it is as near as these two and say so under `Settled details:`; else `STATUS: BLOCKED`.

What holds in both:

- Q43.608, quoted: "the model gets the built-in words of the group, the marks, the limits and earlier results, never a mail that was sent. `prepare` stores the version." The earlier results are added by TAB4 (its Q43.402), which also asks `checkFacts` for the act `use` before `prepare`. That `prepare` works out the `ref` instead of storing is settled in TAB6-common.md, difference 6: the words stand in the test's own row and are stored when they are put into use.
- `about`: two or three English sentences: what the mail is, who gets it, that a better wording is one after which more companies stay and pay, honestly: no pressure that is not true, no promise the built-in text does not make.
- `facts(subject)`: at most 8,000 characters as JSON: the group's plain name; for each key its part, the built-in words, the words in use when they differ, the marks that must stay, the lengths; the rules of Q43.604 in plain sentences. When other words than the built-in ones are in use, the facts say in one sentence: "A key you leave out is sent in the built-in words, not in those in use: repeat every word in use that shall stay." And, only then: "No key at all means the built-in words." **Nothing of a company, a person, a mail that was sent, or the staff's list.** It reads `platform_api.texts_in_use()` and nothing else. The group's key stands in it with the sentence that the answer's `group` must be exactly this one: a kind is not told the subject when an answer is checked, so an answer for the other group is stopped at `send` and at apply, not before.
- `shape`: a zod schema of `{ group, texts }`, `texts` with none to six keys, `{}` being the built-in words (a model never writes `builtIn`, and nothing adds it later: the content stays as it was checked), the six keys of either group, English only, strict, with the lengths; so an answer with another key or a hidden member does not pass. The marks and the rest are `faultsOfTexts`'s work.
- `prepare`: throws `ExperimentError('invalid')` with the codes as issues when `faultsOfTexts` finds something, or when the proposal would send what is in use already; else the `ref` of `textVersion(group, texts)`. **Size**: it also refuses (`text_size`) when the content of `textVersion(group, texts)`, which has `builtIn`, is over the engine's 16,384 bytes: such a wording could go into use, and then no further test of its group can be created. One case at 16,308 to 16,384 bytes. **The one rule for "already in use"**: the effective words (of each key: named, else built in; in every language of `EMAIL_LANGUAGES`) equal those of `textInUse`. So with a stored wording in use the built-in words are a good proposal, as `{}` or with keys that repeat them; with nothing stored they are refused. A key that repeats the built-in words is harmless and stays. `shape` judges none of this. No text in an error.
- `subjects`: both groups.

## Done when

- `pnpm test packages/server/test/experiments/text-propose.test.ts packages/server/test/experiments/text-kind.test.ts` passes: the facts of both groups (size, exact members, with other words in use); the shape for good answers, `texts: {}`, a missing `texts`, a foreign key, a further member, another language; `prepare` for each fault code of the cases; with nothing stored: `{}` and keys that repeat the built-in words are refused; with a stored wording in use: the same words, also with a further key that repeats the built-in text, are refused, and the built-in words are then a good proposal, as `{}` and named; a good one whose `ref` the kind's facts accept with that content, the content unchanged, the same call twice; the kind's facts for the act `use` with `proposal:<id>` and that content
- no table is read or written by any member but `texts_in_use()`, and what `past` reads (counted with a stand-in `PlatformApi` in the test); packages/server/src/experiments/kinds.ts is unchanged
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md); the report has `Verify:`, `Settled details:` and a line `For TAB4:` that names the form that was built (1 or 2) and what the other one needs

## For the reviewer

This step is read in the review of TAB6S09b: is anything of a company, a mail that was sent or the staff's list in `facts`? Can a proposal that changes nothing get through, or the way back to the built-in words be refused?

## Out of scope

- Asking a model, storing proposals, the budget (TAB4).
