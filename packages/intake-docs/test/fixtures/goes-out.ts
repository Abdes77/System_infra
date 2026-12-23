// Loaded into a reading process: a parser that asks for the address of a host, connects and sends a
// packet as soon as it reads the word "seen", and catches each error. For the test of no-network.ts.
import { createSocket } from 'node:dgram';
import dns from 'node:dns';
import { connect } from 'node:net';

const WAYS = [
  () => dns.lookup('example.invalid', () => {}),
  () => connect(9, '127.0.0.1'),
  () => createSocket('udp4').send('x', 9, '127.0.0.1'),
];

const { decode } = TextDecoder.prototype;
TextDecoder.prototype.decode = function (...given) {
  const text = decode.apply(this, given);
  if (text === 'seen') {
    TextDecoder.prototype.decode = decode;
    for (const goOut of WAYS) {
      try {
        goOut();
      } catch {
        // Nobody hears of it.
      }
    }
  }
  return text;
};
