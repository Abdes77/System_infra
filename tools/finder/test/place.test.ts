// The rule for one row of the release (tools/finder/place.mjs): every reason of dropping with its
// edge, the order of the reasons, and what a kept place holds.
import { describe, expect, it } from 'vitest';
import datasets from '../datasets.json';
import { toPlace } from '../place.mjs';

const rules = { countries: ['SE', 'US'], datasets };

const source = (dataset: string | null) => ({ property: '', dataset });

const row = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'a1',
  names: { primary: 'Kalum Cafe' },
  addresses: [
    {
      freeform: '1 Vela Street',
      locality: 'Uppsala',
      postcode: '753 20',
      region: 'SE-C',
      country: 'SE',
    },
  ],
  websites: ['https://kalum.example/'],
  phones: ['+46 70 174 06 05'],
  emails: ['info@kalum.example'],
  taxonomy: { primary: 'cafe', hierarchy: ['food_and_drink', 'cafe'], alternates: null },
  basic_category: null,
  sources: [source('meta'), source('Overture')],
  confidence: 0.9,
  operating_status: 'open',
  longitude: 17.6389,
  latitude: 59.8586,
  ...fields,
});

const address = (fields: Record<string, unknown>) => ({
  addresses: [
    { freeform: null, locality: null, postcode: null, region: null, country: 'SE', ...fields },
  ],
});

const ruled = (fields: Record<string, unknown> = {}) => toPlace(row(fields), rules);
const kept = (fields: Record<string, unknown> = {}) => {
  const answer = ruled(fields);
  if (!('place' in answer)) throw new Error(`dropped: ${answer.dropped}`);
  return answer.place;
};

describe('a row that is dropped', () => {
  it('for its country: that of the first address, or none', () => {
    const dropped = { dropped: 'country' };
    expect(ruled(address({ country: 'DE' }))).toEqual(dropped);
    expect(ruled(address({ country: null }))).toEqual(dropped);
    for (const addresses of [[], null, undefined, [null]])
      expect(ruled({ addresses })).toEqual(dropped);
    expect(ruled({ addresses: [{ country: 'DE' }, { country: 'SE' }] })).toEqual(dropped);
    expect(kept({ addresses: [{ country: 'SE' }, { country: 'DE' }] }).country).toBe('SE');
  });

  it('because it is closed; a status that is missing is kept', () => {
    for (const operating_status of ['permanently_closed', 'temporarily_closed', ''])
      expect(ruled({ operating_status })).toEqual({ dropped: 'closed' });
    for (const operating_status of [null, undefined, 'open'])
      expect(ruled({ operating_status })).toHaveProperty('place');
  });

  it('for a confidence under 0.6 or none; 0.6 is kept', () => {
    expect(kept({ confidence: 0.6 }).confidence).toBe(600);
    for (const confidence of [0.5999, 0, null, undefined, Number.NaN, '0.9'])
      expect(ruled({ confidence })).toEqual({ dropped: 'confidence' });
  });

  it('for one dataset that may not be taken, named', () => {
    const of = (...names: (string | null)[]) => ruled({ sources: names.map(source) });
    expect(of('meta', 'Never Heard Of')).toEqual({ dropped: 'dataset', dataset: 'Never Heard Of' });
    expect(of('meta', 'AllThePlaces')).toEqual({ dropped: 'dataset', dataset: 'AllThePlaces' });
    expect(of('meta', null)).toEqual({ dropped: 'dataset', dataset: '(none)' });
    for (const sources of [[], null])
      expect(ruled({ sources })).toEqual({ dropped: 'dataset', dataset: '(none)' });
    expect(of('meta', 'Foursquare', 'Overture', 'Overture-signals')).toHaveProperty('place');
  });

  it('for AllThePlaces whatever the list says, and for one the list does not take', () => {
    const list = [
      { dataset: 'AllThePlaces', take: true },
      { dataset: 'meta', take: false },
    ];
    for (const name of ['AllThePlaces', 'meta'])
      expect(toPlace(row({ sources: [source(name)] }), { ...rules, datasets: list })).toEqual({
        dropped: 'dataset',
        dataset: name,
      });
  });

  it('for no name', () => {
    for (const names of [
      null,
      {},
      { primary: null },
      { primary: '' },
      { primary: '   ' },
      { primary: '\u0007\n' },
      { primary: '\u200b' },
      { primary: 'info@kalum.example' },
    ])
      expect(ruled({ names })).toEqual({ dropped: 'name' });
  });

  it('for no position', () => {
    for (const fields of [
      { latitude: null },
      { longitude: undefined },
      { latitude: Number.NaN },
      { longitude: Number.POSITIVE_INFINITY },
      { latitude: 90.0000001 },
      { latitude: -91 },
      { longitude: 180.0000001 },
      { longitude: -181 },
    ])
      expect(ruled(fields)).toEqual({ dropped: 'position' });
    expect(kept({ latitude: -90, longitude: 180 })).toMatchObject({ lat: -90, lng: 180 });
  });

  it('for having no id, which could not be packed', () => {
    expect(ruled({ id: null })).toEqual({ dropped: 'id' });
  });

  it('for the first reason in the order', () => {
    const faults: [string, Record<string, unknown>][] = [
      ['country', address({ country: 'DE' })],
      ['closed', { operating_status: 'permanently_closed' }],
      ['confidence', { confidence: 0.1 }],
      ['dataset', { sources: [source('AllThePlaces')] }],
      ['name', { names: null }],
      ['position', { latitude: null }],
    ];
    for (const [n, [reason]] of faults.entries()) {
      const all = Object.assign({}, ...faults.slice(n).map(([, fields]) => fields));
      expect(ruled(all)).toMatchObject({ dropped: reason });
    }
  });
});

describe('the place of a kept row', () => {
  it('has the members of the format', () => {
    expect(kept()).toEqual({
      id: 'a1',
      name: 'Kalum Cafe',
      category: 'cafe',
      otherCategories: [],
      country: 'SE',
      region: 'C',
      city: 'Uppsala',
      postalCode: '753 20',
      street: '1 Vela Street',
      lat: 59.8586,
      lng: 17.6389,
      site: 'https://kalum.example/',
      phone: '+46701740605',
      confidence: 900,
      source: 'overture',
    });
  });

  it('has null for what the row does not have', () => {
    expect(
      kept({
        ...address({ locality: ' ', region: 'SE-' }),
        websites: [],
        phones: [],
        taxonomy: null,
      }),
    ).toMatchObject({
      region: null,
      city: null,
      postalCode: null,
      street: null,
      site: null,
      phone: null,
      category: 'other',
      otherCategories: [],
    });
    expect(kept({ websites: null, phones: null })).toMatchObject({ site: null, phone: null });
  });

  it('keeps a region that does not begin with the country', () => {
    expect(kept(address({ region: 'US-IL' })).region).toBe('US-IL');
    expect(kept(address({ region: 'Uppland' })).region).toBe('Uppland');
  });

  it('cuts the name to 200 characters, without control characters', () => {
    expect(kept({ names: { primary: ' Ka\u0000lum\u007f ' } }).name).toBe('Kalum');
    expect(kept({ names: { primary: '𝄞'.repeat(300) } }).name).toBe('𝄞'.repeat(200));
  });

  it('has the other categories once each, without its own and without the unmapped', () => {
    const alternates = ['bakery', 'cafe', 'bakery', 'never_heard_of', 'bar'];
    const place = kept({ taxonomy: { primary: 'cafe', hierarchy: null, alternates } });
    expect(place.category).toBe('cafe');
    expect(place.otherCategories).toEqual(['bakery', 'pub_bar']);
  });

  it('has the first http website without query, fragment and user name', () => {
    const site = (...websites: (string | null)[]) => kept({ websites }).site;
    expect(site('kalum.example', 'HTTP://User:secret@Kalum.Example:8080/a/b?q=1#c')).toBe(
      'http://kalum.example:8080/a/b',
    );
    expect(site(null, 'mailto:a@kalum.example', 'https://', 'https://b.example')).toBe(
      'https://b.example/',
    );
    expect(site('kalum.example', 'www.kalum.example')).toBeNull();
    expect(site('https://b.example/info@kalum.example')).toBe('https://b.example/');
    expect(site('https://b.example/to/info%40kalum.example')).toBe('https://b.example/');
    expect(site('https://b.example/to/info%2540kalum.example')).toBe('https://b.example/');
    expect(site(`https://b.example/${'a'.repeat(900)}`)).toBe('https://b.example/');
  });

  it('does not take the front page of a site that many share for that of the place', () => {
    const site = (...websites: string[]) => kept({ websites }).site;
    expect(site('https://social.example/@kalum', 'https://b.example')).toBe('https://b.example/');
    expect(site('https://maps.example/place/Kalum/@59.85,17.63,17z')).toBeNull();
    expect(site('https://social.example/%40kalum')).toBeNull();
  });

  it('takes no host without a dot for a website', () => {
    const site = (...websites: string[]) => kept({ websites }).site;
    expect(site('http://http://kalum.example/', 'http://b.example/a')).toBe('http://b.example/a');
    for (const website of ['http://none', 'http://n/a', 'http://localhost:3000/', 'http://[::1]/'])
      expect(site(website)).toBeNull();
  });

  it('has the first number as given, digits and a leading plus', () => {
    const phone = (...phones: (string | null)[]) => kept({ phones }).phone;
    expect(phone(' (+44) (0)20 7946-0000 ', '+1 212 555 0100')).toBe('+4402079460000');
    expect(phone('020 7946 0000')).toBe('02079460000');
    expect(phone('', 'call us', 'a1@kalum.example', '12 34')).toBe('1234');
    expect(phone('call us')).toBeNull();
    expect(phone('tel: +46 70 174 06 05')).toBe('+46701740605');
  });

  it('has no extension and no second number in the number', () => {
    const phone = (...phones: string[]) => kept({ phones }).phone;
    expect(phone('+1 212 555 0100 ext. 5')).toBe('+12125550100');
    expect(phone('tel:+1-212-555-0100;ext=5')).toBe('+12125550100');
    expect(phone('+1 212 555 0100 #5')).toBe('+12125550100');
    expect(phone('46+70')).toBe('46');
    expect(phone('+44 20 7946 0000 / +44 20 7946 0001')).toBe('+442079460000');
    expect(phone('020 7946 0000 / 020 7946 0001', '020 7946 0002')).toBe('02079460002');
  });

  it('counts the confidence in thousandths, rounded down', () => {
    expect(kept({ confidence: 0.99999 }).confidence).toBe(999);
    expect(kept({ confidence: 1 }).confidence).toBe(1000);
  });

  it('never holds an e-mail address', () => {
    const mail = 'info@kalum.example';
    const place = kept({
      id: `a1 ${mail}`,
      names: { primary: `Kalum ${mail} Cafe` },
      ...address({
        freeform: `1 Vela Street, ${mail}`,
        locality: `Uppsala <${mail}>`,
        postcode: 'info @ kalum.example',
        region: `SE-${mail}`,
      }),
      websites: [`https://${mail}`],
      phones: [mail],
    });
    expect(JSON.stringify(place)).not.toMatch(/[@＠﹫]|info/);
    expect(place).toMatchObject({
      name: 'Kalum Cafe',
      street: '1 Vela Street,',
      city: 'Uppsala < >',
      site: 'https://kalum.example/',
      postalCode: null,
    });
    expect(kept({ names: { primary: 'Bar＠Kalum @ Night' } }).name).toBe('Bar Kalum Night');
    expect(kept({ names: { primary: 'Kalum @ No.10' } }).name).toBe('Kalum No.10');
  });
});
