// Q41.1508, 2: the list names every operation the binding can name, and says of each what it can do
// to the spending. The words are written out here a second time, from the spec.
import { linkedinAds, wire } from '@erp/ads-wire-linkedin';
import { describe, expect, it } from 'vitest';
import { raising } from '../../../../src/advertising/platforms/linkedin/raising.ts';

type Listed = Readonly<Record<string, { is: string; why: string }>>;

const operations = new Map(Object.entries({ ...wire.operations, ...linkedinAds }));
const RAISES = ['setStatus', 'setBudget', 'setEndDay', 'setRun', 'setGroupTotal'];
const LOWERS = ['deleteDraft'];

const wordOf = (name: string) => {
  if (RAISES.includes(name)) return 'raises';
  if (LOWERS.includes(name)) return 'lowers';
  // What the wire calls a change is one; the rest asks.
  return operations.get(name)?.effect === 'change' ? 'setup' : 'read';
};

/** What is wrong with a list, by name of the operation. */
function faults(list: Listed): string[] {
  const names = new Set([...operations.keys(), ...Object.keys(list)]);
  return [...names].filter((name) => {
    const line = Object.hasOwn(list, name) ? list[name] : undefined;
    if (line === undefined || !operations.has(name)) return true;
    return line.is !== wordOf(name) || line.why.trim() === '';
  });
}

describe('the raising list', () => {
  it('names the 23 operations of the wire and the seven extras, each with its word', () => {
    expect(Object.keys(wire.operations)).toHaveLength(23);
    expect(Object.keys(linkedinAds)).toHaveLength(7);
    expect(operations.size).toBe(30);
    expect(faults(raising)).toEqual([]);
    expect(Object.keys(raising)).toHaveLength(30);
  });

  it('calls only a change of the wire a change, and sets up what makes or ties something', () => {
    const by = (word: string) => Object.keys(raising).filter((name) => raising[name]?.is === word);
    expect(by('raises').sort()).toEqual([...RAISES].sort());
    expect(by('lowers')).toEqual(LOWERS);
    const setup = ['createCampaign', 'createAdGroup', 'createAd', 'createLeadForm', 'setBid'];
    setup.push('createConversion', 'startImageUpload', 'uploadImage', 'tieConversion');
    expect(by('setup').sort()).toEqual([...setup, 'sendResults'].sort());
    for (const name of by('read')) expect(operations.get(name)?.effect, name).toBe('read');
  });

  it('finds a line that is missing', () => {
    for (const name of operations.keys()) {
      const { [name]: _gone, ...rest } = raising;
      expect(faults(rest)).toEqual([name]);
    }
  });

  it('finds a line too many, those of the manager too', () => {
    const manager = Object.keys(wire.manager ?? {});
    expect(manager).toHaveLength(5);
    for (const name of [...manager, 'manager.createAccount', 'openGroup']) {
      expect(faults({ ...raising, [name]: { is: 'read', why: 'x' } })).toEqual([name]);
    }
  });

  it('finds a wrong word at every line, and a reason that is empty', () => {
    for (const name of operations.keys()) {
      for (const is of ['read', 'setup', 'lowers', 'raises', '']) {
        const list = { ...raising, [name]: { is, why: 'x' } };
        expect(faults(list), `${name} ${is}`).toEqual(is === raising[name]?.is ? [] : [name]);
      }
      expect(faults({ ...raising, [name]: { is: wordOf(name), why: ' ' } })).toEqual([name]);
    }
  });
});
