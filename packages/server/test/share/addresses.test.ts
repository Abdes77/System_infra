// The addresses of a share (step TAS5S04): what is refused, what counts as one address, and that
// the facts for the audit row hold no address.
import { describe, expect, it } from 'vitest';
import { addressHash } from '../../src/email/hash.ts';
import { addressFacts, shareAddresses } from '../../src/share/addresses.ts';

const TENANT = '0190f300-0000-7000-8000-0000000000aa';
const invalidAt = (...places: number[]) => ({
  issues: places.map((i) => ({ path: `emails.${i}`, code: 'invalid' })),
});
const many = (n: number) => Array.from({ length: n }, (_, i) => `p${i}@mail.test`);

describe('addresses', () => {
  it('takes one to five addresses in their order, trimmed', () => {
    expect(shareAddresses(['  b@mail.test ', 'a@mail.test'])).toEqual({
      addresses: ['b@mail.test', 'a@mail.test'],
    });
    expect(shareAddresses(many(5))).toEqual({ addresses: many(5) });
  });

  it('refuses a line break inside an address', () => {
    expect(
      shareAddresses(['a@b.test\nc', 'a\r@b.test', 'a@b\u2028.test', 'a@b\u0085.test']),
    ).toEqual(invalidAt(0, 1, 2, 3));
  });

  it('refuses a header smuggled in behind an address', () => {
    expect(shareAddresses(['a@b.test\r\nBcc: c@d.test'])).toEqual(invalidAt(0));
  });

  it('refuses a second @, and one with nothing on a side', () => {
    expect(shareAddresses(['a@b@c.test', '@b.test', 'a@', 'plain'])).toEqual(invalidAt(0, 1, 2, 3));
  });

  it('refuses angle brackets, so no display name either', () => {
    expect(shareAddresses(['<a@b.test>', 'Ann <a@b.test>'])).toEqual(invalidAt(0, 1));
  });

  it('refuses what is empty, too long or no text', () => {
    const long = `${'a'.repeat(250)}@b.test`;
    expect(shareAddresses(['  ', long, 5 as unknown as string])).toEqual(invalidAt(0, 1, 2));
  });

  it('names each bad place and no address, before it counts', () => {
    const answer = shareAddresses([...many(6), 'secret word@b.test']);
    expect(answer).toEqual(invalidAt(6));
    expect(JSON.stringify(answer)).not.toContain('secret');
  });

  it('refuses six different addresses and an empty list', () => {
    expect(shareAddresses(many(6))).toEqual({ issues: [{ path: 'emails', code: 'too_many' }] });
    expect(shareAddresses([])).toEqual({ issues: [{ path: 'emails', code: 'required' }] });
  });

  it('takes two spellings of one address once, the first as it was typed', () => {
    expect(shareAddresses(['Ann@Mail.test', ' ann@mail.TEST ', 'b@mail.test'])).toEqual({
      addresses: ['Ann@Mail.test', 'b@mail.test'],
    });
    expect(shareAddresses([...many(5), 'P0@MAIL.test'])).toEqual({ addresses: many(5) });
  });

  it('takes a domain of another script, and says it as it was written', () => {
    const address = 'anna@Пример.испытание';
    expect(shareAddresses([address])).toEqual({ addresses: [address] });
    expect(addressFacts(TENANT, [address]).domains).toEqual(['пример.испытание']);
  });

  it('says of the addresses how many, their domains once and sorted, and their fingerprints', () => {
    const addresses = ['Ann@Zeta.test', 'bob@alpha.test', 'cy@zeta.TEST'];
    const facts = addressFacts(TENANT, addresses);
    expect(facts).toEqual({
      addresses: 3,
      domains: ['alpha.test', 'zeta.test'],
      hashes: addresses.map((a) => addressHash(TENANT, a)),
    });
    expect(facts.hashes[0]).toBe(addressHash(TENANT, 'ann@zeta.test'));
    expect(JSON.stringify(facts)).not.toMatch(/ann|bob|cy|@/i);
    expect(addressFacts(TENANT, [])).toEqual({ addresses: 0, domains: [], hashes: [] });
  });
});
