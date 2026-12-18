// `GET /api/v1/openapi.json` serves the committed document on every hostname, with no cookie and
// no database.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routes } from '../../src/routes/index.ts';
import { OPENAPI_HEADERS } from '../../src/routes/openapi.ts';
import { testApp } from '../../src/testing.ts';

const committed: unknown = JSON.parse(
  readFileSync(new URL('../../../api-contract/openapi/v1.json', import.meta.url), 'utf8'),
);
const PATH = '/api/v1/openapi.json';
const app = testApp({ routes });

describe('GET /api/v1/openapi.json', () => {
  it.each(['a.erp.test', 'app.erp.test', 'nobody.example.org'])(
    'answers the committed document on %s',
    async (host) => {
      const res = await app.as(null, host).get(PATH);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toMatch(/^application\/json/);
      expect(res.headers.get('cache-control')).toBe('public, max-age=300');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(JSON.parse(await res.text())).toEqual(committed);
    },
  );

  it('answers the same with a session cookie, and sets no cookie', async () => {
    const plain = await app.fetch(new Request(`https://a.erp.test${PATH}`));
    const signedIn = await app.fetch(
      new Request(`https://a.erp.test${PATH}`, { headers: { cookie: 'erp_session=abc.def' } }),
    );
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get('set-cookie')).toBeNull();
    expect(signedIn.headers.get('cache-control')).toBe(plain.headers.get('cache-control'));
    expect(await signedIn.text()).toBe(await plain.text());
  });

  it('is one open route module named openapi', () => {
    const found = routes.filter((r) => r.name === 'openapi');
    expect(found).toHaveLength(1);
    expect(found[0]?.stage).toBe('open');
    expect(OPENAPI_HEADERS['cache-control']).toBe('public, max-age=300');
  });

  it('does not answer the document to a POST', async () => {
    const res = await app.fetch(
      new Request(`https://a.erp.test${PATH}`, {
        method: 'POST',
        headers: { origin: 'https://a.erp.test' },
      }),
    );
    expect(res.status).not.toBe(200);
    expect(await res.text()).not.toContain('"openapi"');
  });
});
