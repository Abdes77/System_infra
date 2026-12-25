// Invented rows in the shape of an Overture release, always the same for a seed: what every test of
// part 39 searches in. Nothing here says anything about the open data. City names and their middles
// are real; names of places and streets are made of syllables, sites and e-mail addresses end in
// `.example`, and telephone numbers are from ranges kept for fiction (Ofcom, ARCEP, PTS, NANP
// 555-0100 to 0199) or, for Norway, begin with 00, which no Norwegian number does.

export const INVENTED_COUNTRIES = ['SE', 'NO', 'FR', 'GB', 'US'];

/** Share of the places per country; GB takes what rounding leaves. */
const SHARES = { SE: 0.15, NO: 0.1, FR: 0.2, GB: 0.4, US: 0.15 };

/** name, region, latitude, longitude, share of the country, US area code. The first is the dense one. */
const CITIES = {
  SE: [
    ['Stockholm', 'AB', 59.3293, 18.0686, 40],
    ['Göteborg', 'O', 57.7089, 11.9746, 14],
    ['Malmö', 'M', 55.605, 13.0038, 10],
    ['Uppsala', 'C', 59.8586, 17.6389, 8],
    ['Västerås', 'U', 59.6099, 16.5448, 6],
    ['Örebro', 'T', 59.2753, 15.2134, 6],
    ['Linköping', 'E', 58.4108, 15.6214, 6],
    ['Umeå', 'AC', 63.8258, 20.263, 5],
    ['Luleå', 'BD', 65.5848, 22.1547, 5],
  ],
  NO: [
    ['Oslo', '03', 59.9139, 10.7522, 40],
    ['Bergen', '46', 60.3913, 5.3221, 16],
    ['Trondheim', '50', 63.4305, 10.3951, 12],
    ['Stavanger', '11', 58.97, 5.7331, 10],
    ['Drammen', '31', 59.7439, 10.2045, 6],
    ['Tromsø', '55', 69.6492, 18.9553, 6],
    ['Kristiansand', '42', 58.1599, 8.0182, 5],
    ['Bodø', '18', 67.2804, 14.4049, 5],
  ],
  FR: [
    ['Paris', 'IDF', 48.8566, 2.3522, 40],
    ['Lyon', 'ARA', 45.764, 4.8357, 12],
    ['Marseille', 'PAC', 43.2965, 5.3698, 12],
    ['Toulouse', 'OCC', 43.6047, 1.4442, 8],
    ['Nantes', 'PDL', 47.2184, -1.5536, 7],
    ['Lille', 'HDF', 50.6292, 3.0573, 7],
    ['Bordeaux', 'NAQ', 44.8378, -0.5792, 6],
    ['Strasbourg', 'GES', 48.5734, 7.7521, 4],
    ['Rennes', 'BRE', 48.1173, -1.6778, 4],
  ],
  GB: [
    ['London', 'ENG', 51.5074, -0.1276, 72],
    ['Birmingham', 'ENG', 52.4862, -1.8904, 6],
    ['Manchester', 'ENG', 53.4808, -2.2426, 5],
    ['Leeds', 'ENG', 53.8008, -1.5491, 4],
    ['Bristol', 'ENG', 51.4545, -2.5879, 3],
    ['Liverpool', 'ENG', 53.4084, -2.9916, 3],
    ['Glasgow', 'SCT', 55.8642, -4.2518, 3],
    ['Edinburgh', 'SCT', 55.9533, -3.1883, 2],
    ['Cardiff', 'WLS', 51.4816, -3.1791, 1],
    ['Belfast', 'NIR', 54.5973, -5.9301, 1],
  ],
  US: [
    ['New York', 'NY', 40.7128, -74.006, 34, '212'],
    ['Chicago', 'IL', 41.8781, -87.6298, 16, '312'],
    ['Los Angeles', 'CA', 34.0522, -118.2437, 14, '213'],
    ['Houston', 'TX', 29.7604, -95.3698, 9, '713'],
    ['Seattle', 'WA', 47.6062, -122.3321, 7, '206'],
    ['Denver', 'CO', 39.7392, -104.9903, 6, '303'],
    ['Boston', 'MA', 42.3601, -71.0589, 6, '617'],
    ['Springfield', 'MA', 42.1015, -72.5898, 6, '413'],
    ['Springfield', 'IL', 39.7817, -89.6501, 2, '217'],
  ],
};

/** `taxonomy.primary` and its parent in the release. */
const KINDS = [
  ['cafe', 'food_and_drink', 'Cafe'],
  ['restaurant', 'food_and_drink', 'Kitchen'],
  ['bakery', 'food_and_drink', 'Bakery'],
  ['bar', 'food_and_drink', 'Bar'],
  ['hair_salon', 'lifestyle_services', 'Hair'],
  ['beauty_salon', 'lifestyle_services', 'Beauty'],
  ['general_dentistry', 'health_care', 'Dental'],
  ['accountant', 'services_and_business', 'Accounts'],
  ['plumbing', 'services_and_business', 'Plumbing'],
  ['electrician', 'services_and_business', 'Electric'],
  ['advertising_agency', 'services_and_business', 'Studio'],
  ['pet_store', 'shopping', 'Pets'],
  ['florist', 'shopping', 'Flowers'],
  ['clothing_store', 'shopping', 'Wear'],
  ['hotel', 'lodging', 'Hotel'],
  ['gym', 'sports_and_recreation', 'Gym'],
];

const SYLLABLES = 'bar vel ni tor ka lum sa ri den mo fe ga hul pi ro ta vi zen qua or'.split(' ');
const SUFFIXES = {
  SE: ['', ' Åby', ' & Söner'],
  NO: ['', ' Ås', ' Øst'],
  FR: ['', ' Frères', ' Été'],
};
const STREETS = { SE: 'gatan', NO: 'veien', FR: ' Rue', GB: ' Road', US: ' Street' };
const DATASETS = [
  'meta',
  'meta',
  'meta',
  'Microsoft',
  'Microsoft',
  'Foursquare',
  'PinMeTo',
  'Krick',
];
const FRENCH_FICTION = ['1 99 00', '2 61 91', '3 53 01', '4 65 71', '5 36 49', '6 39 98'];
/** London districts; `E1` and `E16` are the pair whose codes must keep their space. */
const LONDON = ['E1', 'E16', 'E2', 'EC1A', 'N1', 'SE1', 'SW1A', 'W1', 'WC2', 'NW1'];
const GB_AREAS = {
  Birmingham: 'B',
  Manchester: 'M',
  Leeds: 'LS',
  Bristol: 'BS',
  Liverpool: 'L',
  Glasgow: 'G',
  Edinburgh: 'EH',
  Cardiff: 'CF',
  Belfast: 'BT',
};
const LETTERS = 'ABDEFGHJLNPQRSTUWXYZ';

/** The kinds of rows that are dropped, in the order they come; every 20th kept row brings one. */
const FAULTS = [
  'country',
  'closed',
  'confidence',
  'dataset',
  'name',
  'position',
  'closed and confidence',
  'unknown dataset',
  'no address',
  'no confidence',
];

/** mulberry32, as in tools/finder/fixtures/sample.mjs. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What makes the rows of one call: the random numbers and the number of the next id. */
function maker(seed) {
  const random = seeded(seed);
  const below = (n) => Math.floor(random() * n);
  const pick = (list) => list[below(list.length)];
  const digits = (n) => String(below(10 ** n)).padStart(n, '0');
  const hex = (n) =>
    below(16 ** n)
      .toString(16)
      .padStart(n, '0');
  let next = 0;

  const word = () => {
    let text = pick(SYLLABLES) + pick(SYLLABLES);
    if (random() < 0.4) text += pick(SYLLABLES);
    return text;
  };
  const capital = (text) => text[0].toUpperCase() + text.slice(1);

  const postcode = (country, city, k) => {
    if (country === 'GB') {
      // The first two places of London are the two codes of the brief.
      if (city === 'London' && k < 2) return ['E1 6AN', 'E16 4AA'][k];
      const district = city === 'London' ? pick(LONDON) : `${GB_AREAS[city]}${1 + below(9)}`;
      return `${district} ${1 + below(9)}${pick(LETTERS)}${pick(LETTERS)}`;
    }
    if (country === 'SE') {
      const code = `${100 + below(880)}${digits(2)}`;
      return random() < 0.5 ? code : `${code.slice(0, 3)} ${code.slice(3)}`;
    }
    return country === 'NO' ? digits(4) : digits(5);
  };

  const phone = (country, city, area) => {
    if (country === 'SE') return `+46 70 174 ${String(605 + below(95)).padStart(4, '0')}`;
    if (country === 'NO') return `+47 00 ${digits(2)} ${digits(2)} ${digits(2)}`;
    if (country === 'FR') return `+33 ${pick(FRENCH_FICTION)} ${digits(2)} ${digits(2)}`;
    if (country === 'US') return `+1 ${area}-555-01${digits(2)}`;
    return city === 'London' ? `+44 20 7946 0${digits(3)}` : `+44 1632 960${digits(3)}`;
  };

  /** A row the import keeps. `k` counts the places of the city from 0. */
  return function row(country, [city, region, lat, lng, , area], dense, k) {
    next += 1;
    const id = `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${String(next).padStart(12, '0')}`;
    const own = word();
    const slug = `${own}-${next}`;
    const [primary, parent, label] = pick(KINDS);
    const name = `${capital(own)} ${label}${pick(SUFFIXES[country] ?? [''])}`;
    // Sums of two numbers, so that places are closer together around the middle. No sine or
    // logarithm: they may differ between machines.
    const wide = dense ? (city === 'London' ? 0.07 : 0.05) : 0.025;
    const around = () => random() + random() - 1;
    const status = random();
    const sources = [
      { property: '', dataset: pick(DATASETS) },
      { property: '/properties/confidence', dataset: 'Overture' },
    ];
    if (status < 0.7)
      sources.push({ property: '/properties/operating_status', dataset: 'Overture-signals' });
    const share = random();
    return {
      id,
      names: { primary: name },
      addresses: [
        {
          freeform: `${1 + below(200)} ${capital(word())}${STREETS[country]}`,
          locality: random() < 0.03 ? null : city,
          postcode:
            random() < 0.04 && !(city === 'London' && k < 2) ? null : postcode(country, city, k),
          region: random() < 0.04 ? null : `${country}-${region}`,
          country,
        },
      ],
      websites:
        share < 0.6
          ? [`https://www.${slug}.example/`]
          : share < 0.7
            ? [`http://${slug}.example/start?from=list#top`]
            : null,
      phones: random() < 0.8 ? [phone(country, city, area)] : null,
      emails: random() < 0.5 ? [`info@${slug}.example`] : null,
      taxonomy:
        random() < 0.04
          ? null
          : {
              primary,
              hierarchy: [parent, primary],
              alternates: random() < 0.2 ? [pick(KINDS)[0], primary] : null,
            },
      basic_category: null,
      sources,
      // Some stand on the edge that is still kept.
      confidence: random() < 0.02 ? 0.6 : Math.round((0.6 + random() * 0.4) * 10000) / 10000,
      operating_status: status < 0.7 ? 'open' : null,
      longitude: Math.round((lng + around() * wide * (dense ? 1.4 : 1)) * 1e7) / 1e7,
      latitude: Math.round((lat + around() * wide) * 1e7) / 1e7,
    };
  };
}

/** Some kept rows carry an e-mail address where it does not belong. */
function misplaceAddress(row, n) {
  const address = `post@row${n}.example`;
  if (n % 97 === 7) row.names = { primary: `${row.names.primary} ${address}` };
  if (n % 89 === 11) row.websites = [`mailto:${address}`, `http://${address}/kontakt/${address}`];
  if (n % 101 === 13) row.addresses[0].freeform = `${row.addresses[0].freeform}, ${address}`;
}

/** Gives `row` the fault, and says what `toPlace` is to answer for it. */
function spoil(row, fault, turn) {
  const of = (list) => list[turn % list.length];
  const [address] = row.addresses;
  switch (fault) {
    case 'country':
      address.country = of(['DE', 'DK', null]);
      return { dropped: 'country' };
    case 'no address':
      row.addresses = of([[], null]);
      return { dropped: 'country' };
    case 'closed':
      row.operating_status = of(['permanently_closed', 'temporarily_closed']);
      return { dropped: 'closed' };
    case 'closed and confidence':
      row.operating_status = 'permanently_closed';
      row.confidence = 0.2;
      return { dropped: 'closed' };
    case 'confidence':
      row.confidence = of([0.5999, 0.2, 0]);
      return { dropped: 'confidence' };
    case 'no confidence':
      row.confidence = null;
      return { dropped: 'confidence' };
    case 'dataset':
      row.sources.splice(1, 0, { property: '', dataset: 'AllThePlaces' });
      return { dropped: 'dataset', dataset: 'AllThePlaces' };
    case 'unknown dataset':
      row.sources[0].dataset = 'Never Heard Of';
      return { dropped: 'dataset', dataset: 'Never Heard Of' };
    case 'name':
      row.names = of([{ primary: '' }, { primary: '   ' }, { primary: null }, null]);
      return { dropped: 'name' };
    default: {
      const [member, value] = of([
        ['latitude', 91],
        ['longitude', 181],
        ['latitude', null],
        ['longitude', Number.NaN],
      ]);
      row[member] = value;
      return { dropped: 'position' };
    }
  }
}

function* generate(seed, places, expected) {
  const row = maker(seed);
  const amounts = INVENTED_COUNTRIES.map((c) => Math.floor(places * SHARES[c]));
  amounts[INVENTED_COUNTRIES.indexOf('GB')] += places - amounts.reduce((a, b) => a + b, 0);
  const extra = Math.round(places * 0.05);
  const pickCity = seeded(seed + 1);

  let kept = 0;
  let dropped = 0;
  for (const [c, country] of INVENTED_COUNTRIES.entries()) {
    const cities = CITIES[country];
    const total = cities.reduce((sum, city) => sum + city[4], 0);
    const inCity = cities.map(() => 0);
    for (let n = 0; n < amounts[c]; n += 1) {
      // Every city first gets one place, so that a small catalogue has them all.
      let at = n;
      if (n >= cities.length) {
        let left = pickCity() * total;
        at = 0;
        while (left >= cities[at][4]) {
          left -= cities[at][4];
          at += 1;
        }
      }
      const good = row(country, cities[at], at === 0, inCity[at]);
      inCity[at] += 1;
      kept += 1;
      misplaceAddress(good, kept);
      yield good;

      while (dropped < Math.floor((kept * extra) / places)) {
        const fault = FAULTS[dropped % FAULTS.length];
        const bad = row(country, cities[at], at === 0, inCity[at] + 2);
        expected.set(bad.id, spoil(bad, fault, Math.floor(dropped / FAULTS.length)));
        dropped += 1;
        yield bad;
      }
    }
  }
}

/**
 * `places` rows the import keeps, and about 5 % more that it drops. `expected` holds, by id, what
 * `toPlace` is to answer for each of those; it is filled as the rows are made.
 * @param {{ seed?: number, places?: number }} [options]
 * @returns {Generator<any> & { expected: Map<string, { dropped: string, dataset?: string }> }}
 */
export function inventedRows({ seed = 3900, places = 20000 } = {}) {
  const expected = new Map();
  return Object.assign(generate(seed, places, expected), { expected });
}
