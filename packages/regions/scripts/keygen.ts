// pnpm regions:keygen [--kid <id>]: prints one fresh Ed25519 pair for the signed messages between
// the control plane and the regions (docs/design/part-31.md 2.21; contract section 10), in the
// form `loadPrivateKey` and `loadPublicKeys` read:
//
//   private=<kid>:<base64url PKCS#8>
//   public=<kid>:<base64url SPKI>
//
// The private key is a secret: put it in the hosting environment and a password manager, never in
// a file. Nothing is written to disk. The shape follows tools/push/keys.mjs (`pnpm push:keys`).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateKeyPair, RegionKeyError } from '../src/keys.ts';

export const USAGE = 'usage: pnpm regions:keygen [--kid <id>]';

export type KeygenResult = { ok: true; lines: string[] } | { ok: false; message: string };

/** The default key id `key-<yyyymmdd>` (UTC). */
export function defaultKid(now: Date): string {
  return `key-${now.toISOString().slice(0, 10).replaceAll('-', '')}`;
}

/** Arguments and the date in, the two output lines or an error message out. */
export function keygen(args: readonly string[], now: Date): KeygenResult {
  let kid: string;
  if (args.length === 0) kid = defaultKid(now);
  else if (args.length === 2 && args[0] === '--kid') kid = args[1] as string;
  else return { ok: false, message: USAGE };
  try {
    const pair = generateKeyPair({ kid });
    return { ok: true, lines: [`private=${pair.privateKey}`, `public=${pair.publicKey}`] };
  } catch (error) {
    if (error instanceof RegionKeyError) return { ok: false, message: error.message };
    throw error;
  }
}

function main(): void {
  const result = keygen(process.argv.slice(2), new Date());
  if (!result.ok) {
    process.stderr.write(`${result.message}\n`);
    process.exitCode = 2;
    return;
  }
  process.stdout.write(`${result.lines.join('\n')}\n`);
  process.stderr.write(
    'The private key is a secret: keep it in the hosting environment and a password manager, never in a file.\n',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
