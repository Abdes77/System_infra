# TADRS01a · [free] The shared types

## Outcome

The types five binding tracks import stand once and for all: what a speaker is, what the frame asks of a platform, how spending is classed, how spending by country looks, and how a fault is planted. Three speakers exist already on other branches
(Meta, LinkedIn, TikTok); each fits these types without a rewrite. An import test keeps every binding away from the door.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1503 Q41.1504 Q41.1508.1 Q41.1508.2`
- `packages/server/src/advertising/transport/wire-types.ts`, `packages/server/src/advertising/transport/platforms.ts`; `packages/server/test/advertising/transport/importers.test.ts` (how it reads imports)
- to see that the types fit, never to copy: `git fetch origin claude/final-build-tadf2 claude/final-build-tadl2 claude/final-build-tadt2`, then `git show origin/claude/final-build-tadf2:packages/server/test/advertising/platforms/meta/speaker/{types,look}.ts`,
  `...tadl2:packages/server/test/advertising/platforms/linkedin/speaker.ts`, `...tadl2:packages/server/src/advertising/platforms/linkedin/raising.ts`, `...tadt2:packages/server/test/advertising/platforms/tiktok/speaker.ts`

## Owns

- `PS/speaker.ts`, `PS/kit.ts`, `PS/shared-types.test.ts`, `PS/imports.ts`, `PS/imports.test.ts`
- `P/raising-list.ts`, `P/by-country.ts`

## Interfaces

```ts
// PS/speaker.ts (types only; AdsPlatform, WireRequest, WireResponse from src/advertising/transport/wire-types.ts)
export type Json = string | number | boolean | null | readonly Json[] | { readonly [name: string]: Json };
export interface Heard {
  operation: string; accountId: string | null; managerId: string | null; asPage: string | null;
  objectIds: readonly string[];
  /** Read back from the request alone. A member that is not there is unknown: not null and not "none". */
  input: Json;
  /** ISO code that stands beside an amount of the request. Left out: the speaker does not say. */
  currency?: string;
  /** UTC instant at which a new campaign or ad group begins, where the request names an exact time. */
  startAt?: string;
}
export type SayResult =
  /** `received`: how many results the platform counted in the whole request (sendResults). */
  | { ok: true; value: Json; received?: number }
  | { ok: false; code: string };
export interface Speaker {
  platform: AdsPlatform;
  hear(request: WireRequest, at: { asPage: string | null; now: string }): Heard;
  /** The platform's code when it refuses the request before it does anything, else null. */
  refusalOf?(heard: Heard): string | null;
  say(heard: Heard, result: SayResult): WireResponse;
  /** How often the platform counted each result, by `<conversionId> <key>`. */
  counted?(): ReadonlyMap<string, number>;
}
/** `digits`: decimals of our own minor unit. */
export interface AccountFacts { accountId: string; currency: string; digits: number; timeZone: string }
/** What the platform knows and a request does not say. Archived and deleted objects keep their owner. */
export interface SpeakerLook {
  account(id: string): AccountFacts | null;
  owner(objectId: string): AccountFacts | null;
  /** The Page of a lead form or an ad. */
  pageOf(objectId: string): string | null;
  /** Made by us, not by a person at the platform. */
  ours(objectId: string): boolean;
  now(): string;
}
export type SpeakerTraits = Readonly<Record<string, boolean>>;

// PS/kit.ts: what a binding hands to the frame, from `test/advertising/platforms/<platform>/kit.ts`, export `kit`
export type AnyOperation = WireOperation<unknown, unknown>;
export interface SpeakerKit {
  platform: BuiltAdsPlatform;
  /** Called anew for every simulated world: a speaker may keep tasks, events and counts. */
  makeSpeaker(look: SpeakerLook, traits: SpeakerTraits): Speaker;
  /** The traits it knows. Names all platforms share: `batchNamesNothing`, `repeatCountsTwice`. */
  traits: readonly string[];
  /** The wire's by name, `manager.<name>`, and those beside the wire as `<object>.<name>` (`tiktokAds.readSpendByCountry`). */
  operations: ReadonlyMap<string, AnyOperation>;
  /** Two operations, one request: asked for as the first name, heard as the second. */
  sameRequest: Readonly<Record<string, string>>;
  /** Adds the platform's own words to a value of the simulated platform before `say` gets it. */
  dress?(heard: Heard, value: Json, look: SpeakerLook): Json;
  faults: readonly PlantedFault[];
}
export interface PlantedFault<Kit = SpeakerKit> {
  /** ^[a-z][a-z0-9_]{2,39}$, unique at the platform. */
  name: string;
  at: 'wire' | 'speaker' | 'binding' | 'core';
  /** The readings that must find it: 'KAD26', … */
  kpis: readonly string[];
  /** The kit with the mistake, or a seam of the core switched on; `undo` takes that back. */
  plant(kit: Kit): { kit: Kit; undo?(): void };
}

// P/raising-list.ts (pure)
export type RaisingWord = 'read' | 'setup' | 'lowers' | 'raises';
/** Keys: names as in SpeakerKit.operations; `<name>:<value>` for one value of the input (`setStatus:paused`). */
export type RaisingList = Readonly<Record<string, { is: RaisingWord; why: string }>>;
/** The entry of `<name>:<value>`, else that of the name; null: missing, which nobody may read as harmless. */
export function raisingWord(list: RaisingList, name: string, value?: string): RaisingWord | null;
/** One sentence for each: an operation missing, an entry for none, `read` for a change or another word for a read, no reason, a value without its name. */
export function raisingProblems(list: RaisingList, operations: ReadonlyMap<string, 'read' | 'change'>): string[];

// P/by-country.ts (types only: a wire imports nothing of ours and gives these shapes)
/** `known`: a rate may be taken by `country`. */
export interface CountrySpend { country: string | null; day: string; spendMinor: number; known: boolean }
export interface DaySpend { day: string; countries: readonly { country: string; spendMinor: number }[]; /** Counted at the dearest rate. */ unassignedMinor: number; /** The rows are more than the account's figure. */ differs: boolean }

// PS/imports.ts
export function bindingImportProblems(file: string, text: string): string[];
```

**Settled**

- `Json` is readonly here, so that a speaker whose values are `Json` of `@erp/db` still fits. `raisingWord` for an unknown name is null.
- `BuiltAdsPlatform`, `WireOperation` and `WireContext` come from `transport/` as types. No copy of `wire.ts` is made.
- **The import rule** (Q41.1508, 1): a file below `P/<folder>/` imports no *value* of `advertising/transport/`, nothing of `core/send.ts`, `changes/`, `managed/door.ts` or `@erp/egress`; types are free (`import type`, `{ type X }`). A namespace, `export *`, `require` and a dynamic import count as values. Files directly in `P/` may
  take exactly the values `platformAvailable` and `managerOf` of `transport/index.ts` (readiness, TADRS05b), nothing else. The test walks every file that is there, and future folders with it.
- `importsOf` of `importers.test.ts` is not exported; write a small reader with `@swc/core` in `PS/imports.ts`, or move the function to a file both tests import, as you judge smaller. That test must keep every case.

## Done when

- `PS/shared-types.test.ts`: `raisingWord` and `raisingProblems`, each sentence once; a toy kit and speaker of ten lines satisfy the types; assignability is checked by types (`C types`)
- `PS/imports.test.ts`: the files that exist are clean; each forbidden form planted in a text is found, each allowed form is not
- with a file below `.tmp/` that imports your types and quotes the public signatures of the three speakers, `tsc` finds no error; the report says for each of the three what fits as it is and which optional member it will use (`Fits:`)
- `C quick PS/ packages/server/test/advertising/transport/importers.test.ts`, `C types`, `C free`, `C scope TADRS01a` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Fits:`

## Out of scope

- The check itself (TADRS02c, 02d), the frame that uses `dress`, traits and faults (TADRS06b), `AdsBinding` (TADS).
