// 500 pairs of values that are nearly equal and must never match (Q40.607): 100 per match type.
// Both values have a key and the keys differ, or nothing would be tested; only the two groups
// that say so have values without a key.
import type { MatchType, Stored } from '../../../../src/intake/decide/types.ts';
import { american, british, french } from './people.ts';

export interface NearPair {
  type: MatchType;
  /** What the two differ in. */
  group: string;
  a: Stored;
  b: Stored;
  /** Which of the two have a key; `one`: only `a`. */
  keys: 'both' | 'one' | 'none';
}

export const NO_COUNTRY_CODE = 'without its country code';
export const ONLY_THE_QUERY = 'only the query differs';

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

function group(
  type: MatchType,
  name: string,
  pairs: readonly (readonly [Stored, Stored])[],
  keys: NearPair['keys'] = 'both',
): NearPair[] {
  return pairs.map(([a, b]) => ({ type, group: name, a, b, keys }));
}

/** The last letter replaced by another one. */
const otherEnd = (s: string) => `${s.slice(0, -1)}${s.endsWith('a') ? 'o' : 'a'}`;

// ---------- names ----------

const LATIN = [
  'Helen Marlowe',
  'Peter Oosterling',
  'Femke Zandstra',
  'Clemence Rochebrune',
  'Jasper Kettleby',
  'Lotte Hagedoorn',
  'Etienne Clairval',
  'Beatrice Holm',
  'Geert Koolwijk',
  'Gaspard Lestrange',
  'Tess Applegarth',
  'Merel Tuinstra',
  'Berenice Orval',
  'Reuben Halsey',
  'Eline Postmus',
];
const ARABIC = ['ليلى الحمداني', 'سامي النجار', 'كريم الدباغ', 'هالة الوزان', 'ريم الأندلسي'];
const MIXED = [...LATIN, ...ARABIC];

const TEXT: NearPair[] = [
  ...group(
    'text',
    'one letter more',
    MIXED.map((n) => [n, `${n}${n.slice(-1)}`]),
  ),
  ...group(
    'text',
    'one letter less',
    MIXED.map((n) => [n, n.slice(0, -1)]),
  ),
  ...group('text', 'one other letter', [
    ...LATIN.map((n) => [n, otherEnd(n)] as const),
    ...ARABIC.map((n) => [n, `${n.slice(0, -1)}ث`] as const),
  ]),
  ...group('text', 'é for e', [
    ...LATIN.map((n) => [n, n.replace('e', 'é')] as const),
    ...LATIN.slice(0, 5).map((n) => [n, n.replace('e', 'è')] as const),
  ]),
  ...group(
    'text',
    'a hyphen for the space',
    MIXED.map((n) => [n, n.replace(' ', '-')]),
  ),
];

// ---------- addresses ----------

const LOCALS = [
  'helen.marlowe',
  'peter.oosterling',
  'femke.zandstra',
  'clemence.rochebrune',
  'jasper.kettleby',
  'lotte.hagedoorn',
  'etienne.clairval',
  'beatrice.holm',
  'geert.koolwijk',
  'layla.alhamdani',
  'sami.alnajjar',
  'karim.aldabbagh',
  'hala.alwazzan',
  'reem.alandalusi',
  'gaspard.lestrange',
  'tess.applegarth',
  'merel.tuinstra',
  'berenice.orval',
  'reuben.halsey',
  'eline.postmus',
];
const OTHER_DOMAINS = ['example.org', 'example.net', 'mail.example', 'shop.example.com'];

const EMAIL: NearPair[] = [
  ...group(
    'email',
    'one letter more',
    LOCALS.map((l) => [`${l}@example.com`, `${l}s@example.com`]),
  ),
  ...group(
    'email',
    'one other letter',
    LOCALS.map((l) => [`${l}@example.com`, `${otherEnd(l)}@example.com`]),
  ),
  ...group(
    'email',
    'without the dot',
    LOCALS.map((l) => [`${l}@example.com`, `${l.replace('.', '')}@example.com`]),
  ),
  ...group(
    'email',
    'with a +tag',
    LOCALS.map((l) => [`${l}@example.com`, `${l}+post@example.com`]),
  ),
  ...group(
    'email',
    'another domain',
    LOCALS.map((l, i) => [`${l}@example.com`, `${l}@${OTHER_DOMAINS[i % OTHER_DOMAINS.length]}`]),
  ),
];

// ---------- numbers of telephones ----------

const PHONE: NearPair[] = [
  ...group('phone', 'one digit off', [
    ...upTo(12).map((i) => [british(100 + i).key, british(200 + i).key] as const),
    ...upTo(12).map((i) => [french(1_030 + i).key, french(1_830 + i).key] as const),
    ...upTo(11).map((i) => [american(212, i).key, american(213, i).key] as const),
  ]),
  ...group('phone', 'numbers next to each other', [
    ...upTo(12).map((i) => [british(500 + i).key, british(501 + i).key] as const),
    ...upTo(12).map((i) => [french(7_707 + i).key, french(7_708 + i).key] as const),
    ...upTo(11).map((i) => [american(303, 45 + i).key, american(303, 46 + i).key] as const),
  ]),
  ...group(
    'phone',
    NO_COUNTRY_CODE,
    [
      ...upTo(10).map((i) => british(700 + i)),
      ...upTo(10).map((i) => french(4_200 + i)),
      ...upTo(10).map((i) => american(401 + i, 60 + i)),
    ].map((p) => [p.key, p.national[0] as string] as const),
    'one',
  ),
];

// ---------- web addresses ----------

const URL_PAIRS: NearPair[] = [
  ...group('url', 'another path', [
    ...LOCALS.slice(0, 15).map(
      (l) => [`https://example.com/team/${l}`, `https://example.com/team/${l}s`] as const,
    ),
    ...LOCALS.slice(0, 10).map(
      (l) => [`https://example.com/${l}`, `https://example.com/${l}/about`] as const,
    ),
    ...LOCALS.slice(0, 5).map(
      (l) => [`https://example.com/${l}`, `https://example.com/${l.toUpperCase()}`] as const,
    ),
  ]),
  ...group('url', 'a subdomain', [
    ...LOCALS.slice(0, 15).map((l) => {
      const name = l.replace('.', '-');
      return [`https://${name}.example`, `https://shop.${name}.example`] as const;
    }),
    ...LOCALS.slice(0, 10).map((l) => {
      const name = l.replace('.', '-');
      return [`https://${name}.example.org/home`, `https://example.org/home/${name}`] as const;
    }),
  ]),
  ...group(
    'url',
    'another letter in the host',
    [...LOCALS, ...LOCALS.slice(0, 5).map((l) => `${l}-en-zonen`)].map((l) => {
      const name = l.replace('.', '-');
      return [`https://www.${name}.example`, `https://www.${otherEnd(name)}.example`] as const;
    }),
  ),
  ...group(
    'url',
    ONLY_THE_QUERY,
    upTo(20).map((i) => [
      `https://example.com/profile.php?id=${i + 1}`,
      `https://example.com/profile.php?id=${i + 2}`,
    ]),
    'none',
  ),
];

// ---------- numbers ----------

const NUMBER: NearPair[] = [
  ...group(
    'number',
    'numbers next to each other',
    upTo(30).map((i) => [10_450 + i, 10_451 + i]),
  ),
  ...group(
    'number',
    'one digit off',
    upTo(30).map((i) => [200_300 + 7 * i, 200_300 + 7 * i + 10_000]),
  ),
  ...group(
    'number',
    'one digit more',
    upTo(20).map((i) => [451 + i, (451 + i) * 10]),
  ),
  ...group(
    'number',
    'a fraction',
    upTo(10).map((i) => [12 + i, 12.5 + i]),
  ),
  ...group(
    'number',
    'the other sign',
    upTo(10).map((i) => [77 + i, -77 - i]),
  ),
];

export const NEAR_PAIRS: readonly NearPair[] = [
  ...EMAIL,
  ...PHONE,
  ...URL_PAIRS,
  ...TEXT,
  ...NUMBER,
];
