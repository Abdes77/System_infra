# TADRS02d · [free] The speaker's check: what is said, and errors

## Outcome

The other half: each answer a speaker gives has the form of a recorded one and is read back by the real wire as what was given; each error is read with the class **and** the outcome the platform means.

## Read

- `autobuild/handoff/TADR/MERGE-30DEC.md`: what the wires in this checkout have since the merge of `main`; it wins over an older number or name below
- `autobuild/steps/TADR-common.md`; `C req Q41.1504 Q41.1510`; `PS/speaker-check.ts`, `PS/check/`, `PS/toy/`, `PS/fixtures.ts`
- never to copy: the parts `sayProblems`, `errorProblems`, `lostProblems` of `git show origin/claude/final-build-tadl2:packages/server/test/advertising/platforms/linkedin/fixture-check.ts`; `checkFile` of `git show origin/claude/final-build-tadt2:packages/server/test/advertising/platforms/tiktok/fixture-check.ts`

## Owns

- `PS/speaker-check.ts`, `PS/check/*.ts`, `PS/saying.test.ts`, `PS/toy/**`
- `PS/speaker.ts`, `PS/kit.ts` (only an optional member that turns out to be missing; `Shared types changed:` in the report)

## Interfaces

```ts
export interface SayingSubject extends HearingSubject {
  /** PROBES: values the platform gives beside those of the `answer*` fixtures, so that no operation rests on what happened to be recorded. `reads`: what the wire must read, where that is not the value. */
  given: readonly { name: string; operation: string; ctx?: Partial<WireContext>; input: Readonly<Record<string, unknown>>; value: Json; reads?: Json; received?: number }[];
  /** Members of a value that no answer carries: paths by operation, held to the rules of `unheard`. */
  lost: Readonly<Record<string, readonly string[]>>;
  /** What the platform's codes mean, at each operation they are said at. */
  errors: readonly {
    operation: string; code: string; class: WireErrorClass; outcome: WireError['outcome'];
    /** The platform's own message as the wire must give it on; the field it blames; the wait it names. Field or wait left out: the wire must give null. */
    message?: string; field?: string; retryAfterMs?: number;
  }[];
  /** A body that is no JSON, as a value whose members and types are compared. Default: JSON, and CSV by `csvForm`. */
  formOf?(operation: string, response: WireResponse): unknown;
}
export function sayingProblems(subject: SayingSubject): string[];
/** The names of the header row, in order; `own`: how many are the platform's, the rest are the customer's questions. */
export function csvForm(text: string, own?: number): { columns: string[] };
```

**Settled**

- For every `answer*` fixture and every entry of `given`: hear the request, `say`, compare the form with the recorded answers of that operation and status (names, types; what all recorded ones have must be there; a member none has is a finding; ids that are names of members count as one), then `parse` with the real operation and compare with the value less `lost`.
- **Errors.** For each entry of `errors`: `say` the code (with its `field` and `retryAfterMs`), compare the form with one recorded `error*` fixture as a whole (not with several together), then `parse` and compare **class, outcome, message, field and wait**. An entry without `message` whose recorded fixture has one is a finding. A 5xx that is read as `not_applied` is a finding: the core would send the change again. A code nobody knows must make `say` throw. An operation without an error is a finding.
- `lost` must be needed and must not stand in the answer.
- CSV: the header row alone is compared, `own` columns by name and order. An archive is unpacked by the platform's `formOf`; `fflate` is in the server's development packages.
- `received` goes to `say` as it stands; what the wire reads from a count that differs stands in `reads`.
- An answer with an end day is said once more for an account east of UTC (`Asia/Tokyo`): the end of a day said in UTC by mistake is read as the same day in the west.
- From the review of TADRS02b (`autobuild/reports/TADRS02b.review.md`): a refusal among the recorded fixtures is recognised by `error !== null`, never by `kind` (three `answer` files hold an error, nine `error-*` files hold a value). Four Google fixtures lack `ad_group_criterion.negative`, which the wire reads: they are named with the reason in `PS/fixtures.test.ts`, and are not made to fit.

## Done when

- `PS/saying.test.ts`: the toy passes; **six broken speakers and three broken wires** (a wire that drops the blamed field, one that writes a message of its own, one that loses the wait; a member renamed; an amount as text; a cursor dropped; a CSV with two columns swapped; an error with the form of an answer; a 5xx the wire reads as `not_applied`) are each found
- with TADRS02c at least ten broken speakers in all, one for each rule of Q41.2204, each found
- the tests of TADRS02c pass unchanged
- `C quick PS/`, `C types`, `C free`, `C scope TADRS02d` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Covers:` (as in TADRS02c, for `lost.json`, the codes table, `given`, CSV)

## Out of scope

- A run against a simulated platform (TADRS06b, 06c).

## Review

By an agent that did not see the work: a speaker that answers every request with the first recorded answer must not pass; try it.
