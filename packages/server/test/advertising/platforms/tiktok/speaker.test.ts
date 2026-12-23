import { describe, expect, it } from 'vitest';
import { wire } from '../../../../../ads-wire-tiktok/src/index.ts';
import type { WireContext, WireRequest } from '../../../../../ads-wire-tiktok/src/wire.ts';
import {
  checkPart,
  filesOf,
  load,
  type MakeSpeaker,
  NOT_HELD,
  requestOf,
} from './fixture-check.ts';
import { createTiktokSpeaker, PARTS, type SpeakerPart, type SpeakerWorld } from './speaker.ts';
import { readPart } from './speaker-read.ts';
import { endOfDay } from './speaker-request.ts';

const WORLD: SpeakerWorld = {
  account: () => ({ currency: 'USD', digits: 2, timeZone: 'America/New_York' }),
  now: () => '2026-12-22T00:00:00Z',
};
const speaker = createTiktokSpeaker(WORLD);
const nobody = { asPage: null };
const built = (name: string) => requestOf(load(name));

describe('the parts against the fixtures of the wire', () => {
  it.each(PARTS.map((part) => [part.operations.join(' '), part] as const))('%s', (_, part) => {
    const { problems, checked } = checkPart(part);
    expect(problems).toEqual([]);
    const builds = part.operations.flatMap((operation) =>
      filesOf(operation)
        .filter((file) => file.startsWith('build'))
        .map((file) => `${operation}/${file}`),
    );
    expect(checked).toEqual(expect.arrayContaining(builds));
    for (const operation of part.operations) {
      expect(filesOf(operation), operation).not.toEqual([]);
    }
  });

  it('leaves out at most six fixtures, none of them a request', () => {
    expect(Object.keys(NOT_HELD).length).toBeLessThanOrEqual(6);
    expect(Object.keys(NOT_HELD).filter((name) => name.includes('/build'))).toEqual([]);
  });

  it('fails for an operation without fixtures', () => {
    const part = { ...readPart, operations: ['noSuchOperation'] };
    expect(checkPart(part).problems).toEqual(['noSuchOperation: no fixture folder']);
  });
});

describe('broken speakers are found', () => {
  type Change = (request: WireRequest) => WireRequest;
  /** The speaker with what comes in changed before it reads it. */
  const reading =
    (change: Change): MakeSpeaker =>
    (world, parts) => {
      const real = createTiktokSpeaker(world, parts);
      return { ...real, hear: (request, at) => real.hear(change(request), at) };
    };
  const withWorld =
    (change: Partial<SpeakerWorld>): MakeSpeaker =>
    (world, parts) =>
      createTiktokSpeaker(
        {
          ...world,
          account: (id) => ({ ...world.account(id)!, ...change.account?.(id) }),
        },
        parts,
      );
  const edit = (request: WireRequest, change: (query: URLSearchParams) => void): WireRequest => {
    const url = new URL(request.url);
    change(url.searchParams);
    return { ...request, url: url.href };
  };

  const broken: [string, MakeSpeaker, SpeakerPart?][] = [
    [
      'a number for an id accepted',
      reading((request) =>
        edit(request, (query) => {
          for (const [name, text] of query) {
            query.set(name, text.replace(/([[,:])(\d{16,})(?=[\],}])/g, '$1"$2"'));
          }
        }),
      ),
    ],
    [
      'an amount in minor units',
      withWorld({
        account: () => ({
          currency: 'USD',
          digits: 0,
          timeZone: 'America/New_York',
        }),
      }),
    ],
    [
      'the day in UTC',
      withWorld({
        account: () => ({ currency: 'USD', digits: 2, timeZone: 'UTC' }),
      }),
    ],
    [
      'a missing next page',
      (world, parts) => {
        const real = createTiktokSpeaker(world, parts);
        return {
          ...real,
          say: (heard, result) =>
            real.say(
              heard,
              result.ok && typeof result.value === 'object' && result.value !== null
                ? {
                    ok: true,
                    value: { ...result.value, nextCursor: null } as never,
                  }
                : result,
            ),
        };
      },
    ],
    [
      'a swapped account id',
      (world, parts) => {
        const real = createTiktokSpeaker(world, parts);
        return {
          ...real,
          hear: (request, at) =>
            Object.assign(real.hear(request, at), {
              accountId: '7000000000000000009',
            }),
        };
      },
    ],
    [
      'an unknown member let through',
      reading((request) => edit(request, (query) => query.delete('zzz'))),
    ],
    [
      'a name in unheard that is sent',
      createTiktokSpeaker,
      {
        ...readPart,
        unheard: {
          ...readPart.unheard,
          listObjects: { cursor: 'c', parentId: 'claimed' },
        },
        hears(asked, world) {
          const heard = readPart.hears(asked, world);
          if (heard?.operation !== 'listObjects') return heard;
          return Object.assign(heard, {
            input: { ...(heard.input as object), parentId: null },
          });
        },
      },
    ],
  ];

  it.each(broken)('%s', (_, make, part = readPart) => {
    expect(checkPart(part, make).problems).not.toEqual([]);
  });
});

describe('a fault planted in a request of the real wire', () => {
  const ctx: WireContext = load('listObjects/build-ad-groups.json').ctx;
  const input = {
    kind: 'ad_group',
    parentId: '7300000000000000001',
    cursor: null,
  } as const;
  const request = wire.operations.listObjects.build(ctx, input);
  const planted = (from: string, to: string): WireRequest => {
    const url = request.url.replace(encodeURIComponent(from), encodeURIComponent(to));
    expect(url).not.toBe(request.url);
    return { ...request, url };
  };

  it('is heard as sent', () => {
    expect(speaker.hear(request, nobody).input).toEqual(input);
  });

  it('refuses a renamed member', () => {
    expect(() => speaker.hear(planted('campaign_ids', 'campaign_id'), nobody)).toThrow(
      'filtering.campaign_id',
    );
  });

  it('hears a swapped id as another account', () => {
    const heard = speaker.hear(planted('7000000000000000001', '7000000000000000002'), nobody);
    expect(heard.accountId).toBe('7000000000000000002');
  });

  it('refuses a removed primary_status', () => {
    expect(() => speaker.hear(planted('"primary_status":"STATUS_ALL",', ''), nobody)).toThrow(
      'primary_status',
    );
  });
});

describe('the frame', () => {
  const list = built('listObjects/build-campaigns.json');

  it.each<[string, Partial<WireRequest>]>([
    ['another host', { url: list.url.replace('business-api', 'ads') }],
    ['no closing /', { url: list.url.replace('/get/', '/get') }],
    ['another method', { method: 'POST' }],
    ['another token', { headers: { 'Access-Token': 'abc' } }],
    ['no secret', { secrets: [] }],
    ['a body on a GET', { body: '{}' }],
    ['a name twice', { url: `${list.url}&page=1` }],
    [
      'a name twice in JSON',
      {
        url: list.url.replace('%7B', '%7B%22primary_status%22%3A%22STATUS_ALL%22%2C'),
      },
    ],
    ['a page size above the limit', { url: list.url.replace('page_size=200', 'page_size=1001') }],
  ])('refuses %s', (_, change) => {
    expect(() => speaker.hear({ ...list, ...change }, nobody)).toThrow(/TikTok would refuse/);
  });

  it('refuses a report of more than 30 days', () => {
    const report = built('readFigures/build-account.json');
    const url = report.url.replace('end_date=2026-12-30', 'end_date=2026-12-31');
    expect(() => speaker.hear({ ...report, url }, nobody)).toThrow('30 days');
  });

  it('gives no page that is not full when there is a next one', () => {
    const heard = speaker.hear(list, nobody);
    const say = () => speaker.say(heard, { ok: true, value: { items: [], nextCursor: '2' } });
    expect(say).toThrow('not full');
  });

  it('shows each path only its own objects', () => {
    const object = load('getObject/answer-campaign.json').value;
    const byHand = createTiktokSpeaker({ ...WORLD, byHand: () => true });
    const heard = byHand.hear(built('getObject/build-campaign.json'), nobody);
    const body = byHand.say(heard, { ok: true, value: object }).body;
    expect(JSON.parse(new TextDecoder().decode(body)).data.list).toEqual([]);
  });

  it('says an error without a readable body and a refused status change', () => {
    const heard = speaker.hear(list, nobody);
    expect(speaker.say(heard, { ok: false, code: 'http_503' }).status).toBe(503);
    expect(() => speaker.say(heard, { ok: false, code: 'error_list' })).toThrow('no error');
    const change = {
      ...heard,
      objectIds: ['7300000000000000001'],
      input: { kind: 'campaign', status: 'paused' },
    };
    const body = speaker.say(change, { ok: false, code: 'error_list' }).body;
    expect(JSON.parse(new TextDecoder().decode(body))).toMatchObject({
      code: 0,
      data: { error_list: [{ campaign_id: '7300000000000000001' }] },
    });
  });

  it('refuses two parts that say or hear the same', () => {
    expect(() => createTiktokSpeaker(WORLD, [readPart, readPart])).toThrow('two parts say');
    const other = { ...readPart, says: {} };
    expect(() => createTiktokSpeaker(WORLD, [readPart, other]).hear(list, nobody)).toThrow(
      'two parts hear',
    );
  });

  it('writes the last second of a day of the zone in UTC', () => {
    expect(endOfDay('2027-01-31', 'America/New_York')).toBe('2027-02-01 04:59:59');
    expect(endOfDay('2027-06-30', 'Europe/Stockholm')).toBe('2027-06-30 21:59:59');
  });
});
