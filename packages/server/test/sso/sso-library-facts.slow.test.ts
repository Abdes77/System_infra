// Library fact S11 of company sign-on (T12ES01; docs/design/part-12.md 9.1): openid-client 6 and
// @node-saml/node-saml 5 run on Node 22 inside the client API's bundle. An entry that imports
// both is bundled with esbuild exactly as tools/build/functions.mjs bundles apps/client's hosted
// function (same options, its FUNCTION_EXTERNALS), then run with `node` from a folder with no
// node_modules. A slow test: `ERP_SLOW_TESTS=1 pnpm test <this file>`.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
import { FUNCTION_EXTERNALS, repoRoot } from '../../../../tools/build/functions.mjs';
import { buildSamlResponse } from '../../../../tools/idp-mock/saml.mjs';

// The entry: what T12ES06a and T12ES07a will call, with no network (the OIDC configuration is
// given, the SAML response comes from the stand-in as the first argument).
const ENTRY = `
import * as oidc from 'openid-client';
import { SAML } from '@node-saml/node-saml';

const input = JSON.parse(process.argv[2]);
const config = new oidc.Configuration(
  { issuer: 'https://idp.example.test', authorization_endpoint: 'https://idp.example.test/authorize' },
  'client-1',
);
const verifier = oidc.randomPKCECodeVerifier();
const url = oidc.buildAuthorizationUrl(config, {
  redirect_uri: 'https://app.example.test/api/auth/sso/callback',
  scope: 'openid email',
  code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
  code_challenge_method: 'S256',
  nonce: oidc.randomNonce(),
  state: oidc.randomState(),
});
const saml = new SAML({
  idpCert: input.certificate,
  issuer: input.sp,
  audience: input.sp,
  callbackUrl: input.acs,
  entryPoint: 'https://idp.example.test/saml/sso',
  wantAssertionsSigned: true,
  wantAuthnResponseSigned: false,
  validateInResponseTo: 'never',
});
const { profile } = await saml.validatePostResponseAsync({ SAMLResponse: input.response });
const login = new URL(await saml.getAuthorizeUrlAsync('', undefined, {}));
let wrapped = 'accepted';
try {
  await saml.validatePostResponseAsync({ SAMLResponse: input.wrapped });
} catch (error) {
  wrapped = error.message;
}
console.log(JSON.stringify({
  node: process.versions.node,
  pkce: url.searchParams.get('code_challenge_method'),
  nameID: profile.nameID,
  attributes: profile.attributes,
  samlRequest: login.searchParams.has('SAMLRequest'),
  wrapped,
}));
`;

// The options of buildFunctions in tools/build/functions.mjs (its banner gives the ES module a
// `require`, `__filename` and `__dirname`, as the hosted function has).
const BANNER = [
  "import { createRequire as __erpCreateRequire } from 'node:module';",
  "import { fileURLToPath as __erpFileURLToPath } from 'node:url';",
  "import { dirname as __erpDirname } from 'node:path';",
  'const require = __erpCreateRequire(import.meta.url);',
  'const __filename = __erpFileURLToPath(import.meta.url);',
  'const __dirname = __erpDirname(__filename);',
].join('\n');

const outDir = mkdtempSync(join(tmpdir(), 'sso-facts-bundle-'));
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

describe('bundle', () => {
  it('S11: openid-client and @node-saml/node-saml run on Node 22 in the client API bundle', async () => {
    const outfile = join(outDir, 'index.mjs');
    const result = await build({
      absWorkingDir: repoRoot,
      // Resolved from packages/server, whose dependencies the client API's bundle inlines.
      stdin: {
        contents: ENTRY,
        resolveDir: join(repoRoot, 'packages', 'server'),
        sourcefile: 'sso-entry.mjs',
        loader: 'js',
      },
      outfile,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'esm',
      metafile: true,
      ignoreAnnotations: true,
      external: [...FUNCTION_EXTERNALS],
      banner: { js: BANNER },
      logLevel: 'silent',
    });
    expect(FUNCTION_EXTERNALS).toEqual([]);
    const inputs = Object.keys(result.metafile.inputs);
    expect(inputs.some((p) => p.includes('/openid-client/'))).toBe(true);
    expect(inputs.some((p) => p.includes('/@node-saml/node-saml/'))).toBe(true);
    expect(inputs.some((p) => p.includes('/xml-crypto/'))).toBe(true);

    const sp = 'https://app.example.test/api/auth/sso/saml/metadata';
    const acs = 'https://app.example.test/api/auth/sso/saml/acs';
    const base = {
      idpEntityId: 'https://idp.corp.example.test/saml',
      audience: sp,
      destination: acs,
      nameId: 'ada@corp.example.test',
      attributes: { email: 'ada@corp.example.test' },
    };
    const good = buildSamlResponse(base);
    const wrapped = buildSamlResponse(base, { fault: 'wrapped' });
    const input = JSON.stringify({
      certificate: good.certificate,
      response: good.base64,
      wrapped: wrapped.base64,
      sp,
      acs,
    });
    // An empty environment: the bundle needs nothing from the process around it.
    const stdout = execFileSync(process.execPath, [outfile, input], {
      cwd: outDir,
      env: {},
      encoding: 'utf8',
    });
    const out = JSON.parse(stdout.trim().split('\n').at(-1) ?? '{}');
    expect(out.node.split('.')[0]).toBe('22');
    expect(out.pkce).toBe('S256');
    expect(out.nameID).toBe('ada@corp.example.test');
    expect(out.attributes).toEqual({ email: 'ada@corp.example.test' });
    expect(out.samlRequest).toBe(true);
    expect(out.wrapped).toMatch(/signature/i);
  });
});
