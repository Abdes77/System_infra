import { describe, expect, it } from 'vitest';
import { readCursor, writeCursor } from '../src/cursor.ts';

const STAGES = ['ad_group', 'asset_group'];
const foreign = new TypeError('cursor is not one of this list');

/** base64url of any text, to make cursors that `writeCursor` never writes. */
const encoded = (text: string): string =>
  btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

describe('a cursor', () => {
  it.each(['', '0', '9007199254740993', 'CPQB.a/b+c=', "' OR 1=1", 'x\ny', 'ö€😀', '\ufeffx'])(
    'gives back the token %j',
    (token) => {
      for (const stage of STAGES) {
        const text = writeCursor(stage, token);
        expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(readCursor(text, STAGES)).toEqual({ stage, token });
      }
    },
  );

  it('is g1.<stage>.<token> in base64url', () => {
    expect(writeCursor('ad_group', '222')).toBe(encoded('g1.ad_group.222'));
  });

  it.each([
    '',
    'not a cursor!',
    'A',
    '222',
    encoded('g2.ad_group.222'),
    encoded('g1.campaign.222'),
    encoded('g1.ad_group'),
    encoded('g1..222'),
    encoded('x g1.ad_group.222'),
    encoded('g1.toString.222'),
    encoded('g1.ad_group.\xff'),
    `${encoded('g1.ad_group.222')}=`,
    `${encoded('g1.ad_group.222')} `,
    writeCursor('ad_group', '222').slice(0, 6),
  ])('refuses %j', (text) => {
    expect(() => readCursor(text, STAGES)).toThrow(foreign);
  });

  it('refuses another way to write the same bytes', () => {
    // The last character of this one carries unused bits.
    const text = writeCursor('ad_group', '22');
    expect(text.length % 4).not.toBe(0);
    const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const other = text.slice(0, -1) + last[last.indexOf(text.slice(-1)) + 1];
    expect(atob(other.replaceAll('-', '+').replaceAll('_', '/'))).toBe('g1.ad_group.22');
    expect(() => readCursor(other, STAGES)).toThrow(foreign);
  });

  it('refuses a stage of another list and a value that is no text', () => {
    expect(() => readCursor(writeCursor('keyword', 'x'), STAGES)).toThrow(foreign);
    expect(() => readCursor(5 as unknown as string, STAGES)).toThrow(foreign);
  });

  it('is not written with a wrong stage or a broken token', () => {
    for (const stage of ['', 'a.b', 'Ad', '_x', 'a b']) {
      expect(() => writeCursor(stage, '1')).toThrow(new TypeError('stage is not a stage name'));
    }
    expect(() => writeCursor('ad', '\ud800')).toThrow(new TypeError('token is not a text'));
    expect(() => writeCursor('ad', 1 as unknown as string)).toThrow(TypeError);
  });
});
