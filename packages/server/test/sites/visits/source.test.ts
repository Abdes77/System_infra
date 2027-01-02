// Where a visit came from (step TWS3S09, packages/server/src/sites/visits/source.ts).
import { describe, expect, it } from 'vitest';
import { sourceOf } from '../../../src/sites/visits/source.ts';

describe('the channel', () => {
  it.each([
    ['/offer?gclid=Click987', null, 'ads', 'google'],
    ['/offer?utm_source=meta&utm_medium=paid&utm_campaign=abcdefghijkl', null, 'ads', 'meta'],
    // Facebook adds `fbclid` to unpaid links too: alone it says where somebody came from, and no more.
    ['/offer?fbclid=Click987', null, 'link', 'meta'],
    ['/offer?fbclid=Click987', 'l.facebook.com', 'link', 'meta'],
    ['/?fbclid=1&utm_medium=social', null, 'campaign', 'meta'],
    ['/?fbclid=1&utm_medium=unpaid', null, 'campaign', 'meta'],
    ['/?fbclid=1&utm_medium=paid_social', null, 'ads', 'meta'],
    ['/?fbclid=1&utm_medium=CPC', null, 'ads', 'meta'],
    ['/?fbclid=1&utm_source=google&utm_medium=paid', null, 'ads', 'google'],
    ['/?fbclid=1&gclid=2', null, 'ads', 'google'],
    // Without a click id nobody knows which platform was paid.
    ['/?utm_medium=paid_social', null, 'campaign', null],
    // A click id says more than the search it was clicked in.
    ['/?msclkid=1', 'www.bing.com', 'ads', 'microsoft'],
    ['/?utm_source=paper', 'www.google.se', 'campaign', null],
    ['/?utm_source=google&utm_medium=organic', null, 'campaign', null],
    ['/?UTM_Term=roof', null, 'campaign', null],
    ['/?utm_source=', null, 'direct', null],
    ['/?utm_other=x', null, 'direct', null],
    ['/', 'www.google.com', 'search', null],
    ['/', 'google.co.uk', 'search', null],
    ['/', 'www.google.com.br', 'search', null],
    ['/', 'cn.bing.com', 'search', null],
    ['/', 'se.search.yahoo.com', 'search', null],
    ['/', 'duckduckgo.com', 'search', null],
    ['/', 'ya.ru', 'search', null],
    ['/', 'www.ya.ru', 'search', null],
    ['/', 'mail.google.com', 'link', null],
    ['/', 'google.com.example.test', 'link', null],
    ['/', 'notgoogle.com', 'link', null],
    ['/', 'example.test', 'link', null],
    [null, 'example.test', 'link', null],
    ['/offer', null, 'direct', null],
    [null, null, 'direct', null],
  ])('%s from %s is %s', (from, ref, channel, platform) => {
    expect(sourceOf(from, ref)).toMatchObject({ channel, platform, host: ref });
  });
});

describe('the address', () => {
  it('is read behind an origin of our own: a path with a click id, one with //, one with a fragment', () => {
    expect(sourceOf('/a/b?x=1&gclid=Click987', null)).toMatchObject({
      platform: 'google',
      path: '/a/b',
    });
    for (const from of ['//example.test/a?gclid=Click987', '/\\example.test/a?gclid=Click987']) {
      expect(sourceOf(from, null)).toMatchObject({ platform: 'google', path: '/example.test/a' });
    }
    // What stands behind `#` is no parameter.
    expect(sourceOf('/a#?gclid=Click987&utm_source=x', null)).toMatchObject({
      channel: 'direct',
      utm: {},
      path: '/a',
    });
    expect(sourceOf('a?gclid=Click987', null)).toMatchObject({ platform: 'google', path: '/a' });
    expect(sourceOf('https://example.test:99/a?gclid=1', null).path).toBe(
      '/https://example.test:99/a',
    );
  });

  it('keeps the five campaign values alone, each of at most 200 characters', () => {
    const long = '\u{1f600}'.repeat(300);
    const from = `/?utm_source=a&utm_medium=b&utm_campaign=c&utm_term=d&utm_content=${encodeURIComponent(long)}&utm_id=7&q=x`;
    const { utm } = sourceOf(from, null);
    expect(utm).toEqual({
      source: 'a',
      medium: 'b',
      campaign: 'c',
      term: 'd',
      content: '\u{1f600}'.repeat(200),
    });
  });

  it('never throws and keeps a path its column takes', () => {
    for (const from of [
      '',
      '/%',
      '/%zz?%',
      '/\0',
      `/${'ö'.repeat(1999)}`,
      '/?utm_source=%00',
      '?',
    ]) {
      const { path } = sourceOf(from, null);
      expect((path ?? '').length).toBeLessThanOrEqual(2000);
      expect(path ?? '/').toMatch(/^\//);
    }
  });
});

it('marks the same click and the same campaign, in any order, and tells others apart', () => {
  const one = sourceOf('/a?gclid=1&utm_source=x&utm_term=y', null);
  expect(sourceOf('/b?utm_term=y&utm_source=x&gclid=1#z', 'example.test')).toMatchObject({
    click: one.click,
    campaign: one.campaign,
  });
  expect(sourceOf('/a?gclid=2&utm_source=x&utm_term=y', null)).toMatchObject({
    campaign: one.campaign,
  });
  expect(sourceOf('/a?gclid=2', null).click).not.toBe(one.click);
  // An unpaid link of Facebook is no advertisement, so its click is none that could come again.
  expect(sourceOf('/a?fbclid=2', null).click).toBe('');
  expect(sourceOf('/a?fbclid=2&utm_medium=paid', null).click).not.toBe('');
  expect(sourceOf('/a', 'example.test')).toMatchObject({ click: '', campaign: '' });
  expect(JSON.stringify([one.click, one.campaign])).toMatch(/^\["[0-9a-f]{12}","[0-9a-f]{12}"\]$/);
});
