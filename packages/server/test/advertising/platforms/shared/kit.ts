// What a binding hands to the shared frame: `test/advertising/platforms/<platform>/kit.ts` exports it as
// `kit`. Types only.
import type { BuiltAdsPlatform } from '../../../../src/advertising/transport/platforms.ts';
import type { WireOperation } from '../../../../src/advertising/transport/wire-types.ts';
import type { Heard, Json, Speaker, SpeakerLook, SpeakerTraits } from './speaker.ts';

export type AnyOperation = WireOperation<unknown, unknown>;

export interface SpeakerKit {
  platform: BuiltAdsPlatform;
  /** Called anew for every simulated world: a speaker may keep tasks, events and counts. */
  makeSpeaker(look: SpeakerLook, traits: SpeakerTraits): Speaker;
  /** The traits it knows. Names all platforms share: `batchNamesNothing`, `repeatCountsTwice`. */
  traits: readonly string[];
  /**
   * The wire's by name, `manager.<name>`, and those beside the wire as `<object>.<name>`
   * (`tiktokAds.readSpendByCountry`). These are the names of the contract (`names.ts`); `sameRequest`
   * uses them too.
   */
  operations: ReadonlyMap<string, AnyOperation>;
  /** Two operations, one request: asked for as the first name, heard as the second. */
  sameRequest: Readonly<Record<string, string>>;
  /** Adds the platform's own words to a value of the simulated platform before `say` gets it. */
  dress?(heard: Heard, value: Json, look: SpeakerLook): Json;
  faults: readonly PlantedFault[];
}

/** A mistake put in on purpose, which the named readings must find. */
export interface PlantedFault<Kit = SpeakerKit> {
  /** ^[a-z][a-z0-9_]{2,39}$, unique at the platform. */
  name: string;
  at: 'wire' | 'speaker' | 'binding' | 'core';
  /** The readings that must find it: 'KAD26', … */
  kpis: readonly string[];
  /** The kit with the mistake, or a seam of the core switched on; `undo` takes that back. */
  plant(kit: Kit): { kit: Kit; undo?(): void };
}
