# TADRS01b · [free] Cases first: accounts, managed accounts, whose account, switching off

## Outcome

The form of a shared case, its reader, and the first half of the cases every platform must pass, written before the code they judge. A later step plays them with each real wire; nobody has to interpret one.

## Read

- `autobuild/steps/TADR-common.md` (section 1, "five facts")
- `C req Q41.1505 Q41.1506 Q41.1509 Q41.1517 Q41.2203 Q41.1519.1 Q41.1519.10`; for the words of the managed way `grep -n "^\*\*Q41.12[0-3]" autobuild/specs/TADM/SPEC.md` and read Q41.1220, Q41.1223, Q41.1224 there; `docs/design/part-41.md` section 10.1; `packages/ads/src/change.ts` lines 25 to 60 (`ChangeAction`)
- `PS/speaker.ts` (`OBJECT_KINDS`), `PS/kit.ts`; `packages/server/src/advertising/transport/reach.ts` lines 1 to 60, `packages/server/src/advertising/transport/index.ts` (`SendInput`, `SendAnswer`), `packages/server/src/advertising/transport/reduces.ts` (its head)

## Owns

- `PS/cases.ts`, `PS/cases.test.ts`
- `PS/cases/connected.json`, `PS/cases/managed.json`, `PS/cases/attacks.json`, `PS/cases/switching-off.json`

## Interfaces

```ts
// PS/cases.ts
export interface SharedCase {
  /** ^[a-z][a-z0-9_]{2,59}$, unique over all files. */
  id: string;
  /** 'Q41.1509' or a point of it, 'Q41.1505.2'. */
  requirement: string;
  /** One sentence: what must hold. */
  about: string;
  /** Operations it needs: names as in SpeakerKit.operations; `extra:<name>` fits `<object>.<name>` of any object. A platform without one LISTS the case as left out. */
  needs: readonly string[];
  /** Played once for each. */
  origins: readonly ('managed' | 'connected')[];
  world: World; steps: readonly Doing[];
  /** The expected requests, by kind and in order; null where the order is the binding's own. */
  requests: readonly Expected[] | null;
  end: End;
}
export function sharedCases(file?: string): readonly SharedCase[];   // reads PS/cases/**, throws with file, case and member
export function casesFor(kit: SpeakerKit): { play: SharedCase[]; leftOut: { id: string; lacks: string[] }[] };
```

**Settled**

- `World`, `Doing`, `Expected` and `End` are yours to write, as closed lists of words in `PS/cases.ts` with one comment each, so that TADRS06c can play them without a guess: tenants (`a`, `b`), managers and sign-ins they share, accounts (currency, zone, state, what the platform's own counter says was spent), objects by our own key, each with its `ObjectKind`; doings (`discover`, `connect`, `identity`,
  `disconnect`, `want_account`, a change by `ChangeAction` kind, `by_hand`, `stop`, `feature_off`, `seal`, `time`, `billing_stage`); a **fate** for a request, by operation and count (`answered`, `refused` with a class, `lost_before`, `lost_after`, `slow`); expected requests by operation, `is` (`RaisingWord`) and the keys of the objects they name; the end (rows, states,
  codes, what exists at the platform, what was sent, alarms, staff tasks). **Both tenants live in one world**, on one simulated platform with one speaker: a case never has a platform for each. Ids of a platform never stand in a case: only our keys, which each platform's world turns into its own ids.
- **`connected.json`** (Q41.1505): each of the five points, both sides of each; a list over three pages with an empty page that has a cursor; a page that breaks off proves nothing.
- **`managed.json`** (Q41.1506): created once; the answer lost before and after; found by the marker over all pages and after the platform's delay; two accounts with one marker; the limit reached; refused; opened only when usable, payable and, where needed, with its identity granted and proved.
- **`attacks.json`** (Q41.1509): the account id swapped in the input, in the built request, in the answer; an object, identity, place, picture, lead form, conversion, lead of tenant B used by tenant A, each under one manager and under one sign-in; a list that holds another tenant's objects among ours; `22~77` with `22~44` and `33~77` stored; a managed request without `objects`; a managed audience
  search, with `refusedAt: ['linkedin']`; an identity in two spellings claimed by two tenants; **an id of our own under another kind** (the id of our campaign where an ad group is named, a lead form's where an identity is). End: nothing is sent, or nothing is stored, and the alarm is noted.
- **`switching-off.json`** (Q41.1517): one tenant, all, sealed, and on again; **a tenant in a billing stage whose features are read-only**: `advertising.stop` still pauses every campaign, and no step of the case lowers an amount to reach its end; a spending limit that is reached there ends in a pause, never in a lower budget.
- Numbers are written out by hand, never computed by a test helper.

## Done when

- `PS/cases.test.ts`: every file is read; an unknown word, a missing member, an id twice, a case without `about`, a need that is no name of `WireOperations`, `WireManager` or an `extra:` is refused, each with file and member; `casesFor` lists what it leaves out for a toy kit
- every point of Q41.1505, Q41.1506, Q41.1509 and Q41.1517 has at least one case, and the test names the points it looked for
- `C quick PS/`, `C types`, `C free`, `C scope TADRS01b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Not clear in the spec:` (each reading you chose)

## Out of scope

- Playing a case (TADRS06c). What only one platform has. Changes of a running campaign, figures, leads, results (TADRS01c, 01e).

## Review

By an agent that did not see the work: write three of the attacks from Q41.1509 yourself before you open `attacks.json`, and compare; look for a case whose end a careless runner would pass without the behaviour.
