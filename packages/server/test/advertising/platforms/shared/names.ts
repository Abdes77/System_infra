// The names of the contract have the prefix (`linkedinAds.readState`, `metaInstagram.createPageInstagram`,
// `manager.createAccount`): `kit.operations`, `sameRequest`, the lists of what raises, the fixtures and the
// lists of the check use them. A speaker that was built with bare names keeps them and is wrapped here.
import type { Heard, Speaker } from './speaker.ts';

/** Bare name to the contract's name: `{ readState: 'linkedinAds.readState' }`. */
export type ContractNames = Readonly<Record<string, string>>;

/**
 * The same speaker under the contract's names: what it hears gets them, `refusalOf` and `say` give it
 * its own back. A name that is not in the table passes as it is. Two bare names with one contract name
 * throw.
 */
export function withContractNames(speaker: Speaker, names: ContractNames): Speaker {
  // Maps, so that a name every object has (`constructor`) is not found in a table that lacks it.
  const full = new Map(Object.entries(names));
  const bare = new Map<string, string>();
  for (const [own, contract] of full) {
    const other = bare.get(contract);
    if (other !== undefined) throw new Error(`${other} and ${own} are both ${contract}`);
    bare.set(contract, own);
  }
  const renamed = (heard: Heard, by: ReadonlyMap<string, string>): Heard => {
    const operation = by.get(heard.operation);
    return operation === undefined ? heard : { ...heard, operation };
  };
  const out: Speaker = {
    platform: speaker.platform,
    hear: (request, at) => renamed(speaker.hear(request, at), full),
    say: (heard, result) => speaker.say(renamed(heard, bare), result),
  };
  // A member the speaker lacks stays absent. Each is called on the speaker itself.
  const { refusalOf, counted } = speaker;
  if (refusalOf) out.refusalOf = (heard) => refusalOf.call(speaker, renamed(heard, bare));
  if (counted) out.counted = () => counted.call(speaker);
  return out;
}
