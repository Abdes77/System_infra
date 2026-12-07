// newId(): a UUID version 7 (RFC 9562) built with Web Crypto only, so the browser creates
// record ids too. 48 bits of milliseconds, then a 12-bit counter that keeps ids made in the
// same millisecond in creation order, then 62 random bits.
let lastMs = 0;
let counter = 0;

const hex = (n: number, width: number): string => n.toString(16).padStart(width, '0');

export function newId(): string {
  const random = new Uint8Array(10);
  crypto.getRandomValues(random);
  const rnd = (i: number): number => random[i] ?? 0;

  let ms = Date.now();
  if (ms > lastMs) {
    lastMs = ms;
    // Start below the middle of the counter range so a burst has room to count up.
    counter = ((rnd(8) << 8) | rnd(9)) & 0x7ff;
  } else {
    // Same millisecond, or the clock stepped back: keep the last time and count on.
    ms = lastMs;
    counter += 1;
    if (counter > 0xfff) {
      lastMs += 1;
      ms = lastMs;
      counter = 0;
    }
  }

  const time = hex(ms, 12);
  const variant = (rnd(0) & 0x3f) | 0x80;
  const tail = [1, 2, 3, 4, 5, 6, 7].map((i) => hex(rnd(i), 2)).join('');
  return `${time.slice(0, 8)}-${time.slice(8)}-7${hex(counter, 3)}-${hex(variant, 2)}${tail.slice(0, 2)}-${tail.slice(2)}`;
}
