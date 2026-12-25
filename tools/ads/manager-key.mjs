// node tools/ads/manager-key.mjs: prints a fresh key pair for the hand-over of manager credentials
// (autobuild/SPEC.md Q41.410), as the two lines of the environment, each key a P-256 JWK in
// base64url:
//
//   ADS_MANAGER_PUBLIC_KEY   on the admin project: staff credentials are encrypted for it
//   ADS_MANAGER_PRIVATE_KEY  on the client project only: opens them; the admin API refuses to run
//                            while it is set there
//
// The pair is printed once and kept nowhere: no file is written. The private key is a secret: put
// it in the hosting project's environment, never in a file that is committed.
import { generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const encoded = (jwk) => Buffer.from(JSON.stringify(jwk)).toString('base64url');

/** A fresh P-256 pair, each key as the base64url of its JWK. */
export function generateManagerKeys() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { kty, crv, x, y, d } = privateKey.export({ format: 'jwk' });
  return { publicKey: encoded({ kty, crv, x, y }), privateKey: encoded({ kty, crv, x, y, d }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length > 2) {
    console.error('manager-key: takes no argument');
    process.exitCode = 1;
  } else {
    const { publicKey, privateKey } = generateManagerKeys();
    process.stdout.write(
      `ADS_MANAGER_PUBLIC_KEY=${publicKey}\nADS_MANAGER_PRIVATE_KEY=${privateKey}\n`,
    );
  }
}
