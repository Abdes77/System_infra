// Every code by which the server says why an import did not start or did not work has a text and a
// next step (`views/settings/imports/reasons.ts`, QU06.15). The codes are read from the server's
// sources, so that a new one is noticed here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERAL_REASON, REASONS, reasonOf } from '../src/views/settings/imports/reasons';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const catalogs = ['en', 'ar-XB'].map(
  (lang) => [lang, JSON.parse(read(`packages/i18n/locales/${lang}.json`))] as const,
);

const SOURCES = [
  'packages/server/src/import-schedules/fire.ts',
  'packages/server/src/import-schedules/definition.ts',
  'packages/server/src/jobs/records-import.ts',
  'packages/server/src/connectors/call.ts',
  'packages/server/src/datasources/connector-kind.ts',
  'packages/server/src/datasources/rows.ts',
  'packages/server/src/procedures/csv-import.ts',
  'packages/server/src/imports/start.ts',
  'packages/server/src/connectors/oauth/refresh.ts',
];
const EGRESS_TYPES = 'packages/egress/src/types.ts';

/** Words of the sources that look like a code and are none: each says what it is. */
const NOT_CODES = new Set([
  // A grant of a token request, not an answer.
  'client_credentials',
  'refresh_token',
  // The member `code` of an answer and a column of `tenant.imports`.
  'code',
  'type_id',
  // What a vendor's token address answers (`connectors/oauth/refresh.ts`): compared there and kept
  // in the row, never answered; the caller hears `oauth_refresh_failed`, `_paused` or `_unavailable`.
  'oauth_invalid_grant',
  'oauth_refresh_refused',
  'oauth_interaction_required',
  'oauth_consent_required',
  'oauth_invalid_client',
  'oauth_unauthorized_client',
  'oauth_invalid_request',
  'oauth_invalid_scope',
  'oauth_unsupported_grant_type',
  'oauth_temporarily_unavailable',
  'oauth_server_error',
  'oauth_deleted_client',
  'http_401',
  'http_408',
  // What the refresh notes for staff when a vendor is away (`oauth_refresh_outcome_note`), never answered.
  'vendor_away',
  // The kind of object of an audit row.
  'import_schedule',
]);

const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'])\/\/.*$/gm, '$1');

/** The places where a code stands, also one of a single word. */
const PLACES = [
  /\b(?:code|refusal|error|message)\s*(?::|=(?!=))\s*'([a-z0-9_]+)'/g,
  /\b(?:refusal|refused)\(\s*'([a-z0-9_]+)'/g,
  /\b(?:refuse|add|at)\(\s*[^,()]+,\s*'([a-z0-9_]+)'/g,
  /\brefuse\('([a-z0-9_]+)'\)/g,
];

function codesOf(source: string): string[] {
  const text = stripComments(source);
  const found = PLACES.flatMap((place) => [...text.matchAll(place)].map((m) => m[1] ?? ''));
  // And every quoted word with an underscore, wherever it stands.
  const snake = [...text.matchAll(/'([a-z]+(?:_[a-z0-9]+)+)'/g)].map((m) => m[1] ?? '');
  return [...found, ...snake].filter((code) => !NOT_CODES.has(code));
}

function egressCodes(): string[] {
  const union = /export type EgressErrorCode =([^;]+);/.exec(read(EGRESS_TYPES))?.[1] ?? '';
  return [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1] ?? '');
}

const all = () => [
  ...new Set([...SOURCES.flatMap((path) => codesOf(read(path))), ...egressCodes()]),
];

const lookUp = (catalog: unknown, key: string): unknown => {
  const [ns = '', path = ''] = key.split(':');
  return [ns, ...path.split('.')].reduce<unknown>(
    (at, part) => (at as Record<string, unknown> | undefined)?.[part],
    catalog,
  );
};

describe('the reasons of an import', () => {
  it('finds codes in every source', () => {
    for (const path of SOURCES) expect(codesOf(read(path)).length, path).toBeGreaterThan(0);
    expect(egressCodes()).toContain('address_not_public');
    expect(all()).toEqual(expect.arrayContaining(['failed', 'forbidden', 'timeout', 'no_rows']));
  });

  it('has an entry for every code of the sources', () => {
    expect(all().filter((code) => !REASONS.has(code))).toEqual([]);
  });

  it('notices a new code', () => {
    const added = codesOf("return { code: 'brand_new' }; return refusal('vanished');");
    expect(added.filter((code) => !REASONS.has(code))).toEqual(
      expect.arrayContaining(['brand_new', 'vanished']),
    );
  });

  it('has each text in the catalog, in both languages', () => {
    const reasons = [...REASONS.values(), GENERAL_REASON, reasonOf('http_503')];
    for (const [lang, catalog] of catalogs) {
      const missing = reasons
        .flatMap((r) => [r.text, r.next])
        .filter((key) => typeof lookUp(catalog, key) !== 'string');
      expect(missing, lang).toEqual([]);
    }
  });

  it('points to the text of a data source where there is one', () => {
    const [, en] = catalogs[0] as (typeof catalogs)[number];
    for (const [code, reason] of REASONS) {
      if (lookUp(en, `datasources:reason.${code}`) === undefined) continue;
      expect(reason, code).toEqual({
        text: `datasources:reason.${code}`,
        next: `imports:reason.${code}.next`,
      });
      expect(lookUp(en, `imports:reason.${code}.text`), code).toBeUndefined();
    }
  });

  it('gives a general text for an unknown code, and one for a failing sign-in service', () => {
    expect(reasonOf('something_else')).toBe(GENERAL_REASON);
    expect(reasonOf('constructor')).toBe(GENERAL_REASON);
    expect(reasonOf('http_429').text).toBe('imports:reason.http.text');
    expect(reasonOf('http_x')).toBe(GENERAL_REASON);
  });
});
