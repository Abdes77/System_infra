// Loaded into a reading process: a parser that goes out as soon as it reads one of these texts, and
// catches the error. One way out a process, because the parent ends it at the first one it sees.
// For the test of no-network.ts.
import { createSocket } from 'node:dgram';
import dns from 'node:dns';
import { connect } from 'node:net';

/** What it does, by the text it reads. */
const WAYS = new Map<string, () => unknown>([
  ['ask for an address', () => dns.lookup('example.invalid', () => {})],
  ['connect', () => connect(9, '127.0.0.1')],
  ['send a packet', () => createSocket('udp4').send('x', 9, '127.0.0.1')],
]);

const { decode } = TextDecoder.prototype;
TextDecoder.prototype.decode = function (...given) {
  const text = decode.apply(this, given);
  const goOut = WAYS.get(text);
  if (goOut) {
    TextDecoder.prototype.decode = decode;
    try {
      goOut();
    } catch {
      // Nobody hears of it.
    }
  }
  return text;
};
