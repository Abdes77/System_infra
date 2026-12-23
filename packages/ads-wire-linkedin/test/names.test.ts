// @vitest-environment node
// Q41.1022: at most 200 bytes, the marker always whole, no character cut.
import { describe, expect, it } from 'vitest';
import { fitName, hasMarker } from '../src/names.ts';

const bytes = (text: string) => Buffer.byteLength(text);
const END = ' [ab12]';
const ROOM = 200 - END.length;

describe('fitName', () => {
  it('leaves a name that fits', () => {
    for (const name of [`Roofers${END}`, END, `${'a'.repeat(ROOM)}${END}`]) {
      expect(fitName(name, 'ab12')).toBe(name);
    }
  });

  // One text, repeated to more than 200 bytes, is cut between two of its repeats.
  it.each(['a', 'é', '屋', '🏠', 'e\u0301', '👨‍👩‍👧', '🇩🇪'])('cuts %s whole', (character) => {
    for (const before of ['', 'x', 'xy', 'xyz']) {
      const name = fitName(`${before}${character.repeat(200)}${END}`, 'ab12');
      const repeats = Math.floor((ROOM - before.length) / bytes(character));
      expect(name).toBe(`${before}${character.repeat(repeats)}${END}`);
      expect(bytes(name)).toBeLessThanOrEqual(200);
      expect(name.isWellFormed()).toBe(true);
    }
  });

  it('refuses a name without its marker at the end, and a marker that is too long', () => {
    for (const name of ['Roofers', `Roofers${END} copy`, 'Roofers[ab12]', 'Roofers [AB12]', '']) {
      expect(() => fitName(name, 'ab12'), name).toThrow(TypeError);
      expect(hasMarker(name, 'ab12')).toBe(false);
    }
    expect(() => fitName('Roofers []', '')).toThrow(TypeError);
    expect(() => fitName(`a [${'m'.repeat(200)}]`, 'm'.repeat(200))).toThrow(TypeError);
    expect(hasMarker(`Roofers${END}`, 'ab12')).toBe(true);
  });
});
