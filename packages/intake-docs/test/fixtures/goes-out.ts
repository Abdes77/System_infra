// Loaded into a reading process: a parser that asks for the address of a host as soon as it reads
// the word "seen", and catches the error. For the test of no-network.ts.
import dns from 'node:dns';

const { decode } = TextDecoder.prototype;
TextDecoder.prototype.decode = function (...given) {
  const text = decode.apply(this, given);
  if (text === 'seen') {
    TextDecoder.prototype.decode = decode;
    try {
      dns.lookup('example.invalid', () => {});
    } catch {
      // Nobody hears of it.
    }
  }
  return text;
};
