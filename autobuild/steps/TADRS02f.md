# TADRS02f · [free] The speaker's check: a mistake at every member

## Outcome

The check of TADRS02c and 02d is itself tested, at each platform: one mistake after another is put into every member of what is sent and answered, and whatever nobody notices is named. Fixtures alone let mistakes through: at Meta a wrong unit in four operations and a lost page passed, because no recorded answer held an amount or a second page there.

## Read

- `autobuild/handoff/TADR/MERGE-30DEC.md`: what the wires in this checkout have since the merge of `main`; it wins over an older number or name below
- `autobuild/steps/TADR-common.md`; `C req Q41.1504 Q41.2204`; `PS/speaker-check.ts`, `PS/check/`, `PS/toy/`, `PS/speaker.ts`
- never to copy: points 18 to 20 of the section "For TADR" in `git show c42015d12:autobuild/reports/TADF2S04b.md`

## Owns

- `PS/blind-spots.ts`, `PS/blind-spots.test.ts`, `PS/toy/**`
- `PS/speaker-check.ts`, `PS/check/*.ts` (repairs only, each named in the report)

## Interfaces and what is settled

```ts
export interface BlindSpotSubject extends SayingSubject {
  /** Members of a request or an answer that nothing of ours reads: by operation, with the reason. */
  unread: Readonly<Record<string, readonly { path: string; reason: string }[]>>;
}
/** One sentence for each: operation, where (request, answer, error), path, which mistake. None: every mistake is noticed or listed. */
export function blindSpots(subject: BlindSpotSubject): string[];
```

- **Four mistakes**, one at a time, never two together: a member renamed; an amount times 10 and times 100; the next page dropped; an id exchanged for another of the same form.
- **At every member that can have it**: of the request the operation builds (body, query, path, headers of the platform; never the header of the token), of every recorded answer and every entry of `given`, **and of every error** (`errors` and the recorded `error*` fixtures: class, outcome, message, blamed field, wait). A CSV is spoiled by its columns.
- **Noticed** means: `hearingProblems` or `sayingProblems` finds something with the spoiled text in place of the right one, or the speaker throws. Unnoticed is a blind spot unless `unread` names it. An entry of `unread` that is noticed all the same, or fits no member, is a finding, as is one without a reason.
- **An operation nobody probed**: one whose value can hold an amount, a day, a list or a state, without a fixture or a `given` entry that really holds one (not 0, not empty, for a list with a next page), is a finding that names the member.
- What an amount, a page's cursor or an id is, comes from the comparison of input or value with the text, never from a member's name alone; the kit's `changed` rules count.
- **It cannot see two things, and says so in its head**: a `findByMarker` that no longer compares (the marker does not leave: the fault `marker_not_compared` of TADRS07b), and whose object an exchanged id is (a world with two tenants: TADRS06b and KAD27).
- The number of mistakes tried is returned beside the findings or printed once, so that a check that tried none cannot pass: 0 tried for an operation is a finding.

## Done when

- `blind-spots.test.ts`: the toy passes, with at least one mistake tried at each of its operations and errors; **planted, each found**: a fixture's amount set to 0; the second page taken out of `given`; an error whose wait nobody compares; a needless `unread` entry; an operation without any probe
- the tests of TADRS02c and 02d pass unchanged
- the test ends in under 5 s, and the report says how many mistakes a second it tries, so that a binding with 700 fixtures knows its time (`Seconds:`)
- `C quick PS/`, `C types`, `C free`, `C scope TADRS02f` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Planted:`, `Seconds:`

## Out of scope

- A real platform's lists; a mistake in the binding or the core (KAD26 to KAD28).

## Review

By an agent that did not see the work: spoil three members of the toy by hand and see whether the function names exactly them; look for a member it never touches.
