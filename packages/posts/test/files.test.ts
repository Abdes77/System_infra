// @vitest-environment node
// Fitting pictures and videos (autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md, rules 10 to 14).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type ChannelRules,
  type MediaFacts,
  NETWORKS,
  type Network,
  OUR_LIMITS,
  type PartRules,
  partsOf,
  rulesOf,
  type Shape,
  type ShapeWishes,
  shapesFor,
} from '../src/index.ts';

const picture = (width: number, height: number, more: Partial<MediaFacts> = {}): MediaFacts => ({
  id: 'p',
  kind: 'picture',
  format: 'jpeg',
  codec: null,
  width,
  height,
  bytes: 400_000,
  seconds: null,
  ai: false,
  photographic: false,
  marked: false,
  ...more,
});

const video = (more: Partial<MediaFacts> = {}): MediaFacts => ({
  ...picture(1080, 1920),
  id: 'v',
  kind: 'video',
  format: 'mp4',
  bytes: 5_000_000,
  seconds: 20,
  ...more,
});

function one(media: MediaFacts, network: Network | ChannelRules, wishes?: ShapeWishes): Shape {
  const rules = typeof network === 'string' ? rulesOf(network) : network;
  const [shape] = shapesFor([media], rules, wishes);
  if (!shape) throw new Error('no shape');
  return shape;
}

const problemsOf = (media: MediaFacts[], network: Network | ChannelRules) =>
  shapesFor(media, typeof network === 'string' ? rulesOf(network) : network).map((s) => s.problem);

const videoRules = (network: Network) => {
  const parts = rulesOf(network).video?.parts;
  if (!parts) throw new Error('no parts');
  return parts;
};

describe('partsOf at TikTok', () => {
  it.each([
    [1, 1],
    [4_999_999, 1],
    [6_291_456, 1],
    [6_291_457, null],
    [9_999_999, null],
    [10_000_000, 2],
    [12_582_912, 2],
    [12_582_913, null],
    [15_000_000, 3],
  ])('cuts %i bytes into %s parts', (bytes, count) => {
    expect(partsOf(bytes, videoRules('tiktok'))?.length ?? null).toBe(count);
  });

  it('puts the rest into the last part', () => {
    expect(partsOf(10_000_001, videoRules('tiktok'))).toEqual([
      { from: 0, to: 5_000_000 },
      { from: 5_000_000, to: 10_000_001 },
    ]);
  });
});

describe('partsOf', () => {
  it('leaves a smaller last part at YouTube', () => {
    expect(partsOf(11_000_000, videoRules('youtube'))).toEqual([
      { from: 0, to: 4_980_736 },
      { from: 4_980_736, to: 9_961_472 },
      { from: 9_961_472, to: 11_000_000 },
    ]);
  });

  it('makes one part without rules, and none of no file', () => {
    expect(partsOf(7, null)).toEqual([{ from: 0, to: 7 }]);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(partsOf(bad, null)).toBeNull();
      expect(partsOf(bad, videoRules('x'))).toBeNull();
    }
  });

  it('cannot divide with a step above the largest part', () => {
    expect(partsOf(10, { least: 1, most: 4, step: 5, rest: 'own' })).toBeNull();
    expect(partsOf(10, { least: 1, most: 4, step: 5, rest: 'in_last' })).toBeNull();
  });

  const covers = (bytes: number, rules: PartRules) => {
    const parts = partsOf(bytes, rules);
    // The size of every part but the last, by trying each number of parts.
    let size = rules.rest === 'own' ? rules.most - (rules.most % rules.step) : bytes;
    let count = rules.rest === 'own' && size > 0 ? Math.ceil(bytes / size) : 1;
    if (rules.rest === 'in_last') {
      while (size > 0 && bytes - size * (count - 1) > rules.most) {
        count += 1;
        size = Math.floor(bytes / count);
        size -= size % rules.step;
        if (size < rules.least) size = 0;
      }
    }
    expect(parts?.length ?? null).toBe(size > 0 ? count : null);
    if (parts === null) return;
    if (count > 1) expect(parts[0]?.to).toBe(size);
    expect(parts[0]?.from).toBe(0);
    expect(parts.at(-1)?.to).toBe(bytes);
    for (const [i, part] of parts.entries()) {
      const size = part.to - part.from;
      const last = i === parts.length - 1;
      if (i > 0) expect(part.from).toBe(parts[i - 1]?.to);
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThanOrEqual(rules.most);
      if (!last) expect(size % rules.step).toBe(0);
      if (rules.rest === 'in_last' && parts.length > 1) {
        expect(size).toBeGreaterThanOrEqual(rules.least);
      }
    }
  };

  it.each(['linkedin', 'x', 'youtube', 'tiktok'] as const)(
    'covers a file without gap or overlap by the rules of %s',
    async (network) => {
      await fc.assert(
        fc.property(fc.integer({ min: 1, max: 60_000_000 }), (bytes) =>
          covers(bytes, videoRules(network)),
        ),
      );
    },
  );

  it('covers a file by any rules of the three kinds', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5_000 }),
        fc.record({
          least: fc.integer({ min: 1, max: 100 }),
          most: fc.integer({ min: 100, max: 200 }),
          step: fc.integer({ min: 1, max: 64 }),
          rest: fc.constantFrom('own' as const, 'in_last' as const),
        }),
        covers,
      ),
    );
  });
});

describe('the shape of a picture', () => {
  it('cuts at 800 x 1176 and sets 800 x 1177 on a ground at Instagram', () => {
    expect(one(picture(800, 1176), 'instagram')).toMatchObject({
      fit: 'crop',
      width: 800,
      height: 1000,
      from: { x: 0, y: 88, width: 800, height: 1000 },
      on: { x: 0, y: 0, width: 800, height: 1000 },
    });
    expect(one(picture(800, 1177), 'instagram')).toMatchObject({
      fit: 'ground',
      width: 942,
      height: 1177,
      from: { x: 0, y: 0, width: 800, height: 1177 },
      on: { x: 71, y: 0, width: 800, height: 1177 },
      cut: 0,
    });
  });

  it('cuts exactly 15 %', () => {
    const shape = one(picture(800, 1000), rulesWith({ ratioFrom: 1, ratioTo: 1 }));
    expect(shape.fit).toBe('ground');
    expect(one(picture(850, 1000), rulesWith({ ratioFrom: 1, ratioTo: 1 }))).toMatchObject({
      fit: 'crop',
      cut: 15,
    });
    expect(one(picture(849, 1000), rulesWith({ ratioFrom: 1, ratioTo: 1 })).fit).toBe('ground');
  });

  it('takes the other way when it is wished', () => {
    expect(one(picture(800, 1176), 'instagram', { p: 'ground' })).toMatchObject({
      fit: 'ground',
      width: 941,
      height: 1176,
    });
    const cropped = one(picture(800, 1600), 'instagram', { p: 'crop' });
    expect(cropped.fit).toBe('crop');
    expect(cropped.cut).toBe(37.5);
    expect(cropped.from).toEqual({ x: 0, y: 300, width: 800, height: 1000 });
  });

  it('is as it is when nothing has to be cut, whatever is wished', () => {
    for (const wish of ['crop', 'ground'] as const) {
      expect(one(picture(1080, 1080), 'instagram', { p: wish }).fit).toBe('as_is');
    }
  });

  it('is only made smaller, never larger', () => {
    expect(one(picture(400, 400), 'instagram')).toMatchObject({ width: 400, height: 400 });
    expect(one(picture(4000, 3000), 'instagram')).toMatchObject({ width: 1440, height: 1080 });
    expect(one(picture(4000, 3000), 'facebook')).toMatchObject({ width: 2048, height: 1536 });
    expect(one(picture(1000, 4096), 'x')).toMatchObject({ width: 500, height: 2048 });
  });

  it('keeps the allowed proportions exactly after rounding', () => {
    const wide = one(picture(9001, 3000), 'instagram');
    expect(wide.width / wide.height).toBeLessThanOrEqual(1.91);
    expect(wide.width).toBeLessThanOrEqual(1440);
  });

  it('holds the most pixels of the network', () => {
    const shape = one(picture(2000, 2000), rulesWith({ maxPixels: 1_000_000 }));
    expect([shape.width, shape.height]).toEqual([1000, 1000]);
  });

  it('gives every picture of an Instagram post the proportions of the first', () => {
    const shapes = shapesFor(
      [picture(1000, 667, { id: 'a' }), picture(3000, 3000, { id: 'b' })],
      rulesOf('instagram'),
    );
    expect(shapes.map((s) => s.fit)).toEqual(['as_is', 'ground']);
    const [a, b] = shapes as [Shape, Shape];
    expect(agree(b, a)).toBe(true);
  });

  it('names the least and most bytes of the finished file', () => {
    // No file has 0 bytes, also where no page names a least number.
    expect(one(picture(800, 800), 'instagram')).toMatchObject({
      minBytes: 1,
      maxBytes: 5_000_000,
      format: 'jpeg',
    });
    expect(one(picture(800, 800), 'google_business').minBytes).toBe(10_240);
    expect(one(picture(800, 800), rulesWith({ bytes: 1000 })).maxBytes).toBe(1000);
  });

  it('makes a picture of any format anew', () => {
    expect(one(picture(800, 800, { format: 'webp' }), 'facebook').problem).toBeNull();
  });
});

function rulesWith(more: Partial<NonNullable<ChannelRules['pictures']>>): ChannelRules {
  const rules = rulesOf('instagram');
  if (!rules.pictures) throw new Error('no pictures');
  return { ...rules, pictures: { ...rules.pictures, maxWidth: null, minWidth: null, ...more } };
}

function videoWith(more: Partial<NonNullable<ChannelRules['video']>>): ChannelRules {
  const rules = rulesOf('facebook');
  if (!rules.video) throw new Error('no video');
  return { ...rules, video: { ...rules.video, ...more } };
}

const agree = (s: Shape, first: Shape) =>
  (s.width + 1) * first.height >= first.width * (s.height - 1) &&
  (s.width - 1) * first.height <= first.width * (s.height + 1);

describe('every problem, with its neighbour just inside', () => {
  it('kind: a file the network does not take', () => {
    expect(problemsOf([video()], 'google_business')).toEqual(['kind']);
    expect(problemsOf([picture(800, 800)], 'tiktok')).toEqual(['kind']);
    expect(problemsOf([video()], 'tiktok')).toEqual([null]);
  });

  it('kind: a mixture or a second video, for all files', () => {
    expect(problemsOf([picture(800, 800), video()], 'facebook')).toEqual(['kind', 'kind']);
    expect(problemsOf([video(), video()], 'facebook')).toEqual(['kind', 'kind']);
    expect(problemsOf([video()], 'facebook')).toEqual([null]);
  });

  it('too_many: from the first above the most', () => {
    const five = Array.from({ length: 5 }, () => picture(800, 800));
    expect(problemsOf(five, 'x')).toEqual([null, null, null, null, 'too_many']);
  });

  it('format', () => {
    expect(one(video({ format: 'mov' }), 'facebook').problem).toBe('format');
    expect(one(video({ format: 'mov' }), 'instagram').problem).toBeNull();
    expect(one(video({ seconds: null }), 'facebook').problem).toBe('format');
    expect(one(video({ seconds: null }), 'tiktok').problem).toBeNull();
  });

  it('too_short: a video without any length, also where no page names a least one', () => {
    for (const network of ['tiktok', 'x', 'youtube', 'facebook'] as const) {
      expect(one(video({ seconds: 0 }), network).problem).toBe('too_short');
    }
    expect(one(video({ seconds: -1 }), 'x').problem).toBe('too_short');
    expect(one(video({ seconds: 0.001 }), 'x').problem).toBeNull();
  });

  it('codec', () => {
    const rules = videoWith({ codecs: ['h264'] });
    expect(one(video({ codec: 'vp9' }), rules).problem).toBe('codec');
    expect(one(video(), rules).problem).toBe('codec');
    expect(one(video({ codec: 'h264' }), rules).problem).toBeNull();
  });

  it('too_large: ours and the network number', () => {
    const most = OUR_LIMITS.videoBytes;
    expect(one(video({ bytes: most + 1 }), 'facebook').problem).toBe('too_large');
    expect(one(video({ bytes: most }), 'facebook')).toMatchObject({
      problem: null,
      maxBytes: most,
    });
    expect(one(video({ bytes: 1001 }), videoWith({ bytes: 1000 })).problem).toBe('too_large');
    expect(one(video({ bytes: 1000 }), videoWith({ bytes: 1000 })).problem).toBeNull();
  });

  it('too_small: a picture whose finished file is under the least side', () => {
    expect(one(picture(319, 319), 'instagram').problem).toBe('too_small');
    expect(one(picture(320, 320), 'instagram').problem).toBeNull();
    expect(one(picture(250, 249), 'google_business').problem).toBe('too_small');
    expect(one(picture(250, 250), 'google_business').problem).toBeNull();
  });

  it('too_small: a video', () => {
    expect(one(video({ width: 539, height: 960 }), 'facebook').problem).toBe('too_small');
    expect(one(video({ width: 540, height: 960 }), 'facebook').problem).toBeNull();
  });

  it('too_small: a size that is no positive whole number', () => {
    for (const bad of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 1e300]) {
      expect(one(picture(bad, 800), 'facebook').problem).toBe('too_small');
      expect(one(picture(800, bad), 'instagram').problem).toBe('too_small');
      expect(one(video({ width: bad }), 'facebook').problem).toBe('too_small');
      expect(one(video({ bytes: bad }), 'facebook').problem).toBe('too_small');
    }
  });

  it('ratio: a video, with one pixel of room', () => {
    for (const width of [606, 607, 609]) {
      expect(one(video({ width, height: 1080 }), 'facebook').problem).toBeNull();
    }
    expect(one(video({ width: 610, height: 1080 }), 'facebook').problem).toBe('ratio');
    expect(one(video({ width: 605, height: 1080 }), 'facebook').problem).toBe('ratio');
  });

  it('too_short', () => {
    expect(one(video({ seconds: 2.9 }), 'facebook').problem).toBe('too_short');
    expect(one(video({ seconds: 3 }), 'facebook').problem).toBeNull();
  });

  it('too_long', () => {
    expect(one(video({ seconds: 91 }), 'facebook').problem).toBe('too_long');
    expect(one(video({ seconds: 90 }), 'facebook').problem).toBeNull();
  });

  it('parts', () => {
    expect(one(video({ bytes: 6_291_457 }), 'tiktok').problem).toBe('parts');
    expect(one(video({ bytes: 6_291_456 }), 'tiktok').problem).toBeNull();
  });

  it('names the first of several problems', () => {
    const rules = videoWith({ codecs: ['h264'], parts: videoRules('tiktok') });
    // Each step puts right what the one before was refused for.
    const steps: [Partial<MediaFacts>, Shape['problem']][] = [
      [{ format: 'avi', codec: 'vp9', bytes: 99_000_000, width: 100, height: 100 }, 'format'],
      [{ format: 'mp4' }, 'codec'],
      [{ codec: 'h264' }, 'too_large'],
      [{ bytes: 7_000_000 }, 'too_small'],
      [{ width: 1080, height: 1080 }, 'ratio'],
      [{ height: 1920 }, 'too_short'],
      [{ seconds: 91 }, 'too_long'],
      [{ seconds: 90 }, 'parts'],
      [{ bytes: 6_000_000 }, null],
    ];
    let facts = video({ seconds: 1 });
    for (const [change, problem] of steps) {
      facts = { ...facts, ...change };
      expect(one(facts, rules).problem).toBe(problem);
    }
  });

  it('names the format, not the size, of a video whose size could not be read', () => {
    const unread = { width: 0, height: 0 };
    expect(one(video({ format: 'avi', ...unread }), 'facebook').problem).toBe('format');
    expect(one(video({ codec: 'vp9', ...unread }), videoWith({ codecs: ['h264'] })).problem).toBe(
      'codec',
    );
    expect(one(video(unread), 'facebook').problem).toBe('too_small');
  });

  it('leaves a video as it is', () => {
    expect(one(video(), 'facebook')).toMatchObject({
      fit: 'as_is',
      format: null,
      width: 1080,
      height: 1920,
      from: { x: 0, y: 0, width: 1080, height: 1920 },
      on: { x: 0, y: 0, width: 1080, height: 1920 },
      minBytes: 1,
    });
  });
});

describe('shapes of any pictures', () => {
  const length = fc.oneof(fc.integer({ min: 1, max: 20_000 }), fc.integer({ min: 300, max: 2100 }));
  const row = fc.array(
    fc.record({ width: length, height: length, wish: fc.constantFrom(null, 'crop', 'ground') }),
    { minLength: 1, maxLength: 12 },
  );
  const inside = (part: Shape['from'], width: number, height: number) => {
    expect(part.x).toBeGreaterThanOrEqual(0);
    expect(part.y).toBeGreaterThanOrEqual(0);
    expect(part.width).toBeGreaterThan(0);
    expect(part.height).toBeGreaterThan(0);
    expect(part.x + part.width).toBeLessThanOrEqual(width);
    expect(part.y + part.height).toBeLessThanOrEqual(height);
  };

  it.each(NETWORKS)('obeys definitions 11 to 14 at %s', async (network) => {
    const rules = rulesOf(network);
    await fc.assert(
      fc.property(row, (given) => {
        const media = given.map((g, i) => picture(g.width, g.height, { id: `m${i}` }));
        const wishes: ShapeWishes = Object.fromEntries(
          given.flatMap((g, i) => (g.wish ? [[`m${i}`, g.wish as 'crop' | 'ground']] : [])),
        );
        const shapes = shapesFor(media, rules, wishes);
        expect(shapes.map((s) => s.mediaId)).toEqual(media.map((m) => m.id));
        const p = rules.pictures;
        for (const [i, s] of shapes.entries()) {
          if (s.problem !== null) continue;
          if (!p) throw new Error('a picture where none is taken');
          const source = media[i] as MediaFacts;
          const ratio = s.width / s.height;
          expect(ratio).toBeGreaterThanOrEqual(p.ratioFrom ?? 0);
          expect(ratio).toBeLessThanOrEqual(p.ratioTo ?? Number.POSITIVE_INFINITY);
          expect(Number.isInteger(s.width) && Number.isInteger(s.height)).toBe(true);
          expect(s.width).toBeGreaterThanOrEqual(p.minWidth ?? 1);
          expect(s.height).toBeGreaterThanOrEqual(p.minHeight ?? 1);
          expect(s.width).toBeLessThanOrEqual(p.maxWidth ?? OUR_LIMITS.pictureSide);
          expect(Math.max(s.width, s.height)).toBeLessThanOrEqual(OUR_LIMITS.pictureSide);
          expect(s.width * s.height).toBeLessThanOrEqual(p.maxPixels ?? Number.MAX_SAFE_INTEGER);
          expect(s.maxBytes).toBeLessThanOrEqual(OUR_LIMITS.pictureBytes);
          inside(s.from, source.width, source.height);
          inside(s.on, s.width, s.height);
          // The picture is never enlarged.
          expect(s.on.width).toBeLessThanOrEqual(s.from.width);
          expect(s.on.height).toBeLessThanOrEqual(s.from.height);
          if (s.fit !== 'ground')
            expect(s.on).toEqual({ x: 0, y: 0, width: s.width, height: s.height });
          if (s.fit === 'ground')
            expect(s.from).toMatchObject({ width: source.width, height: source.height });
          if (!given[i]?.wish) expect(s.cut).toBeLessThanOrEqual(OUR_LIMITS.cutPercent);
          const first = shapes[0] as Shape;
          if (p.oneRatio && first.problem === null) expect(agree(s, first)).toBe(true);
        }
      }),
      { numRuns: 150 },
    );
  });

  it.each(NETWORKS)('lets a video through at %s only within its numbers', async (network) => {
    const v = rulesOf(network).video;
    const near = fc.integer({ min: 960, max: 2_000 });
    const size = fc.oneof(
      fc.tuple(length, length),
      fc
        .tuple(near, fc.integer({ min: -3, max: 3 }))
        .map(([height, off]) => [Math.round((height * 9) / 16) + off, height] as const),
    );
    await fc.assert(
      fc.property(
        size,
        fc.integer({ min: 1, max: 30_000_000 }),
        fc.option(fc.oneof(fc.integer({ min: 0, max: 95 }), fc.integer({ min: 0, max: 2_000 }))),
        ([width, height], bytes, seconds) => {
          const s = one(video({ width, height, bytes, seconds }), network);
          const timed = v?.secondsFrom != null || v?.secondsTo != null;
          const right =
            v !== null &&
            (!timed || seconds !== null) &&
            // A video without any length is none.
            seconds !== 0 &&
            (seconds ?? 0) >= (v.secondsFrom ?? 0) &&
            (seconds ?? 0) <= (v.secondsTo ?? Number.POSITIVE_INFINITY) &&
            bytes <= Math.min(v.bytes ?? OUR_LIMITS.videoBytes, OUR_LIMITS.videoBytes) &&
            width >= (v.minWidth ?? 1) &&
            height >= (v.minHeight ?? 1) &&
            (width + 1) / (height - 1) >= (v.ratioFrom ?? 0) &&
            (width - 1) / (height + 1) <= (v.ratioTo ?? Number.POSITIVE_INFINITY) &&
            partsOf(bytes, v.parts) !== null;
          expect(s.problem === null).toBe(right);
          if (right) expect([s.width, s.height, s.fit]).toEqual([width, height, 'as_is']);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('refuses no picture of 700 pixels and more at Instagram, whatever the first is', async () => {
    const big = fc.integer({ min: 700, max: 20_000 });
    await fc.assert(
      fc.property(length, length, big, big, (w, h, width, height) => {
        const media = [picture(w, h, { id: 'f' }), picture(width, height)];
        expect(shapesFor(media, rulesOf('instagram'))[1]?.problem).toBeNull();
      }),
      { numRuns: 1_000 },
    );
  });

  it('cuts a follower that is four pixels off the first rather than stretching it', () => {
    const shapes = shapesFor(
      [picture(1000, 1000, { id: 'a' }), picture(1004, 1000, { id: 'b' })],
      rulesOf('instagram'),
    );
    expect(shapes[1]).toMatchObject({ fit: 'crop', width: 1000, height: 1000 });
  });

  it('agrees with the first picture even when the first is refused', async () => {
    await fc.assert(
      fc.property(row, (given) => {
        const media = [
          picture(200, 134, { id: 'f' }),
          ...given.map((g) => picture(g.width, g.height)),
        ];
        const [, ...rest] = shapesFor(media, rulesOf('instagram'));
        const fitted = rest.filter((s) => s.problem === null);
        const [lead] = fitted;
        if (!lead) return;
        // 200 by 134 is the measure; each finished file has its proportions.
        for (const s of fitted) {
          expect(agree(s, { ...s, width: 200, height: 134 })).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('throws for no number', async () => {
    const odd = fc.oneof(fc.double(), fc.integer(), fc.constantFrom(0, Number.MAX_SAFE_INTEGER));
    await fc.assert(
      fc.property(
        fc.constantFrom(...NETWORKS),
        odd,
        odd,
        odd,
        odd,
        (network, w, h, bytes, seconds) => {
          const rules = rulesOf(network);
          expect(shapesFor([picture(w, h, { bytes, seconds })], rules)).toHaveLength(1);
          expect(shapesFor([video({ width: w, height: h, bytes, seconds })], rules)).toHaveLength(
            1,
          );
        },
      ),
      { numRuns: 500 },
    );
  });
});
