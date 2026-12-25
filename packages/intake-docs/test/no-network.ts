// Loaded into a reading process before its entry (`--import`): whatever opens a connection, sends a
// packet or asks for the address of a host writes a frame of the type `network` to the answer and
// then fails. So the call is seen (watch.ts) also when the reader catches the error.
import dgram from 'node:dgram';
import dns from 'node:dns';
import { writeSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { writeFrame } from '../src/process/frames.ts';

type Functions = Record<string, unknown>;

/** Written at once: the process can be ended before it comes to anything else. */
function say(call: string): void {
  for (const piece of writeFrame({ type: 'network', call })) {
    for (let at = 0; at < piece.length; ) {
      try {
        at += writeSync(1, piece, at);
      } catch (error) {
        // The answer before it has not left yet.
        if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
      }
    }
  }
}

/** Closes the functions of `of` that `names` allows. */
function trap(name: string, of: object, names: RegExp): void {
  const functions = of as Functions;
  for (const key of Object.getOwnPropertyNames(of)) {
    if (!names.test(key) || typeof functions[key] !== 'function') continue;
    functions[key] = () => {
      say(`${name}.${key}`);
      throw new Error('there is no network here');
    };
  }
}

const LOOKS = /^(?:lookup|lookupService|resolve\w*|reverse)$/;
trap('net.Socket', net.Socket.prototype, /^connect$/);
trap('net.Server', net.Server.prototype, /^listen$/);
trap('dgram.Socket', dgram.Socket.prototype, /^(?:bind|connect|send|sendto)$/);
trap('dns', dns, LOOKS);
trap('dns.promises', dns.promises, LOOKS);
trap('dns.Resolver', dns.Resolver.prototype, LOOKS);
trap('dns.promises.Resolver', dns.promises.Resolver.prototype, LOOKS);
// The entry puts a function that throws in the place of `connect`. It is told of here, and then the
// entry's own function is called.
const { defineProperty } = Object;
Object.defineProperty = ((of: object, key: PropertyKey, how: PropertyDescriptor) => {
  if (of !== net.Socket.prototype || key !== 'connect') return defineProperty(of, key, how);
  const value = function (this: unknown, ...given: unknown[]): unknown {
    say('net.Socket.connect');
    return Reflect.apply(how.value, this, given);
  };
  return defineProperty(of, key, { ...how, value });
}) as typeof Object.defineProperty;
syncBuiltinESMExports();
