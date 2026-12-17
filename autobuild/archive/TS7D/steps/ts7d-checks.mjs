// Checks of track TS7D (signed messages between the control plane and the regions), written by the
// planning agent. Builders do not edit files under autobuild/ (autobuild/RULES.md, builder rule
// 11), so these checks are fixed for the whole run. Each subcommand exits 1 with one line per
// problem, or 0 with one short line. The contract they check is autobuild/steps/TS7D-contract.md.
//
//   node autobuild/steps/ts7d-checks.mjs vector          the committed test vector, with node:crypto only
//   node autobuild/steps/ts7d-checks.mjs rules [--s02]   package, workspace and dependency-rule wiring
//   node --import tsx autobuild/steps/ts7d-checks.mjs krg1 [--seen] [--module <path>]
//                                                        every case of design part 31, 5.2 (KRG1)
//   node --import tsx autobuild/steps/ts7d-checks.mjs send [--module <path>]
//                                                        sendEnvelope against a local listener
//   node autobuild/steps/ts7d-checks.mjs keygen          pnpm regions:keygen prints a pair, stores nothing
//   node autobuild/steps/ts7d-checks.mjs allow           the egress-allow entry of src/send.ts
//   node autobuild/steps/ts7d-checks.mjs accept          the suite regions-messages, its reading, the reviews
//   node autobuild/steps/ts7d-checks.mjs docs            the added lines of Q31.25 (TS7DS04)
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => rest.includes(name);
const option = (name, fallback) => {
  const i = rest.indexOf(name);
  return i >= 0 && rest[i + 1] ? rest[i + 1] : fallback;
};
const bad = [];
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const PREFIX = 'erp-region-v1\n';
const HEADER = /^v1;kid=([a-z0-9-]{1,32});sig=([A-Za-z0-9_-]{86})$/;
const ORDER = ['v', 'id', 'from', 'to', 'kind', 'tenantId', 'issuedAt', 'body'];
const CODES = ['malformed', 'too_large', 'unknown_key', 'bad_signature', 'stale', 'wrong_recipient', 'wrong_sender'];
const VECTOR = 'packages/regions/test/vector.json';
const VECTOR_AT = '2026-12-17T12:00:00.000Z';

function done(label) {
  if (bad.length) {
    console.error(`${label}: ${bad.length} problem(s)\n${bad.map((b) => `  - ${b}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${label}: ok`);
  process.exit(0);
}

const der = (text) => Buffer.from(String(text).slice(String(text).indexOf(':') + 1), 'base64url');
const rawSign = (privateText, bytes) =>
  sign(null, Buffer.concat([Buffer.from(PREFIX, 'utf8'), Buffer.from(bytes)]), {
    key: der(privateText),
    format: 'der',
    type: 'pkcs8',
  }).toString('base64url');
/** The first commit of the plan: what the track started from. */
const planCommit = () =>
  git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-TS7D').stdout.split('\n')[0];

// ---------------------------------------------------------------- vector
function checkVector() {
  if (!existsSync(join(root, VECTOR))) {
    bad.push(`${VECTOR} is missing`);
    return done('vector');
  }
  const v = json(VECTOR);
  if (!/^TEST VECTOR ONLY:/.test(String(v.comment ?? ''))) {
    bad.push('"comment" must start TEST VECTOR ONLY: (a key made for this vector, never a deployment key)');
  }
  if (v.kid !== 'test-vector-1') bad.push('"kid" must be test-vector-1');
  for (const k of ['privateKey', 'publicKey']) {
    if (typeof v[k] !== 'string' || !v[k].startsWith('test-vector-1:')) bad.push(`"${k}" must be "test-vector-1:<base64url DER>"`);
  }
  if (bad.length) return done('vector');
  let pub;
  let prv;
  try {
    pub = createPublicKey({ key: der(v.publicKey), format: 'der', type: 'spki' });
    prv = createPrivateKey({ key: der(v.privateKey), format: 'der', type: 'pkcs8' });
  } catch (e) {
    bad.push(`a key does not load as DER: ${e.code ?? e.name}`);
    return done('vector');
  }
  if (pub.asymmetricKeyType !== 'ed25519' || prv.asymmetricKeyType !== 'ed25519') bad.push('the keys are not Ed25519');
  const spki = createPublicKey(prv).export({ format: 'der', type: 'spki' }).toString('base64url');
  if (`test-vector-1:${spki}` !== v.publicKey) bad.push('"publicKey" is not the public half of "privateKey"');
  const e = v.envelope;
  if (!e || JSON.stringify(Object.keys(e)) !== JSON.stringify(ORDER)) {
    bad.push(`"envelope" must have exactly the keys ${ORDER.join(', ')} in that order`);
  } else {
    if (e.v !== 1 || e.from !== 'eu' || e.to !== 'na' || e.kind !== 'tenant' || e.issuedAt !== VECTOR_AT) {
      bad.push(`"envelope" must have v 1, from eu, to na, kind tenant, issuedAt ${VECTOR_AT}`);
    }
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    if (!uuid.test(String(e.id)) || !uuid.test(String(e.tenantId))) bad.push('"envelope" id and tenantId must be UUIDs');
    const b = e.body;
    if (!b || typeof b !== 'object' || Array.isArray(b) || !Object.values(b).some((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      bad.push('"envelope".body must be an object holding a nested object');
    }
    if (!/[^\x00-\x7f]/.test(JSON.stringify(b))) bad.push('"envelope".body must hold a non-ASCII letter');
    if (JSON.stringify(e) !== v.body) bad.push('"body" must equal JSON.stringify("envelope")');
  }
  const m = HEADER.exec(String(v.header ?? ''));
  if (!m || m[1] !== 'test-vector-1') bad.push('"header" must be v1;kid=test-vector-1;sig=<86 base64url>');
  else if (typeof v.body === 'string') {
    const data = Buffer.from(PREFIX + v.body, 'utf8');
    const sig = Buffer.from(m[2], 'base64url');
    if (sig.toString('base64url') !== m[2] || sig.length !== 64) bad.push('the signature is not canonical base64url of 64 bytes');
    if (!verify(null, data, pub, sig)) bad.push('the signature does not verify over "erp-region-v1\\n" + body');
    if (sign(null, data, prv).toString('base64url') !== m[2]) bad.push('the signature is not the Ed25519 signature of the private key');
  }
  done('vector');
}

// ---------------------------------------------------------------- rules
function checkRules() {
  const s02 = flag('--s02');
  const pkg = 'packages/regions';
  if (!existsSync(join(root, pkg, 'package.json'))) {
    bad.push(`${pkg}/package.json is missing`);
    return done('rules');
  }
  const p = json(`${pkg}/package.json`);
  if (p.name !== '@erp/regions') bad.push('package name must be @erp/regions');
  if (p.private !== true || p.type !== 'module') bad.push('package must be private and type module');
  if (JSON.stringify(p.exports) !== JSON.stringify({ '.': './src/index.ts' })) bad.push('exports must be exactly { ".": "./src/index.ts" }');
  if (JSON.stringify(p.dependencies ?? {}) !== JSON.stringify({ '@erp/db': 'workspace:*' })) bad.push('dependencies must be exactly { "@erp/db": "workspace:*" }');
  if (p.scripts?.typecheck !== 'tsc --noEmit') bad.push('script typecheck must be "tsc --noEmit"');
  const ts = json(`${pkg}/tsconfig.json`);
  for (const d of ['src', 'test', ...(s02 ? ['scripts'] : [])]) {
    if (!(ts.include ?? []).includes(d)) bad.push(`tsconfig.json include lacks "${d}"`);
  }
  const files = ['envelope.ts', 'keys.ts', 'sign.ts', 'index.ts', ...(s02 ? ['send.ts', 'seen.ts', 'read.ts'] : [])];
  for (const f of files) if (!existsSync(join(root, pkg, 'src', f))) bad.push(`${pkg}/src/${f} is missing`);
  if (s02 && !existsSync(join(root, pkg, 'scripts/keygen.ts'))) bad.push(`${pkg}/scripts/keygen.ts is missing`);
  // What the package's own code imports: relative files, node:crypto, @erp/db/id. Nothing else.
  const spec = /(?:^|[^\w$.])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|[^\w$.])import\s*\(?\s*['"]([^'"]+)['"]/gm;
  for (const d of ['src', ...(s02 ? ['scripts'] : [])]) {
    const ls = git('ls-files', '-co', '--exclude-standard', '--', `${pkg}/${d}`);
    for (const rel of ls.stdout.split('\n').filter((f) => f.endsWith('.ts'))) {
      const text = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const m of text.matchAll(spec)) {
        const s = m[1] ?? m[2];
        const okSrc = s.startsWith('./') || s.startsWith('../') || s === 'node:crypto' || s === '@erp/db/id';
        const okScript = d === 'scripts' && ['node:path', 'node:url', 'node:process'].includes(s);
        if (!okSrc && !okScript) bad.push(`${rel} imports ${s} (allowed: relative files, node:crypto, @erp/db/id)`);
      }
    }
  }
  if (!/'regions'/.test(read('tools/checks/layout.mjs'))) bad.push("tools/checks/layout.mjs does not list 'regions'");
  // The dependency rules, read from the rule names .dependency-cruiser.cjs generates.
  const dc = createRequire(import.meta.url)(join(root, '.dependency-cruiser.cjs'));
  const names = new Set(dc.forbidden.map((r) => r.name));
  if (!dc.folders.includes(pkg)) bad.push('.dependency-cruiser.cjs folders lacks packages/regions');
  for (const from of ['server', 'server-admin']) {
    if (names.has(`not-allowed:${from}->regions`)) bad.push(`${from} must be allowed to import regions`);
  }
  for (const from of ['client', 'admin', 'worker', 'db', 'jobs', 'records', 'egress', 'runtime', 'blocks']) {
    if (!names.has(`not-allowed:${from}->regions`)) bad.push(`${from} must not be allowed to import regions`);
  }
  if (!names.has('subpath:regions->db')) bad.push('regions must reach db only through /id (subpath rule)');
  for (const to of ['server', 'server-admin', 'egress', 'jobs', 'records', 'config', 'permissions']) {
    if (!names.has(`not-allowed:regions->${to}`)) bad.push(`regions must not be allowed to import ${to}`);
  }
  if (s02 && json('package.json').scripts?.['regions:keygen'] !== 'tsx packages/regions/scripts/keygen.ts') {
    bad.push('root package.json script regions:keygen must be "tsx packages/regions/scripts/keygen.ts"');
  }
  done(s02 ? 'rules (TS7DS02)' : 'rules');
}

async function load() {
  const path = resolve(root, option('--module', 'packages/regions/src/index.ts'));
  return import(pathToFileURL(path).href);
}

// ---------------------------------------------------------------- krg1
async function checkKrg1() {
  const R = await load();
  const names = ['generateKeyPair', 'loadPrivateKey', 'loadPublicKeys', 'createEnvelope', 'signEnvelope', 'verifyEnvelope', 'RegionMessageError', 'RegionKeyError'];
  for (const n of names) if (typeof R[n] !== 'function') bad.push(`@erp/regions does not export ${n}`);
  if (bad.length) return done('KRG1');
  const counts = { cases: 0, refused: 0 };
  try {
    await krg1Cases(R, counts);
  } catch (e) {
    bad.push(`the probe stopped: ${e?.name}: ${String(e?.message).slice(0, 200)}`);
  }
  if (bad.length) return done('KRG1');
  console.log(`KRG1: ${counts.refused} of ${counts.cases} tampering, replay and key cases refused with their code`);
  process.exit(counts.refused === counts.cases ? 0 : 1);
}

async function krg1Cases(R, counts) {
  const code = (label, want, fn) => {
    counts.cases++;
    try {
      fn();
      bad.push(`${label}: accepted, want ${want}`);
    } catch (e) {
      if (!(e instanceof R.RegionMessageError) || e.name !== 'RegionMessageError') bad.push(`${label}: threw ${e?.name}, want RegionMessageError`);
      else if (e.code !== want) bad.push(`${label}: code ${e.code}, want ${want}`);
      else counts.refused++;
    }
  };
  const accepts = (label, fn) => {
    try {
      return fn();
    } catch (e) {
      bad.push(`${label}: refused with ${e?.code ?? e?.message}`);
    }
  };
  const typeError = (label, fn) => {
    try {
      fn();
      bad.push(`${label}: accepted, want TypeError`);
    } catch (e) {
      if (!(e instanceof TypeError)) bad.push(`${label}: threw ${e?.name}, want TypeError`);
    }
  };
  if (JSON.stringify(R.REGION_MESSAGE_CODES) !== JSON.stringify(CODES) || !Object.isFrozen(R.REGION_MESSAGE_CODES)) {
    bad.push(`REGION_MESSAGE_CODES must be the frozen list ${CODES.join(', ')}`);
  }
  const A = R.generateKeyPair({ kid: 'cp1' });
  const B = R.generateKeyPair({ kid: 'cp2' });
  const C = R.generateKeyPair({ kid: 'zz9' });
  for (const [k, pair] of Object.entries({ A, B, C })) {
    if (pair.kid !== pair.privateKey.split(':')[0] || pair.kid !== pair.publicKey.split(':')[0]) bad.push(`generateKeyPair ${k}: kid prefix`);
  }
  const keys = R.loadPublicKeys(`${A.publicKey}, ${B.publicKey}`, 'CONTROL_PLANE_PUBLIC_KEYS');
  const pA = R.loadPrivateKey(A.privateKey, 'CONTROL_PLANE_SIGNING_KEY');
  const pB = R.loadPrivateKey(B.privateKey);
  const pC = R.loadPrivateKey(C.privateKey);
  const now = new Date('2026-12-17T12:00:00.000Z');
  const later = (s) => new Date(now.getTime() + s * 1000);
  const tenantId = '0193c4a2-7b1e-7c3d-8e4f-5a6b7c8d9e0f';
  const env = R.createEnvelope({ from: 'eu', to: 'na', kind: 'tenant', tenantId, body: { name: 'Å', n: 1 } }, now);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(env.id)) bad.push('createEnvelope: id is not a UUID v7 from newId()');
  if (env.issuedAt !== now.toISOString() || env.v !== 1) bad.push('createEnvelope: v or issuedAt');
  if (JSON.stringify(Object.keys(env)) !== JSON.stringify(ORDER)) bad.push(`createEnvelope: keys must be ${ORDER.join(', ')}`);
  const hdr = (signed) => signed.headers['x-erp-region-signature'];
  const s = R.signEnvelope(env, pA);
  if (s.body !== JSON.stringify(Object.fromEntries(ORDER.map((k) => [k, env[k]])))) bad.push('signEnvelope: body is not JSON.stringify of the envelope in key order');
  const header = hdr(s);
  if (s.headers['content-type'] !== 'application/json') bad.push('signEnvelope: content-type header');
  const hm = HEADER.exec(header ?? '');
  if (!hm || hm[1] !== 'cp1') bad.push('signEnvelope: header is not v1;kid=cp1;sig=<86 base64url>');
  else if (hm[2] !== rawSign(A.privateKey, Buffer.from(s.body, 'utf8'))) bad.push('signEnvelope: signature is not Ed25519 over "erp-region-v1\\n" + body');
  if (hdr(R.signEnvelope(env, pA)) !== header) bad.push('signEnvelope is not deterministic');
  const sig = hm ? hm[2] : 'A'.repeat(86);
  const opts = { expectTo: 'na', now };
  const got = accepts('a signed envelope', () => R.verifyEnvelope(s.body, header, keys, opts));
  if (got && JSON.stringify(got) !== s.body) bad.push('verifyEnvelope does not return the envelope it verified');
  accepts('the same body as bytes', () => R.verifyEnvelope(new TextEncoder().encode(s.body), header, keys, opts));
  accepts('issued exactly 300 s ago', () => R.verifyEnvelope(s.body, header, keys, { expectTo: 'na', now: later(300) }));
  accepts('issued exactly 300 s ahead', () => R.verifyEnvelope(s.body, header, keys, { expectTo: 'na', now: later(-300) }));
  accepts('the expected sender', () => R.verifyEnvelope(s.body, header, keys, { ...opts, expectFrom: 'eu' }));
  // Rotation: several public keys; an old key dropped from the list is unknown.
  const sB = R.signEnvelope(env, pB);
  accepts('rotated: the second key of the list', () => R.verifyEnvelope(sB.body, hdr(sB), keys, opts));
  const D = R.generateKeyPair({ kid: 'cp3' });
  const rotated = R.loadPublicKeys(`${B.publicKey},${D.publicKey}`);
  const sD = R.signEnvelope(env, R.loadPrivateKey(D.privateKey));
  accepts('rotated: the new key', () => R.verifyEnvelope(sD.body, hdr(sD), rotated, opts));
  code('rotated: the retired key', 'unknown_key', () => R.verifyEnvelope(s.body, header, rotated, opts));

  // Design 5.2, each refused with its code.
  const flip = (text) => text.replace('"n":1', '"n":2');
  const flipped = flip(s.body);
  code('a changed byte in the body', 'bad_signature', () => R.verifyEnvelope(flipped, header, keys, opts));
  code('a byte added to the body', 'bad_signature', () => R.verifyEnvelope(`${s.body} `, header, keys, opts));
  const otherFirst = sig[0] === 'A' ? 'B' : 'A';
  code('a changed byte in the signature', 'bad_signature', () => R.verifyEnvelope(s.body, `v1;kid=cp1;sig=${otherFirst}${sig.slice(1)}`, keys, opts));
  const sC = R.signEnvelope(env, pC);
  code('signed by an unknown key', 'unknown_key', () => R.verifyEnvelope(sC.body, hdr(sC), keys, opts));
  code('a key id that names another key', 'bad_signature', () => R.verifyEnvelope(s.body, `v1;kid=cp2;sig=${sig}`, keys, opts));
  const toCa = R.signEnvelope({ ...env, to: 'ca' }, pA);
  code('an envelope for another region', 'wrong_recipient', () => R.verifyEnvelope(toCa.body, hdr(toCa), keys, opts));
  code('from another sender (design 2.29)', 'wrong_sender', () => R.verifyEnvelope(s.body, header, keys, { ...opts, expectFrom: 'na' }));
  code('another recipient and another sender: recipient first', 'wrong_recipient', () => R.verifyEnvelope(toCa.body, hdr(toCa), keys, { ...opts, expectFrom: 'na' }));
  code('issued 301 s ago', 'stale', () => R.verifyEnvelope(s.body, header, keys, { expectTo: 'na', now: later(301) }));
  code('issued 301 s ahead', 'stale', () => R.verifyEnvelope(s.body, header, keys, { expectTo: 'na', now: later(-301) }));
  code('outside a skew of 10 s', 'stale', () => R.verifyEnvelope(s.body, header, keys, { expectTo: 'na', now: later(11), maxSkewSeconds: 10 }));
  // Over 1 MiB, signed with node:crypto here (signEnvelope never caps size, but the probe must not depend on it).
  const bigText = JSON.stringify({ ...env, body: 'x'.repeat(1_048_576) });
  code('a signed body over 1 MiB', 'too_large', () => R.verifyEnvelope(bigText, `v1;kid=cp1;sig=${rawSign(A.privateKey, Buffer.from(bigText))}`, keys, opts));
  code('1 MiB + 1 byte of garbage, size before parsing', 'too_large', () => R.verifyEnvelope('{'.repeat(1_048_577), 'garbage', keys, opts));
  code('over a smaller maxBytes', 'too_large', () => R.verifyEnvelope(s.body, header, keys, { ...opts, maxBytes: 64 }));
  code('a string over maxBytes in characters', 'too_large', () => R.verifyEnvelope('x'.repeat(11), header, keys, { ...opts, maxBytes: 10 }));
  code('a string within maxBytes in characters, over it in UTF-8 bytes', 'too_large', () => R.verifyEnvelope('ÅÅÅÅÅÅ', header, keys, { ...opts, maxBytes: 10 }));
  try {
    const signedBig = R.signEnvelope({ ...env, body: 'x'.repeat(1_048_576) }, pA);
    if (typeof signedBig?.body !== 'string' || signedBig.body.length <= 1_048_576) bad.push('signEnvelope of a body over 1 MiB: no body');
  } catch (e) {
    bad.push(`signEnvelope must never cap the size (it threw ${e?.code ?? e?.name})`);
  }
  code('a header with two signatures', 'malformed', () => R.verifyEnvelope(s.body, `${header};sig=${sig}`, keys, opts));
  code('two signature headers joined', 'malformed', () => R.verifyEnvelope(s.body, `${header}, ${hdr(sB)}`, keys, opts));
  for (const [label, h] of [
    ['no header', undefined],
    ['a null header', null],
    ['an empty header', ''],
    ['version v2', header?.replace(/^v1/, 'v2')],
    ['an upper-case key id', `v1;kid=CP1;sig=${sig}`],
    ['a short signature', `v1;kid=cp1;sig=${sig.slice(1)}`],
    ['a signature that is not base64url', `v1;kid=cp1;sig=${sig.slice(0, 85)}+`],
    ['a non-canonical last character', `v1;kid=cp1;sig=${sig.slice(0, 85)}${sig[85] === 'B' ? 'C' : 'B'}`],
    ['a long header', `v1;kid=cp1;sig=${sig}${';x'.repeat(5000)}`],
    ['spaces in the header', `v1; kid=cp1; sig=${sig}`],
  ]) {
    if (label === 'a non-canonical last character') {
      // Only when re-encoding the changed text gives other text: 64 bytes leave 4 unused bits.
      const t = h.slice(h.indexOf('sig=') + 4);
      if (Buffer.from(t, 'base64url').toString('base64url') === t) continue;
    }
    code(label, 'malformed', () => R.verifyEnvelope(s.body, h, keys, opts));
  }
  // The signature is checked before anything in the body is trusted, also when the body is valid JSON.
  code('garbage body, unknown key', 'unknown_key', () => R.verifyEnvelope('not json', `v1;kid=zz9;sig=${sig}`, keys, opts));
  code('garbage body, wrong signature', 'bad_signature', () => R.verifyEnvelope('not json', header, keys, opts));
  code('for another region and a changed byte', 'bad_signature', () => R.verifyEnvelope(flip(toCa.body), hdr(toCa), keys, opts));
  code('stale and a changed byte', 'bad_signature', () => R.verifyEnvelope(flipped, header, keys, { expectTo: 'na', now: later(301) }));
  code('another sender and a changed byte', 'bad_signature', () => R.verifyEnvelope(flipped, header, keys, { ...opts, expectFrom: 'na' }));
  code('valid JSON of a bad shape, not signed', 'bad_signature', () => R.verifyEnvelope(JSON.stringify({ ...env, v: 2 }), header, keys, opts));
  code('for another region under an unknown key', 'unknown_key', () => R.verifyEnvelope(toCa.body, `v1;kid=zz9;sig=${sig}`, keys, opts));
  const signedRaw = (text) => [text, `v1;kid=cp1;sig=${rawSign(A.privateKey, Buffer.from(text, 'utf8'))}`];
  const shapes = {
    'signed text that is not JSON': 'not json',
    'signed JSON that is an array': '[]',
    'v 2': JSON.stringify({ ...env, v: 2 }),
    'an extra field': JSON.stringify({ ...env, extra: 1 }),
    'no body': JSON.stringify(Object.fromEntries(ORDER.filter((k) => k !== 'body').map((k) => [k, env[k]]))),
    'an id that is no UUID': JSON.stringify({ ...env, id: 'x' }),
    'a tenantId that is no UUID': JSON.stringify({ ...env, tenantId: 'acme' }),
    'issuedAt without milliseconds': JSON.stringify({ ...env, issuedAt: '2026-12-17T12:00:00Z' }),
    'issuedAt with an offset': JSON.stringify({ ...env, issuedAt: '2026-12-17T13:00:00.000+01:00' }),
    'an upper-case recipient': JSON.stringify({ ...env, to: 'NA' }),
  };
  for (const [label, text] of Object.entries(shapes)) {
    const [b, h] = signedRaw(text);
    code(label, 'malformed', () => R.verifyEnvelope(b, h, keys, opts));
  }
  const invalidUtf8 = Buffer.concat([Buffer.from(s.body.slice(0, -2), 'utf8'), Buffer.from([0xff]), Buffer.from('}}')]);
  code('signed bytes that are not UTF-8', 'malformed', () => R.verifyEnvelope(invalidUtf8, `v1;kid=cp1;sig=${rawSign(A.privateKey, invalidUtf8)}`, keys, opts));
  typeError('expectTo not a key id', () => R.verifyEnvelope(s.body, header, keys, { expectTo: 'NA', now }));
  typeError('expectFrom not a key id', () => R.verifyEnvelope(s.body, header, keys, { ...opts, expectFrom: 'EU' }));
  typeError('a negative skew', () => R.verifyEnvelope(s.body, header, keys, { ...opts, maxSkewSeconds: -1 }));
  typeError('maxBytes 0', () => R.verifyEnvelope(s.body, header, keys, { ...opts, maxBytes: 0 }));
  accepts('a null tenantId (a region-wide message)', () => {
    const e = R.createEnvelope({ from: 'na', to: 'eu', kind: 'usage', tenantId: null, body: [] }, now);
    const x = R.signEnvelope(e, pA);
    return R.verifyEnvelope(x.body, hdr(x), keys, { expectTo: 'eu', expectFrom: 'na', now });
  });
  // The error says the code and nothing of the message.
  try {
    R.verifyEnvelope(flipped, header, keys, opts);
  } catch (e) {
    if (String(e.message).includes(sig) || String(e.message).includes('"n":2')) bad.push('RegionMessageError message repeats the header or the body');
  }
  // The committed test vector, read through src.
  if (existsSync(join(root, VECTOR))) {
    const v = json(VECTOR);
    const back = accepts('the test vector', () => R.verifyEnvelope(v.body, v.header, R.loadPublicKeys(v.publicKey), { expectTo: v.envelope?.to, now: new Date(VECTOR_AT) }));
    if (back && JSON.stringify(back) !== JSON.stringify(v.envelope)) bad.push('the test vector: verifyEnvelope returns another envelope');
    const again = accepts('the test vector signed again', () => R.signEnvelope(v.envelope, R.loadPrivateKey(v.privateKey)));
    if (again && (again.body !== v.body || hdr(again) !== v.header)) bad.push('the test vector: signEnvelope does not give exactly its body and header');
  } else if (!option('--module', '')) bad.push(`${VECTOR} is missing`);
  // Keys: a bad value names the variable, never the value.
  const keyError = (label, variable, fn, secretText) => {
    counts.cases++;
    try {
      fn();
      bad.push(`${label}: accepted`);
    } catch (e) {
      if (!(e instanceof R.RegionKeyError) || e.name !== 'RegionKeyError') bad.push(`${label}: threw ${e?.name}, want RegionKeyError`);
      else if (!String(e.message).includes(variable) || e.variable !== variable) bad.push(`${label}: does not name ${variable}`);
      else if (secretText && String(e.message).includes(secretText)) bad.push(`${label}: the message repeats the value`);
      else counts.refused++;
    }
  };
  const aSecret = A.privateKey.split(':')[1];
  keyError('a public key list given a private key', 'REGION_PUBLIC_KEYS', () => R.loadPublicKeys(A.privateKey, 'REGION_PUBLIC_KEYS'), aSecret);
  keyError('a private key given a public key', 'REGION_SIGNING_KEY', () => R.loadPrivateKey(A.publicKey, 'REGION_SIGNING_KEY'), A.publicKey.split(':')[1]);
  keyError('a private key with a bad kid', 'REGION_SIGNING_KEY', () => R.loadPrivateKey(`CP1:${aSecret}`, 'REGION_SIGNING_KEY'), aSecret);
  keyError('a private key that is not base64url', 'REGION_SIGNING_KEY', () => R.loadPrivateKey(`cp1:${aSecret.slice(0, 20)}+/=`, 'REGION_SIGNING_KEY'), aSecret.slice(0, 20));
  keyError('a private key with two entries', 'REGION_SIGNING_KEY', () => R.loadPrivateKey(`${A.privateKey},${B.privateKey}`, 'REGION_SIGNING_KEY'), aSecret);
  keyError('an empty private key', 'REGION_SIGNING_KEY', () => R.loadPrivateKey('', 'REGION_SIGNING_KEY'));
  keyError('an unset private key', 'REGION_SIGNING_KEY', () => R.loadPrivateKey(undefined, 'REGION_SIGNING_KEY'));
  keyError('a repeated kid', 'REGION_PUBLIC_KEYS', () => R.loadPublicKeys(`${A.publicKey},cp1:${B.publicKey.split(':')[1]}`, 'REGION_PUBLIC_KEYS'));
  keyError('an empty entry', 'REGION_PUBLIC_KEYS', () => R.loadPublicKeys(`${A.publicKey},`, 'REGION_PUBLIC_KEYS'));
  const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 });
  const rsaSpki = rsa.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  keyError('an RSA public key', 'REGION_PUBLIC_KEYS', () => R.loadPublicKeys(`${A.publicKey},rsa1:${rsaSpki}`, 'REGION_PUBLIC_KEYS'), rsaSpki);
  const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecPkcs8 = ec.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url');
  keyError('a P-256 private key', 'CONTROL_PLANE_SIGNING_KEY', () => R.loadPrivateKey(`ec1:${ecPkcs8}`, 'CONTROL_PLANE_SIGNING_KEY'), ecPkcs8);
  keyError('a kid over 32 characters', 'kid', () => R.generateKeyPair({ kid: 'a'.repeat(33) }));
  if (keys.size !== 2 || !keys.has('cp1') || !keys.has('cp2')) bad.push('loadPublicKeys: a map of two keys by kid, entries trimmed');

  if (flag('--seen')) {
    if (typeof R.MemorySeenStore !== 'function') bad.push('@erp/regions does not export MemorySeenStore');
    else {
      counts.cases++;
      const store = new R.MemorySeenStore();
      const id = randomUUID();
      const first = await store.seen(id);
      const again = await store.seen(id);
      const [x, y] = await Promise.all([store.seen(`${id}-b`), store.seen(`${id}-b`)]);
      if (first !== false || again !== true) bad.push('MemorySeenStore: a replayed id must be seen (false, then true)');
      else if ([x, y].filter((v) => v === false).length !== 1) bad.push('MemorySeenStore: two concurrent calls for one id must see it once');
      else counts.refused++;
    }
  }
}

// ---------------------------------------------------------------- send
async function checkSend() {
  const R = await load();
  for (const n of ['sendEnvelope', 'readLimited']) if (typeof R[n] !== 'function') bad.push(`@erp/regions does not export ${n}`);
  if (bad.length) return done('send');
  try {
    await sendCases(R);
  } catch (e) {
    bad.push(`the probe stopped: ${e?.name}: ${String(e?.message).slice(0, 200)}`);
  }
  done('send');
}

async function sendCases(R) {
  const pair = R.generateKeyPair({ kid: 'na1' });
  const key = R.loadPrivateKey(pair.privateKey);
  const keys = R.loadPublicKeys(pair.publicKey);
  const now = new Date();
  const env = R.createEnvelope({ from: 'na', to: 'eu', kind: 'usage', tenantId: null, body: { rows: 1 } }, now);
  const seen = [];
  const count = (url) => seen.filter((x) => x.url === url).length;
  const server = createServer((req, res) => {
    const url = String(req.url).split('?')[0];
    if (url === '/stall') {
      // The head and a few bytes, then nothing: the timeout must cover reading the answer.
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('par');
      return;
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      if (url === '/ok') res.end('applied');
      else if (url === '/busy') {
        res.statusCode = 503;
        res.end('busy');
      } else if (url === '/deny') {
        res.statusCode = 401;
        res.end('bad_signature');
      } else if (url === '/move') {
        res.statusCode = 307;
        res.setHeader('location', '/moved');
        res.end();
      } else if (url === '/big') res.end(Buffer.alloc(1_048_577, 97));
      else if (url === '/moved') res.end('moved');
      // '/hang' never answers
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const secretQuery = 'probe-secret-9f3a';
  const clean = (label, result) => {
    const text = JSON.stringify(result);
    if (text.includes(secretQuery)) bad.push(`${label}: the result repeats the URL query`);
    if (text.includes(pair.privateKey.split(':')[1])) bad.push(`${label}: the result holds the private key`);
  };
  // Every call is raced against 5 s, so a send that never ends fails the probe instead of hanging the gate.
  const send = (...args) =>
    Promise.race([R.sendEnvelope(...args), new Promise((r) => setTimeout(() => r({ hung: 'no result within 5 s' }), 5000).unref())]);
  const want = (label, result, expected) => {
    for (const [k, v] of Object.entries(expected)) {
      if (result?.[k] !== v) {
        bad.push(`${label}: got ${String(JSON.stringify(result)).slice(0, 160)}, want ${JSON.stringify(expected)}`);
        return;
      }
    }
  };
  try {
    want('200', await send(`${base}/ok`, env, key, { timeoutMs: 5000 }), { ok: true, status: 200, body: 'applied' });
    if (count('/ok') !== 1) bad.push(`200: ${count('/ok')} requests, want exactly 1`);
    const got = seen.find((x) => x.url === '/ok');
    if (!got || got.method !== 'POST' || got.headers['content-type'] !== 'application/json') bad.push('200: one POST with content-type application/json');
    else {
      try {
        const back = R.verifyEnvelope(got.body, got.headers['x-erp-region-signature'], keys, { expectTo: 'eu', expectFrom: 'na', now });
        if (back.id !== env.id) bad.push('200: the received envelope is another one');
      } catch (e) {
        bad.push(`200: the received body does not verify (${e.code ?? e.message})`);
      }
    }
    const busy = await send(`${base}/busy?token=${secretQuery}`, env, key);
    want('503', busy, { ok: false, status: 503, body: 'busy' });
    if (count('/busy') !== 1) bad.push(`503: ${count('/busy')} requests, want exactly 1 (no retry)`);
    clean('503', busy);
    want('401 with a body', await send(`${base}/deny`, env, key), { ok: false, status: 401, body: 'bad_signature' });
    let t0 = Date.now();
    const hang = await send(`${base}/hang?token=${secretQuery}`, env, key, { timeoutMs: 300 });
    want('no answer', hang, { ok: false, status: 0, body: '', reason: 'timeout' });
    if (Date.now() - t0 > 3000) bad.push('no answer: took more than 3 s with timeoutMs 300');
    clean('no answer', hang);
    t0 = Date.now();
    const stall = await send(`${base}/stall`, env, key, { timeoutMs: 300 });
    want('an answer that stalls', stall, { ok: false, status: 0, body: '', reason: 'timeout' });
    if (Date.now() - t0 > 3000) bad.push('an answer that stalls: took more than 3 s with timeoutMs 300');
    want('307', await send(`${base}/move`, env, key), { ok: false, status: 307, body: '', reason: 'redirect' });
    await new Promise((r) => setTimeout(r, 100));
    if (count('/moved') !== 0) bad.push('307: the redirect was followed');
    want('an answer over 1 MiB', await send(`${base}/big`, env, key), { ok: false, body: '', reason: 'too_large' });
    const before = seen.length;
    try {
      await send(`${base}/ok`, { ...env, body: 'x'.repeat(1_048_576) }, key);
      bad.push('a body over 1 MiB: sent, want RegionMessageError too_large');
    } catch (e) {
      if (!(e instanceof R.RegionMessageError) || e.code !== 'too_large') bad.push(`a body over 1 MiB: threw ${e?.code ?? e?.name}, want RegionMessageError too_large`);
    }
    await new Promise((r) => setTimeout(r, 100));
    if (seen.length !== before) bad.push('a body over 1 MiB: a request reached the listener');
    for (const t of [0, 60_001, 1.5]) {
      try {
        await send(`${base}/ok`, env, key, { timeoutMs: t });
        bad.push(`timeoutMs ${t}: accepted, want RangeError`);
      } catch (e) {
        if (!(e instanceof RangeError)) bad.push(`timeoutMs ${t}: threw ${e?.name}, want RangeError`);
      }
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
  const down = await send(`${base}/ok?token=${secretQuery}`, env, key, { timeoutMs: 2000 });
  want('refused connection', down, { ok: false, status: 0, body: '', reason: 'network' });
  clean('refused connection', down);
  for (const url of ['not a url', `ftp://127.0.0.1/x?token=${secretQuery}`, `http://user:${secretQuery}@127.0.0.1/`, `http://example.test/?token=${secretQuery}`, 'http://10.0.0.1/']) {
    let r;
    try {
      r = await send(url, env, key, { timeoutMs: 1000 });
    } catch (e) {
      bad.push(`${url.split('?')[0]}: threw ${e?.name}, want reason invalid_url`);
      continue;
    }
    want(url.split('?')[0], r, { ok: false, status: 0, body: '', reason: 'invalid_url' });
    clean('an unusable URL', r);
  }
  // readLimited: at most one byte past the limit, null when larger.
  const stream = (n) => new Blob([new Uint8Array(n)]).stream();
  const atLimit = await R.readLimited(stream(10), 10);
  if (!(atLimit instanceof Uint8Array) || atLimit.byteLength !== 10) bad.push('readLimited: 10 bytes with limit 10 must come back');
  if ((await R.readLimited(stream(11), 10)) !== null) bad.push('readLimited: 11 bytes with limit 10 must be null');
  const empty = await R.readLimited(null, 10);
  if (!(empty instanceof Uint8Array) || empty.byteLength !== 0) bad.push('readLimited: no body is 0 bytes');
}

// ---------------------------------------------------------------- keygen
function checkKeygen() {
  const status = () => git('status', '--porcelain', '--untracked-files=all').stdout;
  const before = status();
  const run = (args) => spawnSync('pnpm', ['-s', 'regions:keygen', ...args], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  const parse = (out) => {
    const lines = out.trim().split('\n');
    const priv = lines.find((l) => l.startsWith('private='))?.slice(8);
    const pub = lines.find((l) => l.startsWith('public='))?.slice(7);
    return { lines, priv, pub };
  };
  const a = run(['--kid', 'probe-1']);
  if (a.status !== 0) bad.push(`--kid probe-1 exited ${a.status}`);
  const { lines, priv, pub } = parse(a.stdout ?? '');
  if (lines.length !== 2 || !priv?.startsWith('probe-1:') || !pub?.startsWith('probe-1:')) {
    bad.push('stdout must be exactly the two lines private=probe-1:<…> and public=probe-1:<…>');
  } else {
    const secret = priv.slice(priv.indexOf(':') + 1);
    for (let i = 0; i + 16 <= secret.length; i += 8) {
      if ((a.stderr ?? '').includes(secret.slice(i, i + 16))) {
        bad.push('stderr holds part of the private key');
        break;
      }
    }
    try {
      const k = createPrivateKey({ key: der(priv), format: 'der', type: 'pkcs8' });
      const p = createPublicKey({ key: der(pub), format: 'der', type: 'spki' });
      const sig = sign(null, Buffer.from('x'), k);
      if (k.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from('x'), p, sig)) bad.push('the printed keys are not one Ed25519 pair');
    } catch (e) {
      bad.push(`the printed keys do not load: ${e.code ?? e.name}`);
    }
  }
  const b = parse(run(['--kid', 'probe-1']).stdout ?? '');
  if (b.priv && b.priv === priv) bad.push('two runs printed the same key');
  const d = parse(run([]).stdout ?? '');
  if (!/^key-\d{8}:/.test(d.priv ?? '')) bad.push('without --kid the key id must be key-<yyyymmdd>');
  for (const args of [['--kid', 'Bad!'], ['--size', '9'], ['--kid']]) {
    const e = run(args);
    if (e.status !== 2 || (e.stdout ?? '') !== '') bad.push(`${args.join(' ')}: must exit 2 with empty stdout (exit ${e.status})`);
  }
  if (status() !== before) bad.push('the command changed or created a file');
  done('keygen');
}

// ---------------------------------------------------------------- allow
function checkAllow() {
  const list = json('tools/checks/egress-allow.json');
  const entry = list.find((x) => x.file === 'packages/regions/src/send.ts');
  if (!entry) bad.push('tools/checks/egress-allow.json has no entry for packages/regions/src/send.ts');
  else {
    if (JSON.stringify(Object.keys(entry)) !== JSON.stringify(['file', 'reason'])) bad.push('the entry has the keys file and reason, in that order');
    for (const w of ['environment', 'tenant', 'redirect', 'loopback']) if (!String(entry.reason).includes(w)) bad.push(`the entry's reason must name "${w}"`);
  }
  if (list.filter((x) => x.file?.startsWith('packages/regions/')).length !== 1) bad.push('exactly one entry of packages/regions may be in the allow list');
  const base = planCommit();
  if (base) {
    const before = JSON.parse(git('show', `${base}:tools/checks/egress-allow.json`).stdout);
    const others = list.filter((x) => !x.file?.startsWith('packages/regions/'));
    if (JSON.stringify(others) !== JSON.stringify(before)) bad.push('the other entries of the allow list must stay as they were at the plan commit');
  }
  done('allow');
}

// ---------------------------------------------------------------- accept
function checkAccept() {
  const list = json('tools/accept/suites.json');
  const want = { id: 'regions-messages', command: 'pnpm test packages/regions', step: 'TS7DS01', timeout: 20 };
  const mine = list.suites.filter((x) => x.id === 'regions-messages');
  if (mine.length !== 1 || JSON.stringify(mine[0]) !== JSON.stringify(want)) bad.push(`tools/accept/suites.json needs exactly one entry ${JSON.stringify(want)}`);
  const base = planCommit();
  if (!base) bad.push('no commit "autobuild: plan for erp-final-TS7D" to compare tools/accept/suites.json with');
  else {
    const before = JSON.parse(git('show', `${base}:tools/accept/suites.json`).stdout);
    const after = { ...list, suites: list.suites.filter((x) => x.id !== 'regions-messages') };
    if (JSON.stringify(after) !== JSON.stringify(before)) bad.push('tools/accept/suites.json: something besides the new entry differs from the plan commit');
    if (list.suites.at(-1)?.id !== 'regions-messages') bad.push('the new entry must be the last of suites');
  }
  const out = existsSync(join(root, 'docs/acceptance/suites.json')) ? json('docs/acceptance/suites.json') : [];
  for (const id of ['regions-messages', 'test:e2e', 'kpi:k1', 'kpi:k2', 'frozen:reviewed', 'e2e-gate:reviewed']) {
    const r = out.find((x) => x.id === id);
    if (!r || r.result !== 'pass') bad.push(`docs/acceptance/suites.json: ${id} is ${r ? r.result : 'missing'}, want pass`);
  }
  // A dropped review must not let the signing code close: both reviews exist (autobuild/ab.mjs writes them there).
  for (const id of ['TS7DS01', 'TS7DS02']) {
    const f = join(root, 'autobuild/reports', `${id}.review.md`);
    if (!existsSync(f) || statSync(f).size === 0 || readFileSync(f, 'utf8').trim() === '') {
      bad.push(`autobuild/reports/${id}.review.md is missing or empty: the independent review of ${id} did not finish`);
    }
  }
  done('accept');
}

// ---------------------------------------------------------------- docs
function section(text, heading) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l === heading);
  if (i < 0) return null;
  const level = heading.match(/^#+/)[0].length;
  const end = lines.findIndex((l, j) => j > i && new RegExp(`^#{1,${level}} `).test(l));
  return lines.slice(i, end < 0 ? undefined : end).join('\n');
}
const flat = (text) => text.replace(/\s+/g, ' ');

function checkDocs() {
  const base = planCommit();
  const files = ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/THREAT_MODEL.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/KPI_LOG.md', 'docs/HUMAN_TODO.md', 'docs/RUNBOOK.md'];
  if (!base) bad.push('no commit "autobuild: plan for erp-final-TS7D" to compare with');
  else {
    for (const l of git('diff', '--numstat', base, '--', ...files).stdout.trim().split('\n').filter(Boolean)) {
      const [, removed, file] = l.split('\t');
      if (removed !== '0') bad.push(`${file}: ${removed} line(s) removed or changed (added lines only)`);
    }
  }
  const arch = read('docs/ARCHITECTURE.md');
  const s1 = section(arch, '## 1. Components') ?? '';
  const row = s1.split('\n').find((l) => l.startsWith('| `packages/regions`'));
  if (!row) bad.push('ARCHITECTURE section 1: no row starting with | `packages/regions`');
  else for (const w of ['signEnvelope', 'verifyEnvelope', 'sendEnvelope', 'MemorySeenStore', 'readLimited', 'tenantId', 'TS7D']) if (!row.includes(w)) bad.push(`ARCHITECTURE section 1 row lacks ${w}`);
  const s2 = section(arch, '## 2. Dependency rules') ?? '';
  if (!/^regions\s+->\s+db \(\/id only\)/m.test(s2)) bad.push('ARCHITECTURE section 2: no line "regions -> db (/id only)" in the table');
  const bullet = s2.split('\n').find((l) => l.startsWith('- `packages/regions`'));
  if (!bullet || !['server-admin', 'server-only', 'TS7D'].every((w) => bullet.includes(w))) {
    bad.push('ARCHITECTURE section 2: a bullet starting "- `packages/regions`" naming server-admin, server-only and TS7D');
  }
  const how = section(read('docs/HOWTO.md'), '## Make and rotate the region signing keys');
  if (!how) bad.push('HOWTO: no section "## Make and rotate the region signing keys"');
  else {
    for (const w of ['pnpm regions:keygen', '--kid', 'CONTROL_PLANE_SIGNING_KEY', 'CONTROL_PLANE_PUBLIC_KEYS', 'REGION_SIGNING_KEY', 'REGION_PUBLIC_KEYS', 'loadPublicKeys', 'expectFrom', 'password manager', 'never goes into `CONTROL_PLANE_PUBLIC_KEYS`']) {
      if (!flat(how).includes(w)) bad.push(`HOWTO section lacks ${w}`);
    }
    const steps = ['1. Make a pair with a new kid', '2. Add the new public key', '3. Switch the private key', '4. Remove the old public key'];
    let at = -1;
    for (const st of steps) {
      const i = how.split('\n').findIndex((l, j) => j > at && l.startsWith(st));
      if (i < 0) {
        bad.push(`HOWTO rotation: no line starting "${st}" after the previous step (new public key first, old one removed last)`);
        break;
      }
      at = i;
    }
  }
  const tm = section(read('docs/THREAT_MODEL.md'), '## Signed messages between the control plane and the regions (track TS7D)');
  if (!tm) bad.push('THREAT_MODEL: no section "## Signed messages between the control plane and the regions (track TS7D)"');
  else {
    for (const w of ['Ed25519', 'replay', 'SeenStore', 'stale', 'wrong_recipient', 'wrong_sender', 'expectFrom', 'TS7E', 'vector.json', '`maxBytes + 1`', '`2 × maxSkewSeconds`', 'same transaction']) {
      if (!flat(tm).includes(w)) bad.push(`THREAT_MODEL section lacks ${w}`);
    }
    const rows = tm.split('\n').filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l)).slice(1);
    if (rows.length < 8) bad.push(`THREAT_MODEL table: ${rows.length} rows, want at least 8`);
    for (const r of rows) {
      const cells = r.split('|').slice(1, -1).map((c) => c.trim());
      const proofs = [...(cells[3] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      if (!proofs.length) bad.push(`THREAT_MODEL row "${cells[1]?.slice(0, 40)}": the proof cell names no file`);
      for (const p of proofs) if (!existsSync(join(root, p))) bad.push(`THREAT_MODEL proof ${p} does not exist`);
    }
  }
  const report = read('docs/BUILD_REPORT.md');
  const heads = report.split('\n').filter((l) => l.startsWith('## '));
  if (heads.at(-1) !== '## Final build, track TS7D') bad.push('BUILD_REPORT: the last ## heading must be "## Final build, track TS7D"');
  else {
    const sec = section(report, '## Final build, track TS7D');
    for (const w of ['KRG1', 'K1', 'K2', 'regions-messages', 'pnpm test:e2e', 'TS7DS01', 'TS7DS02', 'Not verified']) if (!sec.includes(w)) bad.push(`BUILD_REPORT section lacks ${w}`);
  }
  const dec = read('docs/DECISIONS.md');
  const dh = dec.split('\n').filter((l) => l.startsWith('## '));
  if (dh.at(-1) !== '## Final build, track TS7D') bad.push('DECISIONS: the last ## heading must be "## Final build, track TS7D"');
  else {
    const sec = section(dec, '## Final build, track TS7D');
    for (const id of ['TS7DS01', 'TS7DS02', 'TS7DS03', 'TS7DS04']) if (!sec.split('\n').some((l) => l.startsWith(`- ${id}:`))) bad.push(`DECISIONS: no line "- ${id}: …" under the TS7D heading`);
    const reuse = sec.split('\n').filter((l) => /reuse existing .* instead of port/.test(l));
    if (reuse.length < 6) bad.push(`DECISIONS: ${reuse.length} "reuse existing <thing> instead of port" lines under the TS7D heading, want at least 6`);
    for (const w of ['wrong_sender', 'tenantId', 'readLimited', 'haiku, sonnet and opus']) if (!sec.includes(w)) bad.push(`DECISIONS: the TS7D lines do not mention ${w}`);
  }
  done('docs');
}

const commands = { vector: checkVector, rules: checkRules, krg1: checkKrg1, send: checkSend, keygen: checkKeygen, allow: checkAllow, accept: checkAccept, docs: checkDocs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/ts7d-checks.mjs ${Object.keys(commands).join('|')}`);
  process.exit(2);
}
await commands[cmd]();
