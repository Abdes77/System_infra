// Runs in the browser project. The dependencies work without Node's `Buffer`: it is taken away
// before they are loaded.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let parse: typeof import('csv-parse/browser/esm/sync').parse;
let sha256: typeof import('@noble/hashes/sha2.js').sha256;
let bytesToHex: typeof import('@noble/hashes/utils.js').bytesToHex;
let fflate: typeof import('fflate');

beforeAll(async () => {
  vi.stubGlobal('Buffer', undefined);
  ({ parse } = await import('csv-parse/browser/esm/sync'));
  ({ sha256 } = await import('@noble/hashes/sha2.js'));
  ({ bytesToHex } = await import('@noble/hashes/utils.js'));
  fflate = await import('fflate');
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('dependencies without Buffer', () => {
  it('parses a quoted thousands separator with csv-parse', () => {
    expect(typeof globalThis.Buffer).toBe('undefined');
    const rows = parse('Campaign,Spend\r\nOne,"1,234.50"\r\n', { columns: true });
    expect(rows).toEqual([{ Campaign: 'One', Spend: '1,234.50' }]);
  });

  it('hashes with @noble/hashes', () => {
    expect(typeof globalThis.Buffer).toBe('undefined');
    expect(bytesToHex(sha256(new TextEncoder().encode('abc')))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('unpacks a few bytes with fflate', () => {
    expect(typeof globalThis.Buffer).toBe('undefined');
    const zipped = fflate.zipSync({ 'a.csv': fflate.strToU8('a,b\n1,2\n') });
    const unpacked = fflate.unzipSync(zipped);
    expect(fflate.strFromU8(unpacked['a.csv'] as Uint8Array)).toBe('a,b\n1,2\n');
  });
});
