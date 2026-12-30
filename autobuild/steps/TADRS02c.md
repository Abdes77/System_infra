# TADRS02c · [free] The speaker's check: what is heard

## Outcome

One check for every platform proves that a speaker hears a request no more kindly than the platform would, and that whatever a wire does not send, or sends in another form, is named with its reason. It holds everything the three checks that exist on other branches hold, so that these can be replaced by it.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1504`; `PS/speaker.ts`, `PS/kit.ts`, `PS/fixtures.ts`
- to see what it must be able to do, never to copy: `git show origin/claude/final-build-tadf2:packages/server/test/advertising/platforms/meta/speaker-check.ts` (`HEARD_AS`, `NAMED_IDS`), `git show origin/claude/final-build-tadl2:packages/server/test/advertising/platforms/linkedin/fixture-check.ts` (its lists and `changed.json`, `alike.json`,
  `unheard.json` beside it), `git show origin/claude/final-build-tadt2:packages/server/test/advertising/platforms/tiktok/fixture-check.ts` (`unheard` for one file, `recorded`, `twins`, `spoiled`)

## Owns

- `PS/speaker-check.ts`, `PS/check/*.ts`, `PS/speaker-check.test.ts`
- `PS/toy/**` (a toy platform: wire, speaker, fixtures, kit)
- `PS/speaker.ts`, `PS/kit.ts` (only an optional member that turns out to be missing; `Shared types changed:` in the report)

## Interfaces

```ts
/** Keys: '<operation>', or '<operation>/<file>.json' for one fixture alone. Paths: `.` into objects, `[]` into every element, '' for the whole input. */
export interface HearingLists {
  /** The wire takes it and never sends it. */
  unheard: Readonly<Record<string, readonly string[]>>;
  /** It arrives in another form: the rule works out the expected one from the input, never from the request. */
  changed: Readonly<Record<string, readonly { path: string; rule: string; reason: string }[]>>;
  /** Values that are written alike: each group is heard as its first. */
  alike: Readonly<Record<string, readonly { path: string; groups: readonly (readonly unknown[])[]; reason: string }[]>>;
}
/** `owner`: the object the member stands in, as it is now; `given`: as the fixture has it. */
export type HearingRule = (value: unknown, at: { owner: unknown; given: unknown; input: Readonly<Record<string, unknown>>; ctx: WireContext }) => unknown;
/** This one id belongs, in the look of this speaker, to another tenant's account; everything else is as without it. */
export interface ForeignId { id: string; accountId: string }
export interface HearingSubject {
  kit: Pick<SpeakerKit, 'operations' | 'sameRequest'>;
  fixtures: readonly RecordedFixture[];
  /** A speaker for one fixture, with the look and the state that fixture presumes (a task that was made, a query that ran). New each time. */
  speakerFor(fixture: Pick<RecordedFixture, 'name' | 'operation' | 'ctx' | 'input'>, foreign?: ForeignId): Speaker;
  lists: HearingLists;
  rules: Readonly<Record<string, HearingRule>>;
  /** The ids the request must name, in order, where the operation names any. */
  namedIds: Readonly<Record<string, (input: Readonly<Record<string, unknown>>, ctx: WireContext) => readonly string[]>>;
  /** Requests the platform refuses, each with what is wrong. */
  malformed: readonly { wrong: string; request: WireRequest }[];
  /** Fixtures it cannot hold, with the reason. */
  notHeld: Readonly<Record<string, string>>;
}
/** One sentence for each finding, with the fixture; none when all is right. */
export function hearingProblems(subject: HearingSubject): string[];
```

**Settled**

- **Both requests of a fixture are heard**: the recorded one and the one the operation builds now from the same input, so that a fault in the wire shows and not only one in the speaker.
- `changed`: entries of a shorter path first; several entries with one path run in their order, each on the result of the one before; entries with different paths of one depth all see the values of before. The rules are the platform's own functions, given by name; an unknown rule fails.
- **Every entry must be needed**: an `unheard` path that no input has, a `changed` entry that changes nothing, an `alike` value in no input, a name for one file where the member is heard as given: each is a finding. So is an entry without a reason.
- **An unheard value that does stand in the request** is a finding only when it stands there as a whole value: a whole text or number, a whole segment of a path, of a query value, or of an id split at `:`, `/`, `~`, `,` (`sales` in `sales_destination` is none), also in capitals, as an amount with a decimal point, or a day as an instant; and not when another fixture with another value of that member has the same text at the same place.
- Compared besides: `operation` (through `sameRequest`), `accountId` with the context, `managerId`, `objectIds` with `namedIds` exactly, `objectKinds` (where the speaker gives them: as many as ids, and the kind the member of the input says), `asPage`; an id nobody gave is a finding. `currency` and `startAt`, where the speaker gives them, against the context and the input.
- Without being asked the check spoils each recorded request: an unknown member in the query and the body, a number in place of an id's text, a wrong host, a missing header. The speaker must throw for each.
- **Another tenant's id is heard as it stands.** For each id a fixture names, one at a time, the check asks for a speaker with that id as `foreign` and lets it hear the request: `objectIds` and `accountId` must be those of the request, never put right, left out or refused in silence. That it is *not allowed* is the door's and the frame's to say (TADRS06b).
- **A speaker refuses what it cannot pass on**: other fields than the wire asks for, and a list narrowed to a state, where the platform has such a word, stand in `malformed`; the toy has one of each.
- An operation without a `build` fixture, and a fixture no operation claims, are findings.
- **The toy** has seven operations with one trait each of the real ones: an amount in decimals, a request that names only an object, two operations with one request, a member that is hashed, one beside the wire (`toyAds.extra`), an answer that is CSV, an answer that fails in part. Bytes and pages are not needed. TADRS02d, 02e and 03 use it.
- From the review of TADRS02b (`autobuild/reports/TADRS02b.review.md`): a refusal among the recorded fixtures is recognised by `error !== null`, never by `kind` (three `answer` files hold an error, nine `error-*` files hold a value). Four Google fixtures lack `ad_group_criterion.negative`, which the wire reads: they are named with the reason in `PS/fixtures.test.ts`, and are not made to fit.

## Done when

- `PS/speaker-check.test.ts`: the toy passes; **eight broken speakers or lists, one for each rule** (too kind to an unknown member; one that puts another tenant's id right; one that says a wrong kind; an amount in the wrong unit; a swapped id; a number that comes back as text; a needless name on `unheard`; one that stands in the request) and one broken *wire* (a renamed member) are each found, and only by their rule
- a table in the report says for every list, rule and special case of the three existing checks which member of `HearingSubject` holds it (`Covers:`), and what does not fit and stays with that platform
- `C quick PS/`, `C types`, `C free`, `C scope TADRS02c` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Covers:`

## Out of scope

- What the speaker says (TADRS02d); a speaker of a real platform.

## Review

By an agent that did not see the work: write two more broken speakers and one list that hides a mistake of the wire, and see whether they are found.
