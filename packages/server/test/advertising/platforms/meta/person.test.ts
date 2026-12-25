// @vitest-environment node
// Which error a person must settle (Q41.1553, 4), against `cases/errors.json` and every code of the
// wire's fixtures.
import { describe, expect, it } from 'vitest';
import { fixtureFiles } from '../../../../../ads-wire-meta/test/fixture-files.ts';
import { personFor } from '../../../../src/advertising/platforms/meta/person.ts';
import { errorCases } from './cases/errors.ts';

const ORIGINS = ['managed', 'connected'] as const;

describe('each row of errors.json', () => {
  it.each(errorCases().map((c) => [`${c.code} ${c.operation} ${c.origin}`, c] as const))(
    '%s',
    (_name, c) => {
      expect(personFor(c.code, c)).toEqual(c.person);
    },
  );
});

describe('the codes of the wire’s fixtures', () => {
  const heard = [...fixtureFiles('error'), ...fixtureFiles('answer')].flatMap(([path, fixture]) => {
    const code = (fixture as { error?: { code?: string } }).error?.code;
    return code === undefined ? [] : [{ code, operation: path.split('/')[0] ?? '' }];
  });
  /** Whether the table of Q41.1553, 4 has a row for it, on any operation. */
  const inTable = (code: string, operation: string, managed: boolean) => {
    const [first, second] = code.split('/').map(Number);
    const long = [3858079, 3858081, 3858152, 3858634, 3858636];
    if (long.includes(first ?? 0) || long.includes(second ?? 0)) return true;
    if (/^(dsa_name_missing|our_name_missing|dsa_name_too_long|dsa_unclear)$/.test(code)) {
      return true;
    }
    const right = first === 10 || ((first ?? 0) >= 200 && (first ?? 0) <= 299);
    const page = /^(listLeadForms|createLeadForm|subscribeLeads|listLeads)$/.test(operation);
    const extra = /^(readPageFields|removeLeadField)$/.test(operation);
    return right && (page || extra || (managed && /^createAd(Group)?$/.test(operation)));
  };

  it('give nobody a task unless the table has a row', () => {
    expect(heard.length).toBeGreaterThan(50);
    for (const { code, operation } of heard) {
      for (const origin of ORIGINS) {
        const person = personFor(code, { operation, origin });
        const what = `${code} ${operation} ${origin}`;
        expect(person !== null, what).toBe(inTable(code, operation, origin === 'managed'));
      }
    }
  });

  it.each(['', 'constructor', '100', '199', '300', '100/200', '38580790', '-1', 'http_502', '10a'])(
    'has no word on %j',
    (code) => {
      expect(personFor(code, { operation: 'createLeadForm', origin: 'managed' })).toBeNull();
    },
  );
});
