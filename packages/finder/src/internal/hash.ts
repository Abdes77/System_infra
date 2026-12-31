// FNV-1a over the UTF-8 bytes of a text. These hashes find a change; they do not resist somebody
// who looks for a collision.

const encoder = new TextEncoder();

function fnv1a(text: string, offset: bigint, prime: bigint, bits: number): bigint {
  let hash = offset;
  for (const byte of encoder.encode(text)) {
    hash = BigInt.asUintN(bits, (hash ^ BigInt(byte)) * prime);
  }
  return hash;
}

export function fnv1a64(text: string): bigint {
  return fnv1a(text, 0xcbf29ce484222325n, 0x100000001b3n, 64);
}

/** 32 hex digits. */
export function fnv1a128Hex(text: string): string {
  const hash = fnv1a(text, 0x6c62272e07bb014262b821756295c58dn, 0x1000000000000000000013bn, 128);
  return hash.toString(16).padStart(32, '0');
}

/** The low 53 bits of `fnv1a64`, so a safe integer. */
export function hash53(text: string): number {
  return Number(BigInt.asUintN(53, fnv1a64(text)));
}
