// What `POST /_s/v` takes from a form (step TWS3S07, packages/server/src/sites/visits/message.ts;
// autobuild/SPEC.md Q45.305, Q45.311): a table of messages, good and hostile. No database.
import { describe, expect, it } from 'vitest';
import type { FormValues } from '../../../src/sites/door/request.ts';
import { readMessage } from '../../../src/sites/visits/message.ts';

const V = '0192f6a0-1111-7abc-8def-0123456789ab';
const HOSTS = ['bakery.sites.example.test', 'www.bakery.example.test'];
const YES = { marketing: true, hosts: HOSTS };
const NO = { marketing: false, hosts: HOSTS };

const form = (over: Record<string, string | string[] | undefined> = {}): FormValues => {
  const body: Record<string, string[]> = {};
  for (const [name, value] of Object.entries({ v: V, p: 'home', e: ['view'], ...over })) {
    if (value !== undefined) body[name] = Array.isArray(value) ? value : [value];
  }
  return body;
};
const FROM = '/offer?utm_source=paper&gclid=Click987';
const CUT = '/offer?utm_source=paper';
const REF = 'https://maria:secret@www.Search.Example.test:8443/find?q=bread#top';

describe('readMessage', () => {
  it.each<[string, Record<string, string | string[] | undefined>]>([
    ['no version', { v: undefined }],
    ['a version twice', { v: [V, V] }],
    ['a version in capitals', { v: V.toUpperCase() }],
    ['a version that is a text', { v: 'the newest one' }],
    ['a version with a line behind it', { v: `${V}\n` }],
    ['no page', { p: undefined }],
    ['a page twice', { p: ['home', 'home'] }],
    ['a page that is a text', { p: 'Home page' }],
    ['a page with a NUL', { p: 'home\0' }],
  ])('%s is no message of ours', (_name, over) => {
    expect(readMessage(form(over), YES)).toBeNull();
  });

  it('keeps the events of a known form, in order, and drops every other', () => {
    const good = ['view', 'seen:hero', 'depth:50', 'click:-.3.mail', 'form:c1', 'sent:c1'];
    const bad = [
      'seen:Maria Meier',
      'seen:',
      'seen:hero\0',
      'depth:51',
      'click:hero.51.web',
      'click:hero.1.https://evil.example.test',
      'view:hero',
      'type:secret',
      `seen:${'a'.repeat(100)}`,
    ];
    expect(readMessage(form({ e: [...bad, ...good, ...bad] }), YES)?.events).toEqual(good);
    expect(readMessage(form({ e: bad }), YES)?.events).toEqual([]);
    expect(readMessage(form({ e: undefined }), YES)?.events).toEqual([]);
  });

  it('looks at 40 events and no more', () => {
    const e = Array.from({ length: 41 }, (_, n) => `seen:s${n}`);
    expect(readMessage(form({ e }), YES)?.events).toEqual(e.slice(0, 40));
  });

  it('takes the source with `view` alone, and no field it does not know', () => {
    const over = { e: ['depth:25'], from: FROM, ref: REF, name: 'Maria', email: 'm@example.test' };
    expect(readMessage(form(over), YES)).toEqual({
      versionId: V,
      pageKey: 'home',
      events: ['depth:25'],
      whole: null,
      cut: null,
    });
    expect(readMessage(form({ from: FROM, ref: REF }), YES)).toEqual({
      versionId: V,
      pageKey: 'home',
      events: ['view'],
      whole: { from: FROM, ref: 'www.search.example.test' },
      cut: { from: CUT, ref: 'www.search.example.test' },
    });
  });

  it('has no whole source for a visitor without advertising', () => {
    const got = readMessage(form({ from: FROM }), NO);
    expect(got).toMatchObject({ whole: null, cut: { from: CUT, ref: null } });
  });

  it.each<[string, string]>([
    ['an address of ours', 'https://bakery.sites.example.test/offer?gclid=Click987'],
    ['an address of a stranger', 'https://maria:secret@evil.example.test/offer?gclid=Click987'],
    ['a protocol-relative one', '//evil.example.test/offer?gclid=Click987'],
    ['a backslash', '/\\evil.example.test/offer?gclid=Click987'],
    ['a tab', '/\t/evil.example.test/offer?gclid=Click987'],
    ['a fragment', '/offer?gclid=Click987#Maria'],
    ['a blank', '/offer?gclid=Maria Meier'],
    ['too long', `/offer?gclid=${'a'.repeat(2_000)}`],
  ])('keeps only the cut landing address for %s', (_name, from) => {
    const got = readMessage(form({ from }), YES);
    expect(got?.whole).toBeNull();
    expect(got?.cut?.from).toMatch(/^\/offer$/);
  });

  it('takes nothing of a second `from`, a second `ref`, or a NUL', () => {
    for (const over of [
      { from: [FROM, '/other'] },
      { ref: [REF, REF] },
      { from: '/a\0b' },
      { from: 'javascript:alert(1)' },
      { ref: 'https://a\0.example.test/' },
      { ref: 'Maria Meier' },
      { ref: 'mailto:m@example.test' },
      { ref: 'android-app://com.example.test' },
      { ref: 'https://203.0.113.7/x' },
      { ref: 'https://3405803783/x' },
      { ref: 'https://[2001:db8::1]/x' },
      { ref: 'https://a_b!c.example.test/x' },
      { ref: 'https://BAKERY.sites.example.test./x' },
      { ref: 'https://user@www.bakery.example.test:444/x' },
    ]) {
      const got = readMessage(form(over), YES);
      expect([got?.whole, got?.cut], JSON.stringify(over)).toEqual([null, null]);
    }
  });
});
