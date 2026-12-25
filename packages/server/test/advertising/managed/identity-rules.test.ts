// The rules about a request's Page (Q41.1230 to Q41.1233; TADM contract section 6, points 27 and 34):
// the table of answers walked whole, one route for two spellings, which identities are refused, and
// when a customer may ask for a look again.
import { describe, expect, it } from 'vitest';
import {
  type Access,
  type AccessStep,
  accessStep,
  identityAllowed,
  lookAgainAt,
  routeText,
  wasGranted,
} from '../../../src/advertising/managed/identity-rules.ts';
import { MANAGED_PLATFORMS } from '../../../src/advertising/managed/rules.ts';
import { later, NOW } from './support.ts';

type Facts = Parameters<typeof accessStep>[0];
const CENTER = '7000000000000000001';
const MONTH = 30 * 24 * 60;
/** `minutes` ago, and `seconds` less than that. */
const ago = (minutes: number, seconds = 0) => later(-minutes + seconds / 60);

/** The first `none`, as far back as it can matter. */
const FIRST_NONE = {
  never: null,
  now: NOW,
  'under an hour': ago(60, 1),
  'an hour': ago(60),
  'under 30 days': ago(MONTH, 1),
  '30 days': ago(MONTH),
};
type FirstNone = keyof typeof FIRST_NONE;

interface Situation {
  access: Access;
  asked: boolean;
  had: boolean;
  none: FirstNone;
  proved: boolean;
  allowed: boolean;
}
const EITHER = [true, false];
const ALL: Situation[] = (['none', 'pending', 'granted', 'unreadable'] as const).flatMap((access) =>
  EITHER.flatMap((asked) =>
    EITHER.flatMap((had) =>
      (Object.keys(FIRST_NONE) as FirstNone[]).flatMap((none) =>
        EITHER.flatMap((proved) =>
          EITHER.map((allowed) => ({ access, asked, had, none, proved, allowed })),
        ),
      ),
    ),
  ),
);
const stepOf = (s: Situation): AccessStep =>
  accessStep({
    access: s.access,
    askedAt: s.asked ? ago(MONTH * 2) : null,
    wasGranted: s.had,
    noneAt: FIRST_NONE[s.none],
    now: NOW,
    provedNow: s.proved,
    staffAllowed: s.allowed,
  });

/** One line for each sentence of Q41.1231 and Q41.1232. Every situation belongs to exactly one. */
const TABLE: [
  sentence: string,
  holds: Partial<Record<keyof Situation, unknown>>,
  step: AccessStep,
][] = [
  ['an unreadable or cut list says nothing', { access: 'unreadable' }, 'nothing'],
  ['none: ask once', { access: 'none', had: false, asked: false }, 'ask_once'],
  ['none after we asked: the task stays', { access: 'none', had: false, asked: true }, 'wait'],
  ['withdrawn: the first none', { access: 'none', had: true, none: 'never' }, 'nothing'],
  ['the same answer again', { access: 'none', had: true, none: 'now' }, 'nothing'],
  ['too soon', { access: 'none', had: true, none: 'under an hour' }, 'nothing'],
  ['two reads 60 minutes apart', { access: 'none', had: true, none: 'an hour' }, 'withdrawn'],
  ['not yet 30 days', { access: 'none', had: true, none: 'under 30 days' }, 'withdrawn'],
  ['not granted for 30 days', { access: 'none', had: true, none: '30 days' }, 'lost'],
  ['pending, we asked: the task', { access: 'pending', asked: true }, 'wait'],
  ['pending, and proved', { access: 'pending', asked: false, proved: true }, 'wait'],
  [
    'pending, and staff know it',
    { access: 'pending', asked: false, proved: false, allowed: true },
    'wait',
  ],
  [
    'pending before we asked',
    { access: 'pending', asked: false, proved: false, allowed: false },
    'page_check',
  ],
  ['granted, and proved', { access: 'granted', proved: true }, 'use'],
  ['granted again, not proved again', { access: 'granted', proved: false, had: true }, 'prove'],
  [
    'granted because we asked: the first use needs a proof too (Q41.1234)',
    { access: 'granted', proved: false, had: false, asked: true, allowed: false },
    'prove',
  ],
  [
    'granted for the first time, staff allow',
    { access: 'granted', proved: false, had: false, allowed: true },
    'use',
  ],
  [
    'granted before we asked',
    { access: 'granted', proved: false, had: false, asked: false, allowed: false },
    'page_check',
  ],
];

describe('accessStep', () => {
  const holds = (s: Situation, line: (typeof TABLE)[number]) =>
    Object.entries(line[1]).every(([fact, value]) => s[fact as keyof Situation] === value);

  it('has one line for every situation, and no line without one', () => {
    expect(ALL).toHaveLength(4 * 2 * 2 * 6 * 2 * 2);
    for (const s of ALL) {
      expect(TABLE.filter((line) => holds(s, line)).length, JSON.stringify(s)).toBe(1);
    }
  });

  it.each(TABLE)('%s', (...line) => {
    const mine = ALL.filter((s) => holds(s, line));
    expect(mine.length).toBeGreaterThan(0);
    for (const s of mine) expect(stepOf(s), JSON.stringify(s)).toBe(line[2]);
  });

  it('granted again is not proved again', () => {
    const back: Facts = {
      access: 'granted',
      askedAt: ago(MONTH),
      wasGranted: true,
      noneAt: ago(90),
      now: NOW,
      provedNow: false,
      staffAllowed: true,
    };
    // Neither that we asked once, nor what staff said about the owner before.
    expect(accessStep(back)).toBe('prove');
    expect(accessStep({ ...back, noneAt: null })).toBe('prove');
    expect(accessStep({ ...back, askedAt: null })).toBe('prove');
    expect(accessStep({ ...back, provedNow: true })).toBe('use');
  });

  it('says nothing to an answer it does not know', () => {
    const odd = { access: 'APPROVED' as Access, asked: true, had: true } as const;
    expect(stepOf({ ...odd, none: 'an hour', proved: true, allowed: true })).toBe('nothing');
  });

  it('takes no first none of tomorrow for an old one', () => {
    const facts = { access: 'none', askedAt: null, wasGranted: true, now: NOW } as const;
    const no = { provedNow: false, staffAllowed: false };
    expect(accessStep({ ...facts, ...no, noneAt: later(MONTH) })).toBe('nothing');
  });
});

describe('wasGranted', () => {
  it('tells a Page that was withdrawn from one that never was ours', () => {
    for (const identityLookedAt of [null, NOW]) {
      expect(wasGranted({ identityState: 'granted', identityLookedAt })).toBe(true);
      expect(wasGranted({ identityState: 'asked', identityLookedAt })).toBe(false);
    }
    expect(wasGranted({ identityState: 'none', identityLookedAt: null })).toBe(false);
    expect(wasGranted({ identityState: 'none', identityLookedAt: NOW })).toBe(true);
  });
});

describe('routeText', () => {
  it('is one for two spellings of one TikTok account', () => {
    const spellings = [`BC_AUTH_TT:302:${CENTER}`, 'BC_AUTH_TT:302:8', 'TT_USER:302', '302'];
    expect(new Set(spellings.map((text) => routeText('tiktok', text)))).toEqual(new Set(['302']));
    expect(routeText('tiktok', `BC_AUTH_TT:303:${CENTER}`)).toBe('303');
  });

  it('is the id as it is elsewhere', () => {
    for (const platform of MANAGED_PLATFORMS.filter((p) => p !== 'tiktok')) {
      expect(routeText(platform, '610000000000001')).toBe('610000000000001');
      expect(routeText(platform, 'a:b')).toBe('a:b');
    }
  });

  it('is never empty: all broken texts would share one route', () => {
    for (const text of ['TT_USER:', 'TT_USER::7', ':']) {
      expect(routeText('tiktok', text)).toBe(text);
    }
  });

  it('is what the binding calls it, when it has a name for it', () => {
    const namedAs = (text: string) => [text.replace('urn:li:organization:', '')];
    expect(routeText('linkedin', 'urn:li:organization:71', namedAs)).toBe('71');
    expect(routeText('tiktok', 'TT_USER:302', () => ['x302'])).toBe('x302');
    for (const names of [[], [''], ['12', '3']]) {
      expect(() => routeText('linkedin', '71', () => names)).toThrow('one name');
    }
  });
});

describe('identityAllowed', () => {
  it('takes the one kind of each platform', () => {
    expect(identityAllowed('tiktok', `BC_AUTH_TT:302:${CENTER}`, CENTER)).toBe(true);
    expect(identityAllowed('tiktok', `BC_AUTH_TT:a1b2-c3:${CENTER}`, CENTER)).toBe(true);
    expect(identityAllowed('meta', '610000000000001', null)).toBe(true);
    expect(identityAllowed('linkedin', '71000001', null)).toBe(true);
  });

  it.each([
    ['the sign-in of the customer', 'TT_USER:302'],
    ['our own name and picture', 'CUSTOMIZED_USER:400'],
    ['a sign-in with our center', `TT_USER:302:${CENTER}`],
    ['another center', 'BC_AUTH_TT:302:7000000000000000002'],
    ['no center', 'BC_AUTH_TT:302'],
    ['an empty center', 'BC_AUTH_TT:302:'],
    ['no account', `BC_AUTH_TT::${CENTER}`],
    ['a part too many', `BC_AUTH_TT:302:${CENTER}:1`],
    ['a part too many between', `BC_AUTH_TT:302:9:${CENTER}`],
    ['the bare id', '302'],
    ['a space before', ` BC_AUTH_TT:302:${CENTER}`],
    ['a space after', `BC_AUTH_TT:302:${CENTER} `],
    ['a space in the id', `BC_AUTH_TT:3 02:${CENTER}`],
    ['a new line after', `BC_AUTH_TT:302:${CENTER}\n`],
    ['small letters', `bc_auth_tt:302:${CENTER}`],
    ['a capital less', `BC_AUTH_Tt:302:${CENTER}`],
    ['longer than the column', `BC_AUTH_TT:${'3'.repeat(100)}:${CENTER}`],
    ['nothing', ''],
  ])('refuses at TikTok: %s', (_, text) => {
    expect(identityAllowed('tiktok', text, CENTER)).toBe(false);
  });

  it('refuses everything at TikTok while we have no center', () => {
    for (const center of [null, '', ' ', 'x']) {
      expect(identityAllowed('tiktok', `BC_AUTH_TT:302:${center ?? 'null'}`, center)).toBe(false);
      expect(identityAllowed('tiktok', 'BC_AUTH_TT:302:', center)).toBe(false);
    }
  });

  it('refuses a second spelling of a number, and any Page where an account has none', () => {
    for (const text of ['', '0', '061', ' 61', '61\n', '6.1', '٦١', 'urn:li:organization:61']) {
      expect(identityAllowed('meta', text, CENTER)).toBe(false);
      expect(identityAllowed('linkedin', text, CENTER)).toBe(false);
    }
    expect(identityAllowed('google', '61', CENTER)).toBe(false);
    expect(identityAllowed('microsoft', '61', CENTER)).toBe(false);
  });
});

describe('lookAgainAt', () => {
  const DAY = 24 * 60;
  it('lets a customer who never asked do so at once', () => {
    expect(lookAgainAt({ lookAskedAt: null, openSince: ago(3 * DAY) })).toBeNull();
  });

  it.each([
    ['just opened', NOW, 5],
    ['the last look was for another Page, before this need', later(30), 5],
    ['one second under a day', ago(DAY, 1), 5],
    ['a day', ago(DAY), 5],
    ['one second over a day', ago(DAY, -1), 60],
    ['a month', ago(MONTH), 60],
  ])('%s: %s, %i minutes', (_, openSince, minutes) => {
    const at = lookAgainAt({ lookAskedAt: NOW, openSince });
    expect(at).toBe(later(minutes));
    const mayAt = (now: string) => at !== null && now >= at;
    expect(mayAt(later(minutes - 1 / 60))).toBe(false);
    expect(mayAt(later(minutes + 1 / 60))).toBe(true);
  });

  it('allows twelve looks in the first hour, and one in an hour of the second day', () => {
    const looks = (openSince: string): number => {
      let last: string | null = null;
      let count = 0;
      for (let second = 0; second < 3600; second++) {
        const now = later(second / 60);
        const from = lookAgainAt({ lookAskedAt: last, openSince });
        if (from !== null && now < from) continue;
        last = now;
        count++;
      }
      return count;
    };
    expect(looks(NOW)).toBe(12);
    expect(looks(ago(DAY + 1))).toBe(1);
  });
});
