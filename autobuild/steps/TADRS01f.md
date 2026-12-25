# TADRS01f · [free] The shared types, completed

## Outcome

What the tracks of Meta and LinkedIn and the plan of TADS showed to be missing in the shared types is there, before the first step uses them: a failed answer can name a wait and a field, an id says what kind of object it is, the look answers three more questions,
and one table turns a track's bare names into the names of the contract. Everything is added, nothing is renamed; a member a binding may lack is optional.

## Read

- `autobuild/steps/TADR-common.md`; `PS/speaker.ts`, `PS/kit.ts`, `PS/shared-types.test.ts`, `P/raising-list.ts`; `autobuild/reports/TADRS01a.review.md` ("Corrections to `Fits:`")
- to see that the types fit, never to copy: `git show c42015d12:packages/server/test/advertising/platforms/meta/speaker/{look,types}.ts` (one path at a time), `git show cd34e15db:autobuild/steps/TADS-part-a.md` (`grep -n ObjectIdKind`); the two tracks' branches as in TADRS01a's brief. When a commit is not here: `git fetch origin claude/final-build-tadf2 claude/final-build-tads-e`

## Owns

- `PS/speaker.ts`, `PS/kit.ts`, `PS/names.ts`, `PS/shared-types.test.ts`

## Interfaces

```ts
// PS/speaker.ts: added
/** What an id names. The same 19 words as TADS plans for the ids of a step; TADRS04 compares them, then the type comes from there. */
export const OBJECT_KINDS = ['campaign', 'ad_group', 'ad', 'keyword', 'lead_form', 'conversion', 'identity', 'place', 'target', 'image', 'video', 'dataset', 'lead', 'report', 'task',
  'billing_setup', 'account_budget', 'extension', 'call_to_action'] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];
// Heard
  /** One word for each entry of `objectIds`, in its order. Left out: the speaker does not say. */
  objectKinds?: readonly ObjectKind[];
// SayResult, the failed form: `code` alone stays right
  | { ok: false; code: string; /** The wait the platform names; null: it names none. */ retryAfterMs?: number | null; /** The field it blames. */ field?: string }
// AccountFacts
  /** The platform's own counter of what the account spent, also without a limit. It can start anew, and it is no figure to book by. */
  spentMinor?: number;
// SpeakerLook: optional for the giver; a speaker that needs a missing one throws and names it
  /** Whether an ad shows a video: its link then stands in another place. Left out: none does. */
  isVideo?(adId: string): boolean;
  /** The Pages of customers a business may use, and those it asked for and waits for: always all of them. */
  clientPages?(managerId: string): { granted: readonly string[]; asked: readonly string[] } | null;

// PS/names.ts
/** Bare name to the contract's name: `{ readState: 'linkedinAds.readState' }`. */
export type ContractNames = Readonly<Record<string, string>>;
/** The same speaker under the contract's names: what it hears gets them, `refusalOf` and `say` give it its own back. A name that is not in the table passes as it is. Two bare names with one contract name throw. */
export function withContractNames(speaker: Speaker, names: ContractNames): Speaker;
```

**Settled**

- **The names of the contract have the prefix**: `linkedinAds.readState`, `metaAds.readDsaDefaults`, `metaInstagram.createPageInstagram`, `manager.createAccount`. `kit.operations`, `sameRequest`, `raising`, fixtures and lists of the check use them. A track that built its speaker with bare names keeps it and wraps it with
  `withContractNames`; its `raising.ts`, which is product code, writes the full names itself. The reader of fixtures (TADRS02b) takes the same table for folders.
- **Sentences that go into the comments**, because every speaker and TADRS06b build on them: the look is that of the *whole* simulated platform, with the objects of both tenants; a speaker refuses (throws) what `Heard` cannot pass on (chosen fields, a state a list is narrowed to), and a page size of its own is no such thing; `objectIds` of something new holds what it
  is made below, then the identity; a search by a marker the request does not carry is answered with all objects of the kind, archived ones too, deleted ones never; ids and places come back in the platform's own form; a bid or an amount may be heard at another operation than the one it was put in at, and then the lists of the check say where.
- **Not added, and why**: `limit` in `Heard` (no run needs it: the simulated platform chooses its page size); `capCounter` in `SpeakerKit` (it is a member of the binding, which a kit hands over as `entry.binding` from TADRS06b on).
- `isUsPlace`, `entry` and everything of `AdsBinding` stay out: not in `main`.

## Done when

- `shared-types.test.ts`: the toy kit and speaker of TADRS01a compile unchanged; one that uses every new member compiles; `@ts-expect-error` for an unknown kind, a wait as text, a field that is null; the 19 kinds, word by word and each once
- `withContractNames`: heard, refused and said under the full name, the speaker sees its own; `counted` and `platform` pass; a name outside the table passes; the double name throws; the given speaker is not changed
- with a file below `.tmp/` that quotes the public signatures of the three speakers as they stand today, `tsc` finds no error; `raisingProblems` over LinkedIn's list with full names finds nothing (`Fits:` for each of the three, names included)
- `C quick PS/`, `C types`, `C free`, `C scope TADRS01f` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Fits:`, `Shared types changed:`

## Out of scope

- A use of the new members: the cases (TADRS01b on), the check (TADRS02c, 02d, 02f), the frame (TADRS06b).

## Review

By an agent that did not see the work: is every member really optional for a binding that lacks it, and does no comment promise what the frame cannot give?
