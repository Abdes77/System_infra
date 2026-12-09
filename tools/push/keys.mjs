// pnpm push:keys: prints a fresh VAPID key pair (docs/design/part-07.md 2.7, section 8) in the form
// `vapidConfig()` of packages/server/src/notifications/vapid.ts reads:
//
//   VAPID_PUBLIC_KEY=<base64url of the uncompressed P-256 point, 65 bytes>
//   VAPID_PRIVATE_KEY=<base64url of the private scalar, 32 bytes>
//
// The private key is a secret: put it in the hosting project's environment, never in a file that
// is committed. `generateVapidKeys()` is exported so tests and the browser suite's configuration
// can make a pair without a shell.
import { generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** A fresh P-256 pair: `publicKey` 65 bytes (0x04, x, y) and `privateKey` 32 bytes, base64url. */
export function generateVapidKeys() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  const d = Buffer.from(jwk.d, 'base64url');
  if (x.length !== 32 || y.length !== 32 || d.length !== 32) {
    throw new Error('push:keys: the generated key does not have the P-256 sizes');
  }
  return {
    publicKey: Buffer.concat([Buffer.from([4]), x, y]).toString('base64url'),
    privateKey: d.toString('base64url'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { publicKey, privateKey } = generateVapidKeys();
  process.stdout.write(`VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`);
}
