// pnpm secrets:key [kid]: prints one master key for TENANT_SECRETS_KEYS, <kid>:<base64 of 32
// random bytes> (docs/design/part-08.md 2.14). The kid defaults to k1 and must match [a-z0-9]{1,16}.
import { randomBytes } from 'node:crypto';

const kid = process.argv[2] ?? 'k1';
if (!/^[a-z0-9]{1,16}$/.test(kid)) {
  console.error('secrets:key: the kid must be 1 to 16 characters of a-z and 0-9');
  process.exit(1);
}
console.log(`${kid}:${randomBytes(32).toString('base64')}`);
