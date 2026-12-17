// SHA-256 of a text, as lower-case hex: the fingerprint of the rollup definition hash
// (docs/design/part-32.md 2.7). Pure and browser-safe (no `node:crypto`), synchronous.
//
// Copied and reduced from noble-hashes 2.4.0 (https://github.com/paulmillr/noble-hashes,
// commit 663c2aeeffc308ac0cded59bd32f7c212adacfc2): `src/sha2.ts` (SHA256_K, the SHA2_32B
// compression), `src/_md.ts` (Chi, Maj, SHA256_IV, the Merkle-Damgard padding) and
// `src/utils.ts` (rotr, bytesToHex). Changes: one-shot over a whole message (no streaming class,
// no clone or destroy), state kept in a local array, input taken as text. See THIRD_PARTY.md.
//
// The MIT License (MIT)
//
// Copyright (c) 2022 Paul Miller (https://paulmillr.com)
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// THE SOFTWARE.

// Round constants (RFC 6234 5.1): the first 32 bits of the cube roots of the first 64 primes.
// biome-ignore format: a table
const SHA256_K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

// Initial state (RFC 6234 6.1): the first 32 bits of the square roots of the first eight primes.
// biome-ignore format: a table
const SHA256_IV = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

function rotr(word: number, shift: number): number {
  return (word << (32 - shift)) | (word >>> shift);
}

function Chi(a: number, b: number, c: number): number {
  return (a & b) ^ (~a & c);
}

function Maj(a: number, b: number, c: number): number {
  return (a & b) ^ (a & c) ^ (b & c);
}

/** Lower-case hex SHA-256 of the UTF-8 bytes of `text`. */
export function sha256Hex(text: string): string {
  const data = new TextEncoder().encode(text);
  // Padding: the bit '1', zeros, then the length in bits as a big-endian 64-bit number.
  const blocks = Math.ceil((data.length + 9) / 64);
  const buffer = new Uint8Array(blocks * 64);
  buffer.set(data);
  buffer[data.length] = 0b10000000;
  const view = new DataView(buffer.buffer);
  const bits = data.length * 8;
  view.setUint32(buffer.length - 8, Math.floor(bits / 0x100000000), false);
  view.setUint32(buffer.length - 4, bits >>> 0, false);

  const state = SHA256_IV.map((w) => w | 0);
  const W = new Uint32Array(64);
  for (let block = 0; block < blocks; block++) {
    let offset = block * 64;
    // Extend the first 16 words into the remaining 48 words of the message schedule.
    for (let i = 0; i < 16; i++, offset += 4) W[i] = view.getUint32(offset, false);
    for (let i = 16; i < 64; i++) {
      const W15 = W[i - 15] as number;
      const W2 = W[i - 2] as number;
      const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ (W15 >>> 3);
      const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ (W2 >>> 10);
      W[i] = (s1 + (W[i - 7] as number) + s0 + (W[i - 16] as number)) | 0;
    }
    // Compression function main loop, 64 rounds.
    let [A, B, C, D, E, F, G, H] = state as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    for (let i = 0; i < 64; i++) {
      const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
      const T1 = (H + sigma1 + Chi(E, F, G) + (SHA256_K[i] as number) + (W[i] as number)) | 0;
      const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
      const T2 = (sigma0 + Maj(A, B, C)) | 0;
      H = G;
      G = F;
      F = E;
      E = (D + T1) | 0;
      D = C;
      C = B;
      B = A;
      A = (T1 + T2) | 0;
    }
    // Add the compressed chunk to the current hash value.
    const next = [A, B, C, D, E, F, G, H];
    for (let i = 0; i < 8; i++) state[i] = ((state[i] as number) + (next[i] as number)) | 0;
  }
  let hex = '';
  for (const word of state) hex += (word >>> 0).toString(16).padStart(8, '0');
  return hex;
}
